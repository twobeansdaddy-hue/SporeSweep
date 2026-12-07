#!/usr/bin/env node
// 화면 파일의 "AI 티"(slop)와 품질 문제를 규칙으로 검사한다. impeccable(npm)의 `detect`를 고정 버전으로 npx 실행한다 (LLM·키 없음).
// config.json의 ui.impeccable.enabled가 참일 때만 검사한다. 오케스트레이터는 화면을 바꾼 4단계에서 부른다 (PIPELINE).
// 사용: node tools/agentic/ui-check.mjs            기본 브랜치 대비 바뀐 화면 파일 (커밋 안 한 것·새 파일 포함)
//       node tools/agentic/ui-check.mjs --all      설정 ui.impeccable.paths 전체
//       node tools/agentic/ui-check.mjs <파일...>  지정한 파일·폴더
// 출력: JSON { ran, version, reason, scanned, counts, findings }
// 종료 코드: 0 지적 없음·검사 대상 없음·꺼짐 / 3 지적 있음 / 75 검사 실패(npx 없음, 내려받기 실패, 시간 초과) / 2 사용법·설정 오류
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findRoot, loadEnv, loadConfig, childEnv, hasCommand, run, uiCheckSettings, pickUiFiles, safeRelPath, parseImpeccable, EXIT_FALLBACK } from './lib.mjs';

const ROOT = findRoot(dirname(fileURLToPath(import.meta.url)));
loadEnv(ROOT);
const CONFIG = loadConfig(ROOT);
const s = uiCheckSettings(CONFIG);
const args = process.argv.slice(2);
const print = (o) => console.log(JSON.stringify({ version: s.version, ...o }, null, 2));
const usage = (msg) => { console.error(`${msg}\n사용: ui-check.mjs [--all | <파일·폴더...>]`); process.exit(2); };

if (s.errors.length) usage(`설정 오류: ${s.errors.join(', ')}`);
if (args.includes('--all') && args.length > 1) usage('--all은 다른 인수와 같이 쓰지 않음');
if (args.some((a) => a.startsWith('-') && a !== '--all')) usage(`모르는 옵션: ${args.find((a) => a.startsWith('-'))}`);
if (!s.enabled) { print({ ran: false, reason: 'ui.impeccable.enabled가 거짓 (config.json)', scanned: [], counts: {}, findings: [] }); process.exit(0); }

// 검사 대상
let targets;
if (args[0] === '--all') {
  if (!s.paths.length) usage('--all에는 config.json ui.impeccable.paths가 필요함 (예: ["src"])');
  targets = s.paths.filter((p) => existsSync(join(ROOT, p)));
} else if (args.length) {
  const bad = args.find((a) => !safeRelPath(a));
  if (bad) usage(`저장소 안의 상대 경로만 받음: ${bad}`);
  targets = args.filter((p) => existsSync(join(ROOT, p)));
} else {
  // -z: 경로를 NUL로 구분하고 인용·이스케이프하지 않는다 (core.quotePath 기본값에서 한글 등 비ASCII 경로가 "\355…"로 바뀌는 것을 피함).
  const git = (a) => { const r = spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' }); return r.status === 0 ? r.stdout.split('\0') : null; };
  const base = typeof CONFIG.baseBranch === 'string' && /^[\w./-]+$/.test(CONFIG.baseBranch) ? CONFIG.baseBranch : 'main';
  const committed = git(['diff', '--name-only', '-z', '--relative', `${base}...HEAD`]);
  if (committed === null) usage(`git diff ${base}...HEAD 실패 (git 저장소가 아니거나 기본 브랜치 ${base}가 없음)`);
  const changed = [...committed, ...(git(['diff', '--name-only', '-z', '--relative', 'HEAD']) ?? []), ...(git(['ls-files', '-z', '--others', '--exclude-standard']) ?? [])];
  targets = pickUiFiles(changed).filter((p) => existsSync(join(ROOT, p))); // 지운 파일은 뺀다
}
if (!targets.length) { print({ ran: false, reason: '검사할 화면 파일 없음', scanned: [], counts: {}, findings: [] }); process.exit(0); }

// npx: Windows의 Node는 npx.cmd를 직접 실행하지 못하므로 Node 옆의 npx-cli.js를 node로 실행한다.
function npx() {
  if (process.platform === 'win32') {
    const cli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
    return existsSync(cli) ? [process.execPath, [cli]] : null;
  }
  return hasCommand('npx') ? ['npx', []] : null;
}
const cmd = npx();
if (!cmd) { print({ ran: false, reason: 'npx를 찾지 못함 (Node·npm 설치 확인)', scanned: targets, counts: {}, findings: [] }); process.exit(EXIT_FALLBACK); }

// 명령 줄 길이 제한(Windows)을 넘지 않게 나눠 돌린다. 경로는 ./를 붙여 옵션으로 읽히지 않게 한다.
const findings = [], counts = {};
for (let i = 0; i < targets.length; i += 40) {
  const chunk = targets.slice(i, i + 40).map((p) => `./${p.replace(/\\/g, '/')}`);
  const r = await run(cmd[0], [...cmd[1], '--yes', `impeccable@${s.version}`, 'detect', '--json', ...chunk], { cwd: ROOT, env: childEnv(), timeoutMs: s.timeoutMs });
  const p = r.timedOut ? { ok: false, reason: `시간 초과 (${s.timeoutMs}ms)` } : parseImpeccable(r.code, r.stdout, ROOT);
  if (!p.ok) {
    const tail = `${r.stderr}`.trim().split(/\r?\n/).slice(-3).join(' / ').slice(0, 300);
    print({ ran: false, reason: `${p.reason}${tail ? ` — ${tail}` : ''}`, scanned: targets, counts, findings });
    process.exit(EXIT_FALLBACK);
  }
  findings.push(...p.findings.map((f) => ({ ...f, file: f.file.replace(/^\.\//, '') })));
  for (const [k, v] of Object.entries(p.counts)) counts[k] = (counts[k] ?? 0) + v;
}
print({ ran: true, scanned: targets, counts, findings });
process.exit(findings.length ? 3 : 0);
