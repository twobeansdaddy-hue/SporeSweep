# 게임 제작 도구 참고 (game 프로필)

엔진·도구를 고르거나, 실행 확인(4-1단계)·에셋 제작 방법을 정할 때 본다.
이 문서는 **후보 목록**이다. 키트는 아무것도 설치하지 않고, 프로젝트가 쓰기로 한 도구와 명령은 AGENTS.md "프로젝트" 절에 적는다.
저장소 존재와 라이선스는 2026-12-05에 GitHub 페이지에서 확인했다. 별 개수·성능·품질은 확인하지 않았다. 쓰기 전에 다시 본다.

## 지켜야 할 것
- MCP 서버와 스킬은 에이전트 권한으로 명령을 실행한다. 들이기 전에 AGENTS.md "외부 스킬" 절차(후보 보고·승인, 커밋·태그 고정, 전부 읽기, `SOURCE.md` 기록)를 따른다. MCP 서버도 같은 절차로 다룬다.
- 생성한 에셋(3D·음악·효과)은 만든 도구·모델·명령과 라이선스를 에셋 기록 문서에 적는다 (PIPELINE.game 4단계).
- 다른 게임의 코드·에셋을 읽거나 고치는 도구(모드 제작 도구 등)는 쓰지 않는다 (AGENTS.md 클린룸 규칙, game 프로필 "다른 게임과 에셋").

## 게임 종류별 출발점

| 만들려는 것 | 엔진·프레임워크 | 실행 확인 방법 |
|---|---|---|
| 웹 2D | Phaser | Playwright (아래 "웹 게임 실행 확인") |
| 웹 3D | Three.js, 물리가 필요하면 Rapier | Playwright |
| PC·모바일 2D/3D | Godot (장면·스크립트가 텍스트 파일이라 에이전트가 읽고 고치기 쉽다) | 엔진 헤드리스 실행 + 스크린샷 명령을 "프로젝트" 절에 적는다 |
| Unity·Unreal 프로젝트 | 기존 엔진 그대로 | 에디터가 떠 있는 컴퓨터에서 MCP 브리지로 확인 |

## 웹 게임 실행 확인 (Playwright)
4-1단계에서 웹 게임을 띄워 볼 때의 기본 순서다. 프로젝트 절에 촬영 명령이 따로 있으면 그것을 쓴다.
1. 개발 서버를 띄운다 (끝나면 내린다 — PIPELINE 8단계).
2. Playwright로 페이지를 열고 콘솔 오류와 실패한 요청을 모은다. 오류가 있으면 화면을 보기 전에 먼저 고친다.
3. 입력을 보낸다 (키·마우스·터치). 바뀐 기능에 닿는 조작을 실제로 한다.
4. 스크린샷을 조작 전·후로 남기고 직접 본다: 검은 화면, 멈춤, 글자 잘림·겹침, 화면 밖으로 나간 요소.
5. 화면 크기를 바꿔 한 번 더 본다 (데스크톱 1개, 모바일 1개).
- 캔버스 게임은 DOM으로 상태를 읽을 수 없다. 시험용 상태 노출(예: 디버그 빌드에서만 `window.__game`)이 있으면 그 값으로 확인하고, 없으면 스크린샷으로만 판단한 것임을 보고에 적는다.
- 프레임 시간에 따라 결과가 달라지면 고정 시간 간격·시드 난수로 재현되게 한다 (game 프로필 코드 규칙).

## 도구 목록

### 엔진·물리·테스트
| 도구 | 라이선스 | 저장소 | 비고 |
|---|---|---|---|
| Godot | MIT | github.com/godotengine/godot | 2D/3D 엔진 |
| Three.js | MIT | github.com/mrdoob/three.js | 웹 3D |
| Phaser | MIT | github.com/phaserjs/phaser | 웹 2D |
| Rapier | Apache-2.0 | github.com/dimforge/rapier | 2D/3D 물리 (Rust, 웹은 WASM) |
| Playwright | Apache-2.0 | github.com/microsoft/playwright | 브라우저 자동 조작·스크린샷 |

### 에디터 연결 (MCP) — 그 에디터가 실행 중인 컴퓨터에서만 동작
| 도구 | 라이선스 | 저장소 | 비고 |
|---|---|---|---|
| MCP for Blender | GPL-3.0 | github.com/ahujasid/mcp-for-blender | 예전 이름 blender-mcp. 임의의 Blender 파이썬을 실행할 수 있으므로 호출마다 승인 |
| Unity MCP | MIT | github.com/CoplayDev/unity-mcp | Unity 에디터 |
| Godot AI | MIT | github.com/hi-godot/godot-ai | Godot 에디터. 요구 버전은 저장소에서 확인 |
| Unreal Engine Skills | MIT | github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin | Unreal 에디터 |

프로젝트 `.mcp.json`에는 그 프로젝트가 쓰는 에디터 하나만 등록한다. 클라우드 세션처럼 에디터가 없는 곳에서는 쓸 수 없으니, 그때는 "실행 확인 못 함"으로 보고한다.

### 에셋 생성 — 로컬 모델, 하드웨어 요구는 각 저장소에서 확인
| 도구 | 라이선스 | 저장소 | 비고 |
|---|---|---|---|
| TRELLIS.2 | MIT | github.com/microsoft/TRELLIS.2 | 이미지 → 3D. GPU 필요. 결과물은 폴리곤 수·UV를 손본 뒤 넣는다 |
| ACE-Step 1.5 | MIT | github.com/ACE-Music/ACE-Step-1.5 | 음악 생성 |
| pixelfx | MIT | github.com/patch-gg/pixelfx | 픽셀 효과 스프라이트 |
| Forma | GPL-3.0-or-later | github.com/wrong-nebula/forma | 스크립트로 정적 모델을 만드는 엔진 (CLI·MCP·WASM, GPU·에디터 불필요). 아래 "Forma와 Blender" 참고 |

#### Forma와 Blender
Forma는 Blender 전체를 대신하지 않는다. 역할을 나눠 쓴다.
- **Forma**: 상자·통·건물·기계류 같은 하드 서피스 정적 소품. Blender가 없는 환경(클라우드 세션 등)에서도 돈다.
  GLB(PBR 재질 값, `unwrap()`을 붙이면 UV)와 4면 미리보기 PNG를 낸다. 텍스처 이미지는 만들지 않는다.
- **Blender**: 캐릭터·유기체 모델링, 리깅·스키닝·애니메이션, 텍스처 페인팅·베이킹. Forma에는 없다 (Forma 로드맵이 코어 범위 밖으로 둠).
- 2026-12-06에 v0.4.5를 실행해 6개 파트 장면의 GLB·PNG 출력과 UV 내보내기를 확인했다. README의 속도·토큰 벤치마크는 재현하지 않았다.
- GPL: 엔진으로 만든 GLB를 게임에 넣는 것과, 엔진(WASM 포함)을 게임·웹앱에 내장해 배포하는 것은 다르다. 내장 배포는 결과물에 GPL이 적용되므로 사용자 승인 없이 하지 않는다.
- 들일 때는 `npx -y forma-3d` 대신 버전을 고정하고(`forma-3d@<버전>`), 저장소의 `SKILL.md`·설치 안내 문서는 "외부 스킬" 절차대로 읽은 뒤에 쓴다.

코드 라이선스와 모델 가중치·생성물의 이용 조건은 다를 수 있다. 상업 출시 전에 모델 카드의 조건을 확인하고 기록한다.
API를 쓰는 유료 생성은 PIPELINE.game 4단계대로 실행 전에 승인을 받는다.

### 스킬 묶음 — 통째로 넣지 않는다
필요한 스킬만 골라 "외부 스킬" 절차로 들인다. 묶음 전체를 넣으면 컨텍스트만 차지하고, 읽지 않은 지시문이 들어온다.
| 묶음 | 라이선스 | 저장소 | 비고 |
|---|---|---|---|
| Godogen | MIT | github.com/htdt/godogen | 엔진 선택, 스크린샷·녹화 검수 |
| Awesome GameDev Agent Skills | Apache-2.0 | github.com/gamedev-skills/awesome-gamedev-agent-skills | 여러 엔진 공통 |
| Three.js Game Skills | MIT | github.com/majidmanzarpour/threejs-game-skills | 웹 3D |
| Blender Skills | MIT | github.com/arjun988/blender-skills | Blender 모델링·내보내기 |
| Claude Code Game Studios | MIT | github.com/Donchitos/Claude-Code-Game-Studios | 직책별 에이전트 여럿이 협업하는 구조. 이 키트는 에이전트끼리 방향을 협의하지 않으므로(AGENTS.md 역할) 구조는 들이지 않고 개별 문서만 참고한다 |

### 통합 앱 — 키트와 따로 쓰는 제품
| 도구 | 라이선스 | 저장소 |
|---|---|---|
| OhMyGame | Apache-2.0 | github.com/WhiteTowerAI/ohmygame |
| DSH Game Studio | MIT | github.com/ZSeven-W/dsh-game-studio |

자체 작업 흐름을 가진 앱이라 키트 파이프라인과 함께 돌리지 않는다. 쓴다면 결과물을 프로젝트로 가져올 때 에셋 기록 규칙만 지킨다.
