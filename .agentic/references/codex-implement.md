# 조각을 Codex에게 맡기기 (PIPELINE 4-0단계, 선택)

"너"는 오케스트레이터(Claude Code)다. 맡길지 말지의 기준은 PIPELINE 4-0단계에 있다.

```
node tools/agentic/codex-implement.mjs --name <짧은-이름> --task "<작업 지시>" --tier <그 조각의 등급>
```
- 지시에는 목표, 고칠 파일·영역, 완료 조건(통과해야 할 테스트)을 적는다. 긴 지시는 `--task-file <파일>`로 넘긴다.
- 조각이 여럿이면 백그라운드로 함께 돌리고, 그동안 너는 네 몫을 구현한다.
- 종료 코드 0이면 출력의 `WORKTREE`에 커밋되지 않은 변경이 있다 (출력에 `COMMITTED=`가 있으면 Codex가 지시와 달리 커밋한 것이니 그 커밋도 같이 본다). Codex의 보고를 그대로 믿지 말고
  `git -C <WORKTREE> status --short`와 `git -C <WORKTREE> diff`, 새 파일을 직접 읽어 검토한다. 이 검토가 그 조각의 교차 리뷰다.
  범위를 벗어난 변경은 버리고, 받아들일 변경은 그 워크트리에서 커밋한 뒤 작업 브랜치로 가져온다 (`git cherry-pick <커밋>`).
- 가져온 뒤에는 `git worktree remove <WORKTREE>`와 `git branch -D <BRANCH>`로 치우고, 전체 테스트를 다시 돌린다.
- 종료 코드 75는 첫 줄로 구분한다.
  - `CODEX_UNAVAILABLE`: 돌리지 못했다. 그 조각을 직접 구현한다.
  - `CODEX_NO_CHANGE`: 돌았지만 바꾼 것이 없다. 함께 나온 Codex의 답을 읽는다. 정보가 부족하다는 답이면 지시를 보완해 다시 맡기거나,
    네가 정할 수 없는 것이면 사용자에게 묻는다 (승인 지점 1). 그 밖에는 직접 구현한다.
  - `CODEX_INCOMPLETE`: 워크트리에 끝나지 않은 변경이 남아 있다. 이어 쓸지 버릴지 네가 정하고 치운다.

이 파일은 키트 관리 파일이므로 프로젝트에서 직접 고치지 않는다 (고치면 다음 `--update` 때 충돌이 난다).
