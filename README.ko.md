# Omni Research

[English](README.md)

**버전 `v0.1.0` · GitHub 사전 공개**

Omni Research는 공개 웹 자료에서 단서를 따라가는 독립형 Codex 플러그인입니다. 무엇을 발견했는지, 어떤 출처가 뒷받침하는지, 시간이 지나며 무엇이 바뀌었는지, 다음에 어떤 질문을 확인할지 기록합니다. 새 Codex 세션에서도 저장한 결과를 이어 쓸 수 있습니다.

## 새 테스트 프로젝트에 설치

Git, Codex CLI, Node.js 18 이상이 필요합니다. 프로젝트 설정은 Codex CLI `0.170.0`에서 검증했습니다.

1. [`omni-research-v0.1.0-new-project.zip`](https://github.com/Q07K/omni-research/releases/download/v0.1.0/omni-research-v0.1.0-new-project.zip)을 내려받아 **새 빈 폴더**에 압축을 풉니다. `.agents/`와 `.codex/`를 폴더 최상위에 둡니다.
2. 압축을 푼 폴더에서 터미널을 열고 실행합니다.

   ```sh
   git init
   codex --search
   ```

3. Codex가 폴더를 신뢰할지 물으면 새 테스트 프로젝트를 승인하고 첫 세션을 종료합니다. 플러그인을 설치한 뒤 새 세션을 시작합니다.

   ```sh
   node scripts/install-pilot.mjs
   codex --search
   ```

4. Omni Research 스킬을 선택하거나 프롬프트를 `$omni-research`로 시작합니다.

설치 스크립트는 플러그인 파일을 로컬 캐시에 저장하고 사용자 설정의 전역 활성화를 끕니다. ZIP에 포함된 `.codex/config.toml`이 이 테스트 프로젝트에서만 플러그인을 켭니다. 다른 프로젝트에서 사용하려면 그 프로젝트에서 따로 활성화해야 합니다. [Codex 패키징 가이드](https://developers.openai.com/plugins/build/plugins#enable-or-disable-a-plugin-for-a-repo)

## 스킬이 만드는 결과물

| 파일 | 용도 |
| --- | --- |
| `report.md` | 발견한 내용, 근거 링크, 타임라인, 상충하는 근거, 남은 단서, 조사 종료 이유를 읽습니다. |
| `research.json` | 새 세션에서 조사를 재개합니다. 질문, 출처 ID, 발견, 사건, 남은 단서, `plugin_version`(`0.1.0`), `schema_version`(`1`)이 담깁니다. |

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

`v0.1.0`은 Codex에서 실제 공개 웹 조사와 새 세션 재개를 검증했습니다. 1~2주 실사용 후 `v1.0.0` 승격 여부를 검토합니다. [이슈를 남길 때](https://github.com/Q07K/omni-research/issues/new)는 사용한 버전, 프롬프트, 관련 결과 일부, 재현 순서를 함께 적어 주세요.

`dev`와 `main`의 작업 흐름은 [기여 가이드](CONTRIBUTING.md)를 참고하세요. 로컬 테스트는 아래 명령으로 실행합니다.

```sh
node --test tests/research-bundle.test.mjs
```
