# Omni Research

<img src="plugins/omni-research/assets/omni-research-icon.png" alt="Omni Research 로고" width="96" height="96">

[English](README.md)

**공개 버전 `v0.5.0`**

여러 관점이 필요한 질문은 독립 조사자 두 명에게 병렬로 맡길 수 있습니다. 조사자마다 별도 Codex 세션을 열고 전체 검색 예산을 나눠 씁니다. 총괄 조사자는 같은 원문을 인용한 자료를 묶고 의견이 갈리는 지점을 추가로 확인해 보고서 한 편으로 정리합니다. 조사자 세션마다 Codex 사용량이 발생합니다. [병렬 조사 사용법](plugins/omni-research/skills/omni-research/references/research-team.md)

> $omni-research HTTP/3을 조사자 두 명이 병렬로 조사해 줘. 표준과 실제 배포 환경의 측정 결과를 비교하고 성능이 기대에 못 미치는 조건까지 확인해 줘.

Omni Research는 공개 웹 자료에서 단서를 따라가는 독립형 Codex 플러그인입니다. 첫 조사에서 잠정 결론을 바꿀 만한 반례와 놓치기 쉬운 원자료를 찾고, 추가로 확인한 내용이 답에 어떤 영향을 주는지 출처와 함께 보여 줍니다.

Omni Research는 조사 계획에서 빠진 질문을 보완하고, 반례와 원자료를 확인할 검색 예산을 남깁니다. 조사 중 처음 발견한 주제도 같은 요청 안에서 추적할 수 있습니다. 한도에 걸린 질문은 보고서에 남습니다. 새 탐색 결과는 형식 6으로 저장하며 기존 형식 1~5도 읽습니다. [첫 조사 절차](plugins/omni-research/skills/omni-research/references/research-frontier.md#first-pass-discovery)

## GitHub 마켓플레이스에서 설치

Git, Codex CLI, Node.js 18 이상이 필요합니다. 아래 명령은 `v0.5.0`을 설치합니다.

```sh
codex plugin marketplace add Q07K/omni-research --ref v0.5.0
codex plugin add omni-research@omni-research-marketplace
```

웹 검색을 켠 새 Codex 채팅을 시작합니다. CLI에서는 `codex --search`를 실행합니다. Omni Research 스킬을 선택하거나 프롬프트를 `$omni-research`로 시작하세요.

Codex 앱에서는 **Add plugin marketplace**를 선택해 소스에 `Q07K/omni-research`, Git ref에 `v0.5.0`을 입력합니다. 추가한 마켓플레이스에서 **Omni Research**를 설치하세요. [Codex에서 마켓플레이스를 추가하는 방법](https://github.com/openai/community-plugins#add-it-to-codex)

설치하면 사용자 범위에서 플러그인이 켜집니다. 특정 프로젝트에서만 사용하려면 사용자 설정에서 끄고, 신뢰한 프로젝트의 `.codex/config.toml`에서 `[plugins."omni-research@omni-research-marketplace"]` 아래에 `enabled = true`를 설정합니다. [프로젝트별 설정](https://developers.openai.com/plugins/build/plugins#enable-or-disable-a-plugin-for-a-repo)

## 스킬이 만드는 결과물

| 파일 | 용도 |
| --- | --- |
| `report.md` | 발견한 내용, 근거 링크, 타임라인, 상충하는 근거, 남은 단서, 조사 종료 이유를 읽습니다. |
| `research.json` | 새 세션에서 조사를 재개합니다. 질문, 출처 ID, 발견, 사건, 남은 단서와 플러그인·데이터 형식 버전이 담깁니다. |

`v0.2.0`부터 단서가 나온 출처와 부모 단서를 기록하고, 각 회차의 검색어와 발견, 판단을 체크포인트에 저장합니다. 중단한 조사는 체크포인트 폴더를, 마친 조사는 `research.json`을 Codex에 전달해 이어갈 수 있습니다. `v0.2.0` 예시에서 SI 킬로그램 조사 세 회차와 종료 이유, 후속 단서를 확인할 수 있습니다. [조사 보고서](examples/si-kilogram-frontier/report.md) · [형식 2 JSON](examples/si-kilogram-frontier/research.json)

`v0.3.0`은 아직 확인하지 않은 단서에 조사 기회를 주고, 단서를 해결한 근거를 연결합니다. `Audit`은 이전 조사에서 빠진 출처와 반대 근거를 찾습니다. `Update`는 새로 발행된 자료, 뒤늦게 찾은 자료, 이전과 달라진 본문을 비교해 영향을 받은 결론을 기록합니다. 두 기능 모두 `review.json`을 남깁니다. [조사 검토와 비교](plugins/omni-research/skills/omni-research/references/research-workflows.md)

`v0.4.0`은 학술 인용, 웹 검색·본문 수집, 공개 커뮤니티 검색 경로를 늘리고 독립적인 조사 갈래를 최대 8개까지 묶어 처리합니다. 주제로 지난 조사를 찾고, 여러 조사에 걸쳐 인물·조직·기술과 시점별 관계를 원문까지 따라갈 수 있습니다. 타임라인·상충 근거·남은 질문은 별도 보고서로도 저장합니다. [검색과 근거 추적](plugins/omni-research/skills/omni-research/references/research-workflows.md)

시간이 되면 새 자료를 조사하는 모니터를 직접 실행하거나 예약 작업에서 호출할 수 있습니다. 중단된 모니터는 마지막 체크포인트에서 이어가며, 확인하지 못한 기간은 다음 비교에 포함합니다. 이 기능은 형식 5부터 지원합니다. [모니터링과 저장본 사용법](plugins/omni-research/skills/omni-research/references/research-workflows.md)

JSON의 사건 날짜와 출처 ID를 사용하면 타임라인이나 근거 연결을 그릴 수 있습니다. 아래 그림은 실제 테스트 결과의 일부입니다. 첫 세션에서 공개 출처 4개를 확인했고, 새 세션에서 저장본을 읽어 출처 2개를 추가했습니다. 후속 발견에는 기존 출처와 새 출처를 함께 인용했습니다. [예시 보고서](examples/si-kilogram/report.md) · [예시 JSON](examples/si-kilogram/research.json)

```mermaid
flowchart TD
    Q["질문: SI 킬로그램 정의는 어떻게 바뀌었나?"] --> R["첫 조사 · 공개 출처 4개"]
    R --> D["2018-11-16 · 재정의 채택"]
    R --> E["2019-05-20 · 새 정의 시행"]
    R --> G["저장한 단서: 키블 저울은 1 kg을 어떻게 실현하나?"]
    G --> J["새 세션에서 research.json 읽기"]
    J --> S2["기존 S2 재사용 · NIST 발표"]
    J --> S5["새 S5 추가 · BIPM 실현 지침"]
    S2 --> F["후속 발견: 힘 측정과 속도 측정을 결합"]
    S5 --> F
```

## 바로 써볼 예시 5개

1. **표준의 변화** — `$omni-research SI 킬로그램 재정의의 채택일과 시행일을 조사하고, 근거와 후속 질문 하나를 research/si-kilogram/에 저장해줘.`
2. **기술 선택 근거** — `$omni-research Redis 라이선스 변경에서 Valkey 출범까지의 흐름을 공식 발표와 독립 출처로 확인해 research/redis-valkey/에 저장해줘.`
3. **주장 검증** — `$omni-research [검증할 주장]의 최초 출처를 찾고 지지하거나 반박하는 근거를 research/claim-check/에 정리해줘.`
4. **시점 이후 변화** — `$omni-research [날짜] 이후 [도구]의 공식 릴리스 노트를 살펴보고, 달라진 동작과 미확인 항목을 research/tool-changes/에 저장해줘.`
5. **새 세션에서 재개** — `$omni-research research/si-kilogram/research.json을 읽고 남은 질문 하나를 조사해 research/si-kilogram-follow-up/에 저장해줘.`

## 현재 상태와 피드백

1~2주 실사용 후 안정성을 확인하고, 같은 예산에서 순정 Codex와 근거 발견 범위를 비교해 `v1.0.0` 승격 여부를 검토합니다. [품질 비교 사례](tests/CASE_MATRIX.md)

문제가 생기면 사용한 버전, 프롬프트, 관련 결과 일부, 재현 순서를 함께 적어 주세요. [이슈 남기기](https://github.com/Q07K/omni-research/issues/new)

로컬 테스트는 프로젝트 최상위 폴더에서 실행합니다. [기여 가이드](CONTRIBUTING.md)

```sh
node --test
```
