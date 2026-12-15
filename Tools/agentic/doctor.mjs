#!/usr/bin/env node
// 환경 점검: 필요한 CLI, 로그인 상태, 키, 판정 모델 연결, Antigravity 금지 목록을 확인한다.
// 사용: node tools/agentic/doctor.mjs [--ping]   (--ping: 판정 모델에 실제 요청 1건)
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { plan as ciPlan } from './ci.mjs';
import { cdConfig, validate as cdValidate } from './cd.mjs';
import { findRoot, loadEnv, loadConfig, childEnv, globalEnvPath, readRegistry, compareVersions, stageSettings, codexModelArgs, agyModelArgs, autoSelectOn, tierNames, withTier, TIER_TARGETS, SUBAGENT_MODELS, hasCommand, run, orcaSettings, uiCheckSettings } from './lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = findRoot(HERE);
loadEnv(ROOT);
const ping = process.argv.includes('--ping');

const rows = [];
const add = (status, item, detail = '') => rows.push({ status, item, detail });

// Node
const [maj, min] = process.versions.node.split('.').map(Number);
const nodeOk = (maj === 22 && min >= 19) || (maj === 24 && min >= 11) || maj >= 26;
add(nodeOk ? 'OK' : 'WARN', `Node ${process.versions.node}`, nodeOk ? '' : 'REA는 22.19+ / 24.11+ / 26+ 필요');

// CLI
for (const [cmd, hint] of [
  ['git', 'Xcode Command Line Tools 또는 brew install git'],
  ['claude', 'Claude Code 설치'],
  ['codex', 'npm i -g @openai/codex → codex login'],
  ['agy', 'curl -fsSL https://antigravity.google/cli/install.sh | bash → agy 실행 후 로그인'],
]) add(hasCommand(cmd) ? 'OK' : (cmd === 'git' || cmd === 'claude' ? 'FAIL' : 'WARN'), `${cmd} 설치`, hasCommand(cmd) ? '' : hint);

// Orca (선택): config.json orca.enabled가 참일 때만 경고한다. 런타임·작업 공간은 orca.mjs status가 본다.
{
  const o = orcaSettings(loadConfig(ROOT)), has = hasCommand('orca');
  if (o.errors.length) add('WARN', 'Orca 설정', o.errors.join(', '));
  if (o.enabled) add(has ? 'OK' : 'WARN', 'orca 설치 (워커 켜짐)', has ? `에이전트 ${o.agent}, 동시 ${o.maxWorkers}개 — 사용 가능 여부: node tools/agentic/orca.mjs status` : 'Orca 앱 설치 — 없으면 오케스트레이터가 순차 구현');
  else if (has) add('OK', 'orca 설치 (워커 꺼짐)', '병렬 구현에 쓰려면 config.json orca.enabled를 true로');
}

// UI 규칙 검사 (config.json ui.impeccable). 설정만 본다 — 실제 검사는 ui-check.mjs가 npx로 내려받아 돌린다.
{
  const u = uiCheckSettings(loadConfig(ROOT));
  if (u.errors.length) add('WARN', 'UI 검사 설정', u.errors.join(', '));
  else if (u.enabled) add('OK', `UI 검사 켜짐 (impeccable ${u.version})`, '화면을 바꾸면 node tools/agentic/ui-check.mjs — 처음 실행 때 npm에서 내려받음');
  else add('OK', 'UI 검사 꺼짐', '웹 화면이 있는 프로젝트면 config.json ui.impeccable.enabled를 true로');
}

if (hasCommand('codex')) {
  const r = await run('codex', ['login', 'status'], { timeoutMs: 20000, env: childEnv() });
  const lines = `${r.stdout}${r.stderr}`.trim().split('\n');
  const out = lines.find((l) => /logged in/i.test(l)) ?? lines.pop();
  add(r.code === 0 ? 'OK' : 'WARN', 'codex 로그인', r.code === 0 ? out : '`codex login` 실행 (ChatGPT 계정)');
}

// Antigravity 금지 목록
const agySettings = join(homedir(), '.gemini', 'antigravity-cli', 'settings.json');
if (hasCommand('agy')) {
  let deny = [];
  try { deny = JSON.parse(readFileSync(agySettings, 'utf8'))?.permissions?.deny ?? []; } catch { /* 없음 */ }
  const hasRm = deny.includes('command(rm)');
  add(hasRm ? 'OK' : 'WARN', 'agy 금지 목록', hasRm ? deny.join(', ') : `${agySettings} 에 permissions.deny 추가 (bash setup-mac.sh)`);
  // 공용 키 파일 읽기 금지 규칙: 사용자가 직접 연 agy도 막는다 (키트 스크립트는 따로 PreToolUse 가드를 씀).
  const keyRule = `read_file(${globalEnvPath()})`;
  add(deny.includes(keyRule) ? 'OK' : 'WARN', 'agy 공용 키 파일 읽기 차단', deny.includes(keyRule) ? '' : `${keyRule} 를 permissions.deny에 추가 (bash setup-mac.sh)`);
}

// 결정 모델 키
const cf = process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN;
add(cf ? 'OK' : 'WARN', 'Cloudflare 키', cf ? '' : `${globalEnvPath()} 에 채우기 (모든 프로젝트 공용) — 없으면 판정 단계를 건너뜀`);
for (const k of ['TYPESAFE_API_KEY', 'OPENROUTER_API_KEY', 'DECIDE_LOCAL_URL', 'DECIDE_OPENAI_URL']) if (process.env[k]) add('OK', `${k} 설정됨`);
// 프로젝트 스크립트용 서비스 키 (env-run으로 넘겨줌). 없어도 키트 동작에는 문제없으므로 있을 때만 표시한다.
const serviceKeys = ['ELEVENLABS_API_KEY', 'CLOUDFLARE_PAGES_API_TOKEN'].filter((k) => process.env[k]);
if (serviceKeys.length) add('OK', `서비스 키 설정됨: ${serviceKeys.join(', ')}`, 'node tools/agentic/env-run.mjs -- <명령> 으로 프로젝트 스크립트에 넘김');

if (ping) {
  const r = await run(process.execPath, [join(HERE, 'decide.mjs'), 'review-triage', '--state', 'Variable name `x` could be more descriptive.'], { cwd: ROOT, timeoutMs: 30000 });
  let j = {};
  try { j = JSON.parse(r.stdout); } catch { /* 무시 */ }
  if (j.fallback === false) add('OK', `판정 모델 응답 (${j.provider}/${j.model})`, `${j.latencyMs}ms, 결과=${j.answers?.severity?.value}`);
  else add('WARN', '판정 모델 응답 실패', JSON.stringify(j.attempts ?? j.error ?? r.stdout).slice(0, 300));
}

// 단계별 모델·추론 강도 (config.json stages). 빈 값은 도구 기본값.
const CONFIG = loadConfig(ROOT);
const AGY_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];          // agy --help 기준
function stageCheck(cfg, stage, agent) {
  let model = '', effort = '';
  const problems = [];
  try { ({ model, effort } = stageSettings(cfg, stage, agent)); } catch (e) { problems.push(e.message); }
  if (!problems.length && stage !== 'subagents') {
    try { (agent === 'agy' ? agyModelArgs : codexModelArgs)({ model, effort }); } catch (e) { problems.push(e.message); }
  }
  if (stage === 'subagents' && effort && !/^[a-z]+$/.test(effort)) problems.push(`강도 "${effort}"는 소문자 단어여야 함`);
  else if (effort && agent !== 'codex' && !AGY_EFFORTS.includes(effort)) problems.push(`강도는 ${AGY_EFFORTS.join('|')} 중 하나`);
  if (stage === 'subagents' && !SUBAGENT_MODELS.includes(model)) problems.push(`모델은 ${SUBAGENT_MODELS.filter(Boolean).join('|')} 중 하나`);
  return { problems, text: `${model || '기본값'} / 강도 ${effort || '기본값'}` };
}
for (const [stage, agent] of [['review', 'codex'], ['implement', 'codex'], ['review', 'agy'], ['research', 'agy'], ['subagents', 'reviewer'], ['subagents', 'researcher']]) {
  const { problems, text } = stageCheck(CONFIG, stage, agent);
  add(problems.length ? 'WARN' : 'OK', `모델 ${stage}.${agent}`, problems.length ? problems.join(', ') : text);
}
// 요청 난이도 등급별 값 (config.json autoSelect). 등급마다 stages 위에 덮은 결과를 같은 규칙으로 검사한다.
if (!CONFIG.autoSelect) add('WARN', '난이도별 모델 선택 설정 없음', 'install.mjs <경로> --update 로 config.json에 autoSelect 추가');
else if (!autoSelectOn(CONFIG)) add('OK', '난이도별 모델 선택 꺼짐', 'autoSelect.enabled를 true로 바꾸면 켜짐');
else for (const tier of tierNames(CONFIG)) {
  const problems = [], parts = [];
  try {
    const cfg = withTier(CONFIG, tier);
    for (const [stage, agent] of TIER_TARGETS) {
      const c = stageCheck(cfg, stage, agent);
      problems.push(...c.problems.map((p) => `${stage}.${agent}: ${p}`));
      parts.push(`${stage === 'subagents' ? agent : `${stage}.${agent}`} ${c.text}`);
    }
  } catch (e) { problems.push(e.message); }
  add(problems.length ? 'WARN' : 'OK', `등급 ${tier}`, problems.length ? problems.join(', ') : parts.join(' · '));
}

// 설치된 키트 버전 (install.mjs가 기록)
let selfPkg = null;
try { selfPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')); } catch { /* 일반 프로젝트 */ }
if (selfPkg?.name === 'agentic-kit') add('OK', `키트 저장소 자체 (${selfPkg.version})`);
else try {
  const kit = JSON.parse(readFileSync(join(ROOT, '.agentic', 'kit.json'), 'utf8'));
  add('OK', `키트 ${kit.version}`, `${kit.commit ?? '커밋 정보 없음'}, 설치 ${kit.installedAt?.slice(0, 10) ?? '?'}`);
  // 등록된 키트 폴더에 더 새 버전이 있으면 알린다.
  const { kitPath } = readRegistry();
  let latest = null;
  try { latest = JSON.parse(readFileSync(join(kitPath, 'package.json'), 'utf8')).version; } catch { /* 키트 폴더를 모름 */ }
  if (latest && compareVersions(latest, kit.version) > 0) add('WARN', `키트 새 버전 ${latest}`, `node ${join(kitPath, 'install.mjs')} --update-all`);
} catch { add('WARN', '키트 버전 기록 없음', 'install.mjs <경로> --update 로 .agentic/kit.json 생성'); }

// install.mjs --update가 남긴 파일: .kit-new(합칠 새 버전), .kit-old·.kit-new.bak(덮어쓰기 전 보관본)
const pending = [], kept = [];
(function scan(dir, depth) {
  if (depth > 4) return;
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; } // 없거나 읽을 수 없는 폴더
  for (const e of entries) {
    const rel = join(dir, e.name).slice(ROOT.length + 1);
    if (e.name.endsWith('.kit-new')) pending.push(rel);
    else if (e.name.endsWith('.kit-old') || e.name.endsWith('.kit-new.bak')) kept.push(rel);
    else if (e.isDirectory() && ['.agentic', '.claude', '.github', 'tools', 'agents', 'commands', 'agentic', 'decisions', 'references', 'workflows'].includes(e.name)) scan(join(dir, e.name), depth + 1);
  }
})(ROOT, 0);
if (pending.length) add('WARN', `합치지 않은 키트 새 버전 ${pending.length}개`, `${pending.join(', ')} — 원본과 비교해 합친 뒤 지우세요`);
if (kept.length) add('WARN', `키트 업데이트 보관본 ${kept.length}개`, `${kept.join(', ')} — 확인한 뒤 지우세요`);

// CI (.github/workflows/agentic-ci.yml + config.json의 ci)
if (selfPkg?.name !== 'agentic-kit') {
  const p = ciPlan(loadConfig(ROOT));
  const top = spawnSync('git', ['-C', ROOT, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  const atTop = top.status !== 0 || realpathSync(top.stdout.trim()) === realpathSync(ROOT);
  const wfExists = existsSync(join(ROOT, '.github', 'workflows', 'agentic-ci.yml'));
  const wantGithub = loadConfig(ROOT)?.ci?.github === true;
  if (!wantGithub && !wfExists) add('OK', p.enabled ? `로컬 CI 켜짐 (${p.steps}단계)` : '로컬 CI 비밀값 검사만', p.enabled ? 'push 전에 node tools/agentic/ci.mjs run' : '프로젝트 검사를 켜려면 node tools/agentic/ci.mjs suggest');
  else if (!wantGithub) add('WARN', 'GitHub CI 워크플로가 남아 있음', 'ci.github가 거짓인데 .github/workflows/agentic-ci.yml이 있습니다 (프로젝트에서 고친 파일이라 지우지 않음) — 쓰지 않으면 지우세요');
  else if (!wfExists) add('WARN', 'CI 워크플로 없음', 'install.mjs <경로> --update 로 .github/workflows/agentic-ci.yml 설치');
  else if (!atTop) add('WARN', 'CI 워크플로가 동작하지 않는 위치', `키트가 저장소 하위 폴더에 설치됨 — GitHub은 ${top.stdout.trim()}/.github/workflows만 읽습니다. 최상위 워크플로에서 이 폴더를 working-directory로 지정하세요`);
  else if (p.enabled) add('OK', `CI 켜짐 (${p.steps}단계, ${p.runner})`, '로컬 확인: node tools/agentic/ci.mjs run');
  else add('OK', 'CI 비밀값 검사만', '프로젝트 검사를 켜려면 node tools/agentic/ci.mjs suggest');
  for (const n of p.notes) add('WARN', 'CI 설정', n);
  // 배포 (config.json의 cd). 켜져 있을 때만 설정을 검사한다.
  const cd = cdConfig(loadConfig(ROOT));
  if (cd.enabled === true) {
    const { errors } = cdValidate(cd, ROOT);
    if (errors.length) add('WARN', `배포 설정 오류 ${errors.length}건 (${cd.target || '대상 없음'})`, errors[0]);
    else add('OK', `배포 켜짐 (${cd.target})`, 'node tools/agentic/cd.mjs plan 으로 확인, 실제 배포는 승인 후 --yes');
  }
}

// 파일
for (const f of ['AGENTS.md', 'CLAUDE.md', '.agentic/PIPELINE.md', '.claude/settings.json', '.mcp.json'])
  add(existsSync(join(ROOT, f)) ? 'OK' : 'FAIL', `파일 ${f}`);

// 프로필 (install.mjs --profile <이름>이 .agentic/kit.json에 기록). 절차 문서가 있고 CLAUDE.md가 불러오는지, AGENTS.md에 구역이 있는지 본다.
let profiles = [];
try { const p = JSON.parse(readFileSync(join(ROOT, '.agentic', 'kit.json'), 'utf8')).profiles; if (Array.isArray(p)) profiles = p.filter((n) => typeof n === 'string'); } catch { /* 기록 없음 */ }
const readText = (f) => { try { return readFileSync(join(ROOT, f), 'utf8'); } catch { return ''; } };
for (const name of profiles) {
  const doc = `.agentic/PIPELINE.${name}.md`, problems = [];
  if (!existsSync(join(ROOT, doc))) problems.push(`${doc} 없음`);
  else if (!readText('CLAUDE.md').split(/\r?\n/).some((l) => l.trim() === `@${doc}`)) problems.push(`CLAUDE.md가 @${doc}를 불러오지 않음`);
  if (!readText('AGENTS.md').includes(`<!-- agentic-kit:${name}:start -->`)) problems.push(`AGENTS.md에 ${name} 프로필 구역 없음`);
  add(problems.length ? 'WARN' : 'OK', `프로필 ${name}`, problems.length ? `${problems.join(', ')} — install.mjs <경로> --update 로 복구` : '');
}

const icon = { OK: '✔', WARN: '!', FAIL: '✘' };
console.log(`저장소: ${ROOT}\n`);
for (const r of rows) console.log(`${icon[r.status]} ${r.item}${r.detail ? `  — ${r.detail}` : ''}`);
const fails = rows.filter((r) => r.status === 'FAIL').length, warns = rows.filter((r) => r.status === 'WARN').length;
console.log(`\n${fails ? '필수 항목이 빠져 있습니다.' : warns ? '동작은 하지만 일부 단계가 대체 경로로 진행됩니다.' : '모든 준비가 끝났습니다.'}`);
process.exit(fails ? 1 : 0);
