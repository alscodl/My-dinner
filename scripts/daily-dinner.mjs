const API_BASE = "https://api.cloudflare.com/client/v4";
const TEXT_MODEL = "@cf/zai-org/glm-4.7-flash";
const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

const required = ["CF_ACCOUNT_KEY", "CF_API_KEY", "GITHUB_TOKEN", "GITHUB_REPOSITORY"];
for (const key of required) {
  if (!process.env[key]) throw new Error(`필수 환경 변수가 없습니다: ${key}`);
}

const accountId = process.env.CF_ACCOUNT_KEY.trim();
const apiToken = process.env.CF_API_KEY.trim();
const githubToken = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;
const branch = process.env.GITHUB_REF_NAME || "main";
const [owner, repo] = repository.split("/");
if (!owner || !repo) throw new Error("GITHUB_REPOSITORY 형식이 올바르지 않습니다.");

// Cloudflare Account ID는 32자리 16진수 문자열입니다.
// API Token이나 Global API Key를 여기에 넣으면 안 됩니다.
if (!/^[a-f0-9]{32}$/i.test(accountId)) {
  throw new Error(
    "CF_ACCOUNT_KEY 값이 올바른 Cloudflare Account ID 형식이 아닙니다. Cloudflare 대시보드의 Account ID(32자리 영문/숫자)를 복사해 Repository secret을 수정하세요. API Token이나 Global API Key를 입력하면 안 됩니다.",
  );
}

const date = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

async function cloudflareRun(model, input) {
  const response = await fetch(
    `${API_BASE}/accounts/${accountId}/ai/run/${model}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
  );

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) {
    const details = payload.errors ?? payload;
    const detailText = JSON.stringify(details);

    if (
      response.status === 404 &&
      detailText.includes("7003")
    ) {
      throw new Error(
        "Cloudflare가 해당 Account ID 경로를 찾지 못했습니다(7003). CF_ACCOUNT_KEY에 현재 계정의 Account ID가 정확히 등록되어 있는지 확인하세요. Cloudflare 대시보드 오른쪽의 Account ID를 사용해야 하며, Zone ID나 API Token을 넣으면 안 됩니다.",
      );
    }

    throw new Error(
      `Cloudflare AI 요청 실패 (${response.status}): ${detailText}`,
    );
  }
  return payload.result;
}

async function githubRequest(path, options = {}) {
  const response = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${githubToken}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`GitHub API 요청 실패 (${response.status}): ${JSON.stringify(body)}`);
  }
  return body;
}

function extractJson(text) {
  const cleaned = String(text ?? "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .trim();

  // 응답 전체가 JSON인 경우를 먼저 처리합니다.
  try {
    return JSON.parse(cleaned);
  } catch {
    // 모델이 설명 문장이나 코드 블록을 함께 반환해도 JSON 객체를 찾아냅니다.
    const firstBrace = cleaned.indexOf("{");
    if (firstBrace !== -1) {
      let depth = 0;
      let inString = false;
      let escaped = false;

      for (let i = firstBrace; i < cleaned.length; i += 1) {
        const char = cleaned[i];

        if (inString) {
          if (escaped) {
            escaped = false;
          } else if (char === "\\") {
            escaped = true;
          } else if (char === '"') {
            inString = false;
          }
          continue;
        }

        if (char === '"') {
          inString = true;
        } else if (char === "{") {
          depth += 1;
        } else if (char === "}") {
          depth -= 1;
          if (depth === 0) {
            const candidate = cleaned.slice(firstBrace, i + 1);
            try {
              return JSON.parse(candidate);
            } catch {
              break;
            }
          }
        }
      }
    }
  }

  const preview = cleaned.slice(0, 1200) || "(빈 응답)";
  throw new Error(
    `AI 응답에서 유효한 JSON을 찾지 못했습니다. 응답 미리보기: ${preview}`,
  );
}

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`AI 응답에 필수 항목이 없습니다: ${field}`);
  }
  return value.trim();
}

console.log(`[1/4] ${date} 메뉴 추천 생성 시작`);
const textResult = await cloudflareRun(TEXT_MODEL, {
  messages: [
    {
      role: "system",
      content: [
        "당신은 한국 가정식과 다양한 세계 요리에 익숙한 저녁 메뉴 큐레이터입니다.",
        "매일 먹기 좋은 현실적이고 맛있는 저녁 메뉴 한 가지를 추천하세요.",
        "한국어로 답하고, 과장하거나 존재하지 않는 정보를 만들지 마세요.",
        "반드시 JSON 객체만 출력하세요. 마크다운 코드 블록은 사용하지 마세요.",
        '스키마: {"menu":"메뉴명","subtitle":"짧은 소개","reason":"추천 이유 2~3문장","ingredients":["재료와 분량"],"recipe":["간단한 조리 단계"],"image_prompt":"영어 이미지 생성 프롬프트"}',
        "재료는 1~2인분 기준으로 구체적인 분량을 포함하세요.",
        "조리법은 초보자도 따라 할 수 있도록 4~6단계로 작성하세요.",
        "image_prompt는 음식 자체를 묘사하는 영어 프롬프트로 작성하고, 식욕을 돋우는 자연스러운 음식 사진, 깔끔한 플레이팅, 텍스트나 워터마크 없음 조건을 포함하세요.",
      ].join("\n"),
    },
    {
      role: "user",
      content: `오늘은 ${date}입니다. 오늘 저녁에 어울리는 메뉴 한 가지를 추천해 주세요. 계절감과 한국에서 구하기 쉬운 재료를 고려하세요.`,
    },
  ],
  max_tokens: 1200,
  temperature: 0.85,
  // GLM-4.7은 기본 추론 모드에서 reasoning에 토큰을 모두 사용할 수 있어
  // 메뉴 JSON을 반환하도록 thinking을 끄고 JSON 응답 형식을 지정한다.
  chat_template_kwargs: {
    enable_thinking: false,
  },
  response_format: {
    type: "json_object",
  },
});

function getTextContent(value) {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) {
    return value.map((part) => getTextContent(part)).filter(Boolean).join("\\n").trim();
  }
  if (value && typeof value === "object") {
    for (const key of ["text", "content", "output_text", "response"]) {
      const text = getTextContent(value[key]);
      if (text) return text;
    }
  }
  return "";
}

function extractModelText(result) {
  const candidates = [
    result?.response,
    result?.choices?.[0]?.message?.content,
    result?.choices?.[0]?.text,
    result?.output_text,
    result?.result?.response,
    result?.result?.choices?.[0]?.message?.content,
    result?.message?.content,
  ];

  for (const candidate of candidates) {
    const text = getTextContent(candidate);
    if (text) return text;
  }

  const keys = result && typeof result === "object"
    ? Object.keys(result).join(", ") || "(객체 키 없음)"
    : typeof result;
  throw new Error(
    `Cloudflare AI 응답에 생성된 텍스트가 없습니다. 응답 최상위 키: ${keys}. 모델 응답 구조를 확인해야 합니다.`,
  );
}

const rawText = extractModelText(textResult);
const dinner = extractJson(rawText);
const menu = requiredText(dinner.menu, "menu");
const subtitle = requiredText(dinner.subtitle, "subtitle");
const reason = requiredText(dinner.reason, "reason");
const ingredients = Array.isArray(dinner.ingredients) ? dinner.ingredients : [];
const recipe = Array.isArray(dinner.recipe) ? dinner.recipe : [];
const imagePrompt = requiredText(dinner.image_prompt, "image_prompt");

if (!ingredients.length || !recipe.length) {
  throw new Error("재료 또는 조리법이 비어 있습니다.");
}

console.log(`추천 메뉴: ${menu}`);

console.log("[2/4] 메뉴 이미지 생성 중");
const imageResult = await cloudflareRun(IMAGE_MODEL, {
  prompt: `${imagePrompt}. Editorial food photography, appetizing Korean dinner table, realistic textures, soft natural lighting, high detail, no text, no logo, no watermark.`,
  steps: 4,
});

const imageBase64 = imageResult?.image;
if (typeof imageBase64 !== "string" || !imageBase64.length) {
  throw new Error("이미지 모델 응답에 image 데이터가 없습니다.");
}
const imageBuffer = Buffer.from(imageBase64, "base64");
if (imageBuffer.length < 1000) throw new Error("생성된 이미지 데이터가 너무 작습니다.");

console.log("[3/4] 이미지 파일을 저장소에 업로드 중");
const imagePath = `daily-images/${date}.jpg`;
const contentPath = `/repos/${owner}/${repo}/contents/${imagePath.split("/").map(encodeURIComponent).join("/")}`;

let existingSha;
try {
  const existing = await githubRequest(`${contentPath}?ref=${encodeURIComponent(branch)}`);
  existingSha = existing.sha;
} catch (error) {
  if (!String(error.message).includes("(404)")) throw error;
}

const uploadBody = {
  message: `chore: add dinner image for ${date}`,
  content: imageBuffer.toString("base64"),
  branch,
};
if (existingSha) uploadBody.sha = existingSha;

await githubRequest(contentPath, {
  method: "PUT",
  body: JSON.stringify(uploadBody),
});

const imageUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${imagePath}`;

const escapeMarkdown = (value) =>
  String(value).replaceAll("|", "\\|");

const body = [
  `# 🍽️ 오늘의 저녁 메뉴: ${menu}`,
  "",
  `> ${subtitle}`,
  "",
  `![${menu}](${imageUrl})`,
  "",
  "## ✨ 오늘의 추천 이유",
  reason,
  "",
  "## 🛒 준비 재료 (1~2인분)",
  ...ingredients.map((item) => `- ${escapeMarkdown(item)}`),
  "",
  "## 👩‍🍳 간단 조리법",
  ...recipe.map((step, index) => `${index + 1}. ${step}`),
  "",
  "---",
  `<sub>Generated by Cloudflare Workers AI · ${date} (KST)</sub>`,
].join("\n");

console.log("[4/4] GitHub Issue 생성 또는 업데이트 중");
const title = `🍽️ 오늘의 메뉴 추천 | ${date}`;
const issues = await githubRequest(
  `/repos/${owner}/${repo}/issues?state=all&per_page=100`,
);
const existingIssue = issues.find(
  (issue) => !issue.pull_request && issue.title === title,
);

let issue;
if (existingIssue) {
  issue = await githubRequest(
    `/repos/${owner}/${repo}/issues/${existingIssue.number}`,
    {
      method: "PATCH",
      body: JSON.stringify({ body, state: "open" }),
    },
  );
  console.log(`기존 Issue #${issue.number} 업데이트 완료`);
} else {
  issue = await githubRequest(`/repos/${owner}/${repo}/issues`, {
    method: "POST",
    body: JSON.stringify({ title, body }),
  });
  console.log(`새 Issue #${issue.number} 생성 완료`);
}

console.log(`완료: ${issue.html_url}`);
