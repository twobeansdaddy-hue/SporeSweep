# 외부 CLI 업데이트 (필요할 때만)

PIPELINE "CLI 업데이트"에 적힌 경우에만 읽는다. "너"는 오케스트레이터(Claude Code)다.

가용 모델과 플래그는 CLI 버전이 정한다. 아래 중 하나가 보이면 업데이트가 필요한지 확인한다.
- `models.mjs` 출력에 `defaultNotAvailable`·`configNotAvailable`이 있거나, `available: false`의 이유가 "목록을 읽지 못함"이다.
- 리뷰·리서치가 "모델 없음·지원하지 않는 모델·새 버전 필요·알 수 없는 옵션" 같은 오류로 실패했다.
- 사용자가 업데이트를 요청했다.

```
node tools/agentic/cli-update.mjs check            # 바꾸는 것 없음. 종료 코드 3이면 업데이트 필요
node tools/agentic/cli-update.mjs update <도구> --yes   # 그 CLI가 최신보다 낮으면 업데이트하고 버전을 다시 확인
```
- 설정 `auto`·`commands`는 저장소가 아니라 사용자 설정 파일(`check` 출력의 `settings`, 기본 `~/.config/agentic-kit/cli-update.json`)에만 있다.
  이 컴퓨터 전역을 바꾸는 설정이라, 저장소 파일에서 읽지 않는다.
- `check` 결과에서 `needsUpdate: true`이고 `command`가 있는 도구가 있으면:
  - 출력의 `auto`가 참이면 묻지 않고 `update <도구> --yes`를 실행한다.
  - 거짓(기본)이면 도구·현재 버전·최신 버전·실행할 명령을 사용자에게 보이고 승인을 받은 뒤, 승인받은 도구만 `update <도구> --yes`로 실행한다. 이 컴퓨터의 CLI 전체가 바뀌기 때문이다.
- `command`가 null이면 `reason`을 사용자에게 알리기만 한다 (예: Codex 앱에 들어 있는 CLI는 앱에서 업데이트, agy는 수동).
- `needsUpdate: null`(최신 버전을 알 수 없음)이고 사용자 설정에 명령이 있으면 같은 승인 규칙으로 `update <도구> --yes`를 실행한다.
- 업데이트는 오케스트레이터(Claude Code)만 한다. 리뷰·리서치를 맡은 에이전트와 서브에이전트에게는 시키지 않는다.
- `paths`에 설치본이 여러 개면 키트가 실제로 부르는 것은 `path`다. 업데이트 뒤에도 버전이 그대로면 다른 설치본이 먼저 잡히는 것이니 사용자에게 알린다 (PATH는 바꾸지 않는다).
- 업데이트가 끝나면 `models.mjs`를 다시 돌려 목록을 새로 보고 모델을 고른다. 실패해도 작업은 멈추지 않고 원래 대체 경로로 간다.
- 다른 세션이 그 CLI로 리뷰·리서치를 돌리는 중이면 업데이트하지 않고 보고에 적는다. Claude Code 자체는 업데이트하지 않는다.
- 8단계 보고에 업데이트한 도구와 전후 버전(또는 하지 않은 이유)을 적는다.

이 파일은 키트 관리 파일이므로 프로젝트에서 직접 고치지 않는다 (고치면 다음 `--update` 때 충돌이 난다).
