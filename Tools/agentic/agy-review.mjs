#!/usr/bin/env node
// Antigravity(agy)로 교차 리뷰를 받는다. Codex 리뷰가 종료 코드 75(한도·미설치 등)로 끝났을 때 쓰는 두 번째 리뷰어다.
// 사용: node tools/agentic/agy-review.mjs [--base main] [--uncommitted] [--focus "중점 사항"] [--tier 등급] [--model 이름] [--effort 강도]
//       --tier·--model·--effort는 codex-review.mjs와 같다 (설정은 stages.review.agy, 등급은 autoSelect.tiers.<등급>.review.agy).
// 종료 코드: 0 성공 / 75 대체 경로 필요(미설치·한도·시간 초과·빈 출력·형식 아님·작업 트리가 바뀜) / 2 사용법 오류
//
// 안전: agy의 print 모드는 기본으로 파일 편집과 셸 명령을 승인 없이 실행한다. 리뷰는 --mode plan으로 돌려
// 편집·명령을 막고(명령은 headless에서 자동 거부), diff는 agy 작업 폴더의 파일로 넘겨 읽기만 하게 한다.
// 그래도 실행 전후 작업 트리를 비교해, 바뀌었으면 리뷰를 버리고 75로 끝낸다 (되돌리지는 않는다).
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findRoot, loadEnv, loadConfig, childEnv, agyWorkspace, stageSettings, withTier, agyModelArgs, agyPinned, pickEffort, hasCommand, run, exitFailure, classifyAgyReview, gitSnapshot, isKeyFilePath, EXIT_FALLBACK } from './lib.mjs';

const ROOT = findRoot(dirname(fileURLToPath(import.meta.url)));
loadEnv(ROOT);
const CONFIG = loadConfig(ROOT);
const CFG = CONFIG.agy ?? {};
const MAX_DIFF = Number.isInteger(CFG.reviewMaxDiffBytes) && CFG.reviewMaxDiffBytes > 0 ? CFG.reviewMaxDiffBytes : 400000;

const args = process.argv.slice(2);
let base = CONFIG.baseBranch ?? 'main', uncommitted = false, focus = '', tier = '', model = '', effort = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--base') base = args[++i];
  else if (args[i] === '--uncommitted') uncommitted = true;
  else if (args[i] === '--focus') focus = args[++i] ?? '';
  else if (args[i] === '--tier') tier = args[++i] ?? '';
  else if (args[i] === '--model' || args[i] === '--effort') {
    const v = args[++i];
    if (v === undefined || v.trim() === '') { console.error(`${args[i - 1]}에 값이 없습니다`); process.exit(2); }
    if (args[i - 1] === '--model') model = v.trim(); else effort = v.trim();
  }
  else { console.error(`알 수 없는 인자: ${args[i]}`); process.exit(2); }
}
if (typeof base !== 'string' || !/^[\w./-]+$/.test(base) || base.startsWith('-')) { console.error(`기본 브랜치 이름이 이상합니다: ${base}`); process.exit(2); }

let modelArgs;
try {
  const stage = stageSettings(withTier(CONFIG, tier, model ? { 'review.agy': model } : {}), 'review', 'agy');
  modelArgs = agyModelArgs({ model: model || stage.model, effort: pickEffort(effort, agyPinned(model) ? '' : stage.effort) });
} catch (e) { console.error(e.message); process.exit(2); }

function fallback(reason, detail = '') {
  console.log(`AGY_REVIEW_UNAVAILABLE: ${reason}`);
  if (detail) console.log(detail.trim().slice(-800));
  console.log('→ reviewer 서브에이전트로 같은 리뷰를 진행하세요.');
  process.exit(EXIT_FALLBACK);
}

const git = (a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

// 리뷰할 diff. --uncommitted면 추적 파일 변경 + 새 파일 목록(내용은 agy가 읽는다).
// 키 파일(.env, .env.*)이 변경에 들어 있으면 diff에서 빼고 알린다. diff 파일은 가드가 이름만 보므로 그대로 넘기면 키가 새어 나간다.
const range = uncommitted ? ['HEAD'] : [`${base}...HEAD`];
const names = git(['diff', '--name-only', '-z', ...range]);
if (names.error || names.status !== 0) fallback(`git diff ${range[0]} 실패${uncommitted ? '' : ` (기본 브랜치 ${base}가 있는지 확인)`}`, names.stderr || names.error?.message || '');
const keyFiles = names.stdout.split('\0').filter(Boolean).filter(isKeyFilePath);
const exclude = keyFiles.length ? ['--', '.', ...keyFiles.map((f) => `:(exclude,literal)${f}`)] : [];
const d = git(['diff', ...range, ...exclude]);
if (d.error || d.status !== 0) fallback(`git diff ${range[0]} 실패`, d.stderr || d.error?.message || '');
let diff = d.stdout;
if (uncommitted) {
  const u = git(['ls-files', '-z', '--others', '--exclude-standard']);
  if (u.error || u.status !== 0) fallback('git ls-files 실패', u.stderr || u.error?.message || '');
  const untracked = u.stdout.split('\0').filter(Boolean);
  keyFiles.push(...untracked.filter(isKeyFilePath));
  const listed = untracked.filter((f) => !isKeyFilePath(f));
  diff += listed.length ? `\n# 새 파일 (내용은 파일을 직접 읽어 확인)\n${listed.map((f) => `# ${f}`).join('\n')}\n` : '';
}
if (keyFiles.length) console.log(`WARN_KEY_FILES: 키 파일이 변경에 들어 있어 리뷰에서 뺐습니다: ${keyFiles.join(', ')} — 커밋·스테이징된 키 파일인지 사용자에게 알리세요`);
if (!diff.trim()) { console.log('NO_ISSUES\n(리뷰할 변경 없음)'); process.exit(0); }
if (Buffer.byteLength(diff) > MAX_DIFF) fallback(`diff가 ${Buffer.byteLength(diff)}바이트로 agy.reviewMaxDiffBytes(${MAX_DIFF})를 넘음`);
if (!hasCommand('agy')) fallback('Antigravity CLI(agy)가 설치되어 있지 않습니다.');

const ws = agyWorkspace(ROOT);
const snap = () => { try { return gitSnapshot(ROOT); } catch (e) { fallback(`${e.message}. 변경을 감지할 수 없어 agy를 쓰지 않습니다`); } };
const before = snap(); // diff 파일을 쓰기 전에 뜬다 (작업 폴더를 git이 무시하지 않는 프로젝트에서도 전후가 같게)
const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`; // 동시 실행에서도 겹치지 않게
const diffName = `review-${stamp}.diff`;
const diffPath = join(ws, diffName);
writeFileSync(diffPath, diff);

const scope = uncommitted ? '커밋되지 않은 변경' : `기본 브랜치 ${base} 대비 현재 브랜치의 변경`;
const prompt = `너는 이 저장소의 독립 리뷰어다. 파일을 수정하지 말고, 계획 문서도 만들지 말고, 리뷰만 한다.
셸 명령은 실행할 수 없다. 파일 읽기 도구만 쓴다.
리뷰 대상: ${scope}. diff는 ${diffPath} 파일에 있다. 먼저 그 파일을 읽어라.
저장소는 ${ROOT} 이다. AGENTS.md를 읽어 프로젝트 규칙을 확인하고, 변경을 판단하는 데 필요한 주변 코드도 읽어라.
중점: 정확성(엣지 케이스, 오류 처리), 보안(입력 검증, 인증, 비밀값 노출), 테스트 누락, 요청 범위를 벗어난 변경.${focus ? `\n추가 중점: ${focus}` : ''}
출력은 아래 형식의 목록만 쓴다. 설명 문단은 쓰지 않는다.
- [must_fix|should_fix|nit] 파일:줄 — 문제 — 제안
지적 사항이 없으면 NO_ISSUES 한 줄만 출력한다.`;

// 플래그는 반드시 --print 앞에 둔다 (뒤에 두면 프롬프트로 처리됨).
const argv = ['--add-dir', ROOT, '--print-timeout', CFG.printTimeout ?? '10m', '--mode', 'plan', ...modelArgs, '--print', prompt];
const res = await run('agy', argv, { cwd: ws, timeoutMs: CFG.timeoutMs ?? 600000, pty: true, env: childEnv() });
try { rmSync(diffPath); } catch { /* 이미 없음 */ }
if (snap() !== before) {
  fallback('agy 실행 중 작업 트리가 바뀌었습니다. 리뷰를 버립니다. git status·git diff로 무엇이 바뀌었는지 확인하고 되돌릴지 정하세요 (자동으로 되돌리지 않음).');
}

const combined = `${res.stdout}\n${res.stderr}`;
if (res.timedOut) fallback('시간 초과');
if (res.code !== 0) fallback(`Antigravity ${exitFailure(res)}`, combined);
const out = res.stdout.trim();
if (!out) fallback(`출력이 비어 있습니다 (종료 코드 ${res.code})`, res.stderr);
const review = classifyAgyReview(out);
if (!review.ok) fallback(review.reason, out);

const outDir = join(ROOT, '.agentic', 'reviews');
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `agy-${stamp}.md`);
writeFileSync(file, review.text + '\n');
console.log(review.text);
console.log(`\nREVIEW_FILE=${file}`);
console.log(`SUMMARY must_fix=${review.counts.must_fix} should_fix=${review.counts.should_fix} nit=${review.counts.nit}`);
