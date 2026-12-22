# 🍽️ My-dinner

Cloudflare Workers AI와 최신 GitHub Actions로 매일 저녁 메뉴를 추천하고, 메뉴 이미지를 생성해 GitHub Issue에 게시하는 프로젝트입니다.

## 동작 방식

1. GitHub Actions가 매일 오전 9시(KST)에 실행됩니다.
2. Cloudflare Workers AI의 **Llama 3.1 8B Instruct**가 메뉴, 추천 이유, 재료, 조리법을 생성합니다.
3. **FLUX.1 schnell**이 추천 메뉴의 음식 이미지를 생성합니다.
4. 이미지는 `daily-images/YYYY-MM-DD.jpg` 경로에 저장됩니다.
5. 해당 날짜의 GitHub Issue를 생성합니다. 같은 날짜에 다시 실행하면 기존 Issue를 업데이트합니다.

수동 실행은 GitHub 저장소의 **Actions → Daily Dinner Recommendation → Run workflow**에서 할 수 있습니다.

## 사전 준비

### 1. Cloudflare API 정보

Cloudflare 대시보드에서 다음 값을 준비합니다.

- `CF_ACCOUNT_KEY`: Cloudflare **Account ID**
- `CF_API_KEY`: Workers AI 실행 권한이 있는 **API Token**

> `CF_API_KEY`에는 Global API Key가 아니라 Bearer 인증에 사용하는 API Token을 넣어야 합니다. 토큰 생성 시 Workers AI 실행에 필요한 Workers AI Read 및 Workers AI Edit(또는 해당 계정에서 제공하는 Workers AI Write) 권한을 부여하세요.

### 2. GitHub Actions Secrets 등록

저장소의 **Settings → Secrets and variables → Actions → New repository secret**에서 다음 두 항목을 등록합니다.

| Name | Value |
| --- | --- |
| `CF_ACCOUNT_KEY` | Cloudflare Account ID |
| `CF_API_KEY` | Cloudflare API Token |

GitHub가 제공하는 `GITHUB_TOKEN`은 별도로 발급하거나 등록할 필요가 없습니다.

### 3. Actions 권한

저장소의 **Settings → Actions → General → Workflow permissions**에서 워크플로가 저장소에 쓸 수 있도록 **Read and write permissions**를 허용하세요.

워크플로 파일에도 `contents: write`, `issues: write` 권한을 명시했습니다.

## 사용 모델

| 용도 | 모델 |
| --- | --- |
| 메뉴 및 레시피 생성 | `@cf/meta/llama-3.1-8b-instruct` |
| 음식 이미지 생성 | `@cf/black-forest-labs/flux-1-schnell` |

모델 ID는 Cloudflare Workers AI 모델 카탈로그를 기준으로 지정했습니다. 모델 제공 상태와 계정별 사용량은 Cloudflare 대시보드에서 확인하세요.

## 무료 사용량 참고

Workers AI Free 플랜은 하루 **10,000 Neurons**의 무료 할당량을 제공합니다. 텍스트와 이미지 생성 모두 이 할당량을 사용하며, 모델별 사용량에 따라 일일 실행 가능 횟수가 달라집니다. 무료 한도를 초과하면 해당 일자의 추가 요청이 실패할 수 있습니다.

## 프로젝트 구조

```text
.
├── .github/
│   └── workflows/
│       └── daily-dinner.yml
├── scripts/
│   └── daily-dinner.mjs
├── daily-images/
│   └── YYYY-MM-DD.jpg
└── README.md
```

## 참고 문서

- [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/)
- [Workers AI REST API](https://developers.cloudflare.com/workers-ai/api-reference/)
- [Workers AI 모델 카탈로그](https://developers.cloudflare.com/workers-ai/models/)
- [Workers AI 가격 및 무료 할당량](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [GitHub Actions 문서](https://docs.github.com/actions)
