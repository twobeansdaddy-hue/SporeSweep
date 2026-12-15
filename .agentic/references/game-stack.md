# 게임 제작 도구 참고 (game 프로필)

엔진·도구를 고르거나, 실행 확인(4-1단계)·에셋 제작 방법을 정할 때 본다.
이 문서는 **후보 목록**이다. 키트는 아무것도 설치하지 않고, 프로젝트가 쓰기로 한 도구와 명령은 AGENTS.md "프로젝트" 절에 적는다.
저장소 존재와 라이선스는 2026-12-05("엔진에 붙이는 라이브러리"·"3D 캐릭터 후처리"·"큰 코드베이스"는 2026-12-14)에 GitHub에서 확인했다. 별 개수·성능·품질은 확인하지 않았다. 쓰기 전에 다시 본다.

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

### 엔진에 붙이는 라이브러리 — 엔진 내장 기능으로 안 될 때만
game 프로필 코드 규칙("엔진이 가진 기능을 먼저 쓴다")대로, 내장 기능으로 안 되는 이유를 적고 승인받은 뒤 들인다.
| 도구 | 라이선스 | 저장소 | 언제 |
|---|---|---|---|
| Godot Voxel | MIT | github.com/Zylann/godot_voxel | Godot에서 파고 짓는 복셀 지형이 게임의 핵심일 때. C++ 모듈이라 엔진을 소스에서 빌드하거나 저장소가 내는 확장판 빌드를 쓴다. 일반 설치본에 넣는 애드온이 아니다 |
| Effekseer | MIT | github.com/effekseer/Effekseer | 파티클 이펙트를 전용 편집기로 만들 때. 엔진에는 엔진별 플러그인을 따로 받아 붙인다 (Godot·Unity 등) |
| ozz-animation | MIT로 알려짐(GitHub이 표준 라이선스로 인식 못 함, 들이기 전에 LICENSE 확인) | github.com/guillaumeblanc/ozz-animation | **직접 만든 엔진에서만.** Godot·Unity는 자체 애니메이션 시스템을 쓴다 |
| Recast Navigation | Zlib | github.com/recastnavigation/recastnavigation | **직접 만든 엔진에서만.** Godot·Unity는 내장 내비게이션을 쓴다. 길찾기 끼임은 라이브러리보다 에이전트 반경·맵 설정 조정으로 푼다 |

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

### 3D 캐릭터 후처리 (Blender 중심) — 생성 모델을 게임에 넣을 수 있게 다듬기
이미지 → 3D 생성 결과는 손가락 수·구멍·뒤틀린 면이 흔하다. 아래는 검사 → 수리 → 리깅 → 애니메이션 → 내보내기 순서의 후보다.
에이전트가 이 도구들로 스크립트를 짜서 돌리는 것은 Blender가 있는 컴퓨터에서만 된다 (MCP for Blender, 위).
| 단계 | 도구 | 라이선스 | 저장소 | 비고 |
|---|---|---|---|---|
| 검사·간단 수리 | trimesh | MIT | github.com/mikedh/trimesh | 파이썬. 면 수·구멍·뒤집힌 법선 검사. Blender 없이도 돈다 |
| 수리 | PyMeshLab | GPL-3.0 | github.com/cnr-isti-vclab/PyMeshLab | 구멍 메우기, 망가진 면 정리, 다듬기 |
| 수리 | libigl (파이썬) | GPL-3.0 | github.com/libigl/libigl-python-bindings | 자른 자리 매끄럽게 |
| 리토폴로지 | Instant Meshes | 표준 라이선스 아님 (들이기 전에 LICENSE 확인) | github.com/wjakob/instant-meshes | 사각 메시로 다시 짜기. 2022년 이후 갱신 없음 |
| 리깅 | GameRig | GPL-2.0 | github.com/Arminando/GameRig | Rigify 기반 게임용 자동 리깅 (Blender 애드온) |
| 스킨 가중치 | Robust Skin Weights Transfer | MIT | github.com/rin-23/RobustSkinWeightsTransferCode | 기존 캐릭터의 가중치를 새 몸에 옮김. 논문 예제 코드 |
| 리타깃 | Blender Animation Retargeting | **라이선스 없음** | github.com/Mwni/blender-animation-retargeting | 애드온으로 설치해 쓰는 것만. 코드를 가져다 고치거나 배포하지 않는다 |
| 2차 움직임 | Wiggle 2 | GPL-3.0 | github.com/shteeve3d/blender-wiggle-2 | 망토·머리카락 흔들림. 2024년 이후 갱신 없음, 쓰는 Blender 버전에서 확인 |
| 베이킹 | BakeLab 2 | GPL-3.0 | github.com/specoolar/Blender-BakeLab2 | 머티리얼을 텍스처로 굽기 |
| 내보내기 | glTF Blender IO | Apache-2.0 | github.com/KhronosGroup/glTF-Blender-IO | Blender에 기본 포함. GLB로 내보내 엔진에 넣는다 |
- GPL 애드온·라이브러리로 **만든 모델·애니메이션 파일**에는 GPL이 붙지 않는다. 그 도구의 코드를 게임에 넣어 배포할 때만 적용된다.
- "그림 한 장으로 40분" 같은 소개 글의 시간·코드 줄 수는 재현하지 않았다. 사람이 결과를 보기 전까지 품질은 "미확인"이다 (game 프로필 확인과 보고).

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
| Blender Skills (EL4CTEO) | MIT | github.com/EL4CTEO/blender-skills | 리깅·베이킹·애니메이션·내보내기 절차. Blender 5.3 기준 |
| Claude Code Game Studios | MIT | github.com/Donchitos/Claude-Code-Game-Studios | 직책별 에이전트 여럿이 협업하는 구조. 이 키트는 에이전트끼리 방향을 협의하지 않으므로(AGENTS.md 역할) 구조는 들이지 않고 개별 문서만 참고한다 |

### 통합 앱 — 키트와 따로 쓰는 제품
| 도구 | 라이선스 | 저장소 |
|---|---|---|
| OhMyGame | Apache-2.0 | github.com/WhiteTowerAI/ohmygame |
| DSH Game Studio | MIT | github.com/ZSeven-W/dsh-game-studio |

자체 작업 흐름을 가진 앱이라 키트 파이프라인과 함께 돌리지 않는다. 쓴다면 결과물을 프로젝트로 가져올 때 에셋 기록 규칙만 지킨다.

## 큰 코드베이스 — 탐색 토큰이 많이 들 때만
| 도구 | 라이선스 | 저장소 | 비고 |
|---|---|---|---|
| Graphify | Apache-2.0 | github.com/Graphify-Labs/graphify | 저장소를 지식 그래프로 만들어 에이전트가 필요한 곳만 읽게 하는 파이썬 CLI·스킬. 파일이 수천 개인 Unity·Godot 프로젝트에서만 시험할 만하다. 작은 저장소는 검색 몇 번이 더 싸다. 그래프를 최신으로 유지하는 비용이 있고, 절감 폭은 재지 않았다 — 들이면 같은 작업의 토큰 사용량을 전후로 비교한다 |
