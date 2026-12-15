// 공통 유틸: 저장소 루트 찾기, .env 로드, 설정 로드, 외부 CLI 실행
import { existsSync, readFileSync, writeFileSync, mkdirSync, lstatSync, readlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export const EXIT_FALLBACK = 75; // 오케스트레이터에게 "대체 경로로 가라"는 신호

export function findRoot(start) {
  for (const base of [process.cwd(), start]) {
    let dir = base;
    while (true) {
      if (existsSync(join(dir, '.agentic', 'config.json'))) return dir;
      const up = dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  return process.cwd();
}

// 모든 프로젝트가 같이 쓰는 키 파일. 키트 폴더가 아니라 홈에 두므로 프로젝트에 복사·커밋되지 않는다.
export function globalEnvPath() {
  if (process.env.AGENTIC_ENV_FILE) return process.env.AGENTIC_ENV_FILE;
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(base, 'agentic-kit', '.env');
}

// 키트를 설치한 프로젝트 목록. 공용 키 파일과 같은 폴더에 둔다 (예: ~/.config/agentic-kit/projects.json).
// { kitPath: 키트 폴더, projects: [{ path, version, updatedAt }] }
export function registryPath() {
  return join(dirname(globalEnvPath()), 'projects.json');
}

export function readRegistry() {
  try {
    const r = JSON.parse(readFileSync(registryPath(), 'utf8'));
    return { kitPath: r.kitPath ?? null, projects: Array.isArray(r.projects) ? r.projects : [] };
  } catch { return { kitPath: null, projects: [] }; }
}

export function registerProject(path, version, kitPath) {
  const reg = readRegistry();
  const entry = { path, version, updatedAt: new Date().toISOString() };
  const i = reg.projects.findIndex((p) => p.path === path);
  if (i >= 0) reg.projects[i] = entry; else reg.projects.push(entry);
  reg.kitPath = kitPath;
  mkdirSync(dirname(registryPath()), { recursive: true });
  writeFileSync(registryPath(), JSON.stringify(reg, null, 2) + '\n');
}

// "1.2.3" 비교: a가 크면 양수
export function compareVersions(a, b) {
  const pa = String(a ?? '0').split('.').map(Number), pb = String(b ?? '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

// 우선순위: 셸 환경변수 > 프로젝트 .env > 전역 키 파일
export function loadEnv(root) {
  loadEnvFile(join(root, '.env'));
  loadEnvFile(globalEnvPath());
}

// 키 파일(.env·공용 키 파일)에 값이 적힌 변수 이름. 셸에 같은 이름이 이미 있어서 대입하지 않았어도 기록한다
// (env-run으로 실행된 키트 스크립트처럼 키가 셸에 들어와 있는 경우에도 외부 에이전트에 넘기지 않으려고).
const loadedKeys = new Set();

export function loadEnvFile(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    // 빈 값(KEY=)은 건너뛴다. .env.example을 그대로 복사한 프로젝트가 전역 키를 가리지 않게.
    if (v === '') continue;
    loadedKeys.add(m[1]);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

// 외부 에이전트(codex·agy) 자식 프로세스에 넘기지 않는 키: 키 파일에서 읽은 모든 변수와,
// 셸에 있더라도 키트·서비스 키로 알려진 이름(ElevenLabs 등). 프로젝트 스크립트에는 env-run.mjs로 넘긴다.
const KIT_SECRET_RE = /^(CLOUDFLARE_|TYPESAFE_|OPENROUTER_|DECIDE_LOCAL_|DECIDE_OPENAI_|ELEVENLABS_)/;
// strict: 파일을 고칠 수 있는 외부 에이전트(codex-implement)용. 이름이 비밀값처럼 보이는 셸 변수도 뺀다
// (GITHUB_TOKEN, AWS_SECRET_ACCESS_KEY, NPM_TOKEN 등). Codex 자신의 인증에 쓰이는 OPENAI_·CODEX_ 변수는 남긴다.
const GENERIC_SECRET_RE = /(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|CREDENTIAL|SESSION_?KEY|ACCESS_?KEY)/i;
const AGENT_OWN_RE = /^(OPENAI_|CODEX_)/;
export function childEnv({ strict = false } = {}) {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    !KIT_SECRET_RE.test(k) && !loadedKeys.has(k) && !(strict && GENERIC_SECRET_RE.test(k) && !AGENT_OWN_RE.test(k))));
}

export function loadConfig(root) {
  try { return JSON.parse(readFileSync(join(root, '.agentic', 'config.json'), 'utf8')); } catch { return {}; }
}

// 단계별 모델·추론 강도 (config.json의 stages.<단계>.<에이전트>). 빈 값은 각 도구의 전역 기본값을 쓴다.
// agy는 예전 설정 키 agy.model도 계속 받는다.
export function stageSettings(config, stage, agent) {
  const s = config?.stages?.[stage]?.[agent] ?? {};
  const text = (v, key) => {
    if (v === undefined || v === null || v === '') return '';
    if (typeof v !== 'string') throw new Error(`stages.${stage}.${agent}.${key}는 문자열이어야 합니다`);
    return v.trim();
  };
  const model = text(s.model, 'model') || (agent === 'agy' ? text(config?.agy?.model, 'model') : '');
  return { model, effort: text(s.effort, 'effort') };
}

// 강도는 codex 설정 문자열(-c) 안에 들어가므로 소문자 단어만 받는다. 이상하면 예외.
function checkEffort(effort) {
  if (effort && !/^[a-z]+$/.test(effort)) throw new Error(`추론 강도 값이 이상합니다: ${effort} (예: low, medium, high)`);
}

// 모델은 그대로 CLI 인자가 되므로, 옵션으로 읽힐 수 있는 값(-로 시작)과 제어 문자를 거부한다.
// agy 표시 이름처럼 공백·괄호가 있는 값은 허용한다.
function checkModel(model) {
  if (model && (model.startsWith('-') || /[\x00-\x1f\x7f]/.test(model))) throw new Error(`모델 값이 이상합니다: ${JSON.stringify(model)}`);
}

// codex exec 인자: -m <모델>, -c model_reasoning_effort="<강도>" (~/.codex/config.toml 값을 이번 실행만 덮어씀)
export function codexModelArgs({ model, effort }) {
  checkModel(model); checkEffort(effort);
  return [...(model ? ['-m', model] : []), ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : [])];
}

// agy 인자: --model <모델>, --effort <low|medium|high|xhigh|max>
// agy는 모델 ID에 강도가 붙어 있으면(…-low) 다른 --effort와 함께 쓰면 실행을 거부하고,
// 표시 이름("Gemini 3.8 Flash (Low)")에는 --effort를 받지 않는다. 호출 전에 같은 규칙으로 막는다.
const AGY_SUFFIX_RE = /-(low|medium|high|xhigh|max)$/;
// 모델 값에 강도가 이미 들어 있는가 (…-low 같은 ID, 또는 표시 이름)
export function agyPinned(model) {
  return !!model && (AGY_SUFFIX_RE.test(model) || /[\s()]/.test(model));
}
export function agyModelArgs({ model, effort }) {
  checkModel(model); checkEffort(effort);
  if (model && effort) {
    const m = model.match(AGY_SUFFIX_RE);
    if (m && m[1] !== effort) throw new Error(`agy 모델 ${model}에는 이미 강도 ${m[1]}가 들어 있어 effort ${effort}와 충돌합니다. 기본 이름(${model.replace(AGY_SUFFIX_RE, '')})을 쓰거나 effort를 비우세요`);
    if (/[\s()]/.test(model)) throw new Error(`표시 이름 "${model}"에는 effort를 쓸 수 없습니다. \`agy models\`의 ID를 쓰거나 effort를 비우세요`);
  }
  return [...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])];
}

// 서브에이전트(Agent 도구)가 받는 모델 별칭. 빈 값·inherit은 메인 세션 모델. 실제 가용 목록은 세션의 Agent 도구 선택지가 기준이다.
export const SUBAGENT_MODELS = ['', 'inherit', 'sonnet', 'opus', 'haiku', 'fable'];

// ── 실행 시점 가용 모델 (models.mjs) ──
// 출력 형식이 바뀌거나 깨져도 예외를 내지 않고 빈 목록을 낸다. 목록이 비면 오케스트레이터는 설정 값(또는 전역 기본값)을 쓴다.
const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const byEffort = (a, b) => (EFFORT_ORDER.indexOf(a) + 1 || 99) - (EFFORT_ORDER.indexOf(b) + 1 || 99);
// max보다 위이거나 키트가 모르는 강도 (예: 자동 위임이 붙은 ultra). 오케스트레이터는 사용자가 요청할 때만 쓴다.
const beyondMax = (efforts) => efforts.filter((e) => !EFFORT_ORDER.includes(e));
// CLI가 내준 설명은 그대로 오케스트레이터에게 가므로 제어 문자를 지우고 길이를 자른다.
const cleanText = (v, max = 200) => (typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, max) : '');
const SAFE_ID_RE = /^[\w.:][\w.:-]*$/; // -로 시작하면 CLI 옵션으로 읽히므로 뺀다 (checkModel과 같은 기준)

// `codex debug models` JSON: { models: [{ slug, display_name, description, default_reasoning_level,
//   supported_reasoning_levels: [{ effort, description }], visibility }] }.
// 숨김(visibility: hide) 모델도 hidden: true로 남긴다. 고를 목록에서는 빼지만, 사용자가 설정에 적은 모델인지 대조할 때는 쓴다.
export function parseCodexModels(text) {
  let j;
  try { j = JSON.parse(text); } catch { return []; }
  return (Array.isArray(j?.models) ? j.models : [])
    .filter((m) => m && typeof m.slug === 'string' && SAFE_ID_RE.test(m.slug))
    .map((m) => {
      const levels = (Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels : [])
        .map((l) => (typeof l === 'string' ? { effort: l } : l)).filter((l) => typeof l?.effort === 'string' && /^[a-z]+$/.test(l.effort));
      const efforts = levels.map((l) => l.effort);
      const notes = Object.fromEntries(levels.filter((l) => cleanText(l.description)).map((l) => [l.effort, cleanText(l.description)]));
      return {
        id: m.slug,
        name: cleanText(m.display_name, 80) || m.slug,
        description: cleanText(m.description),
        defaultEffort: /^[a-z]+$/.test(m.default_reasoning_level ?? '') ? m.default_reasoning_level : '',
        efforts,
        beyondMax: beyondMax(efforts),
        ...(Object.keys(notes).length ? { effortNotes: notes } : {}),
        hidden: m.visibility === 'hide',
      };
    });
}

// `agy models` 출력: "<ID>\t<표시 이름>" 줄. 강도가 붙은 ID(gemini-3.8-flash-low)는 기본 이름으로 묶고 강도를 모은다.
// 기본 이름 + --effort로 부르면 된다 (agyModelArgs). 강도가 없는 ID는 efforts가 빈 배열이고 --effort 없이 부른다.
// 이름이 우연히 -max 등으로 끝나는 모델을 잘못 쪼개지 않도록, 표시 이름이 있으면 같은 "(강도)"로 끝날 때만 묶는다.
export function parseAgyModels(text) {
  const byBase = new Map();
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    const [id, ...rest] = (line.includes('\t') ? line.split('\t') : line.split(/\s+/)).map((s) => s.trim());
    // drift-check의 extractModels와 같은 기준에 영문자 하나 이상 ("12 models available" 같은 줄 제외)
    if (!id || !/^[a-z0-9][\w.-]*$/.test(id) || !/\d/.test(id) || !/[a-z]/.test(id)) continue;
    const display = cleanText(rest.join(' '), 80);
    let effort = id.match(AGY_SUFFIX_RE)?.[1];
    if (effort && display && !new RegExp(`\\(${effort}\\)$`, 'i').test(display)) effort = undefined;
    const base = effort ? id.replace(AGY_SUFFIX_RE, '') : id;
    const name = (effort ? display.replace(/\s*\([a-z]+\)$/i, '') : display).trim() || base;
    const cur = byBase.get(base) ?? { id: base, name, efforts: [] };
    if (effort && !cur.efforts.includes(effort)) cur.efforts.push(effort);
    byBase.set(base, cur);
  }
  return [...byBase.values()].map((m) => ({ ...m, efforts: m.efforts.sort(byEffort) }));
}

// ~/.codex/config.toml 최상위의 model·model_reasoning_effort·profile·model_provider (첫 [표] 앞까지만 본다).
// profile이나 model_provider가 있으면 실제 기본 모델이 다른 곳에서 정해지므로, 목록 대조 결과를 믿지 않는다 (models.mjs).
export function parseCodexDefaults(text) {
  const out = { model: '', effort: '', profile: '', provider: '' };
  const KEYS = { model: 'model', model_reasoning_effort: 'effort', profile: 'profile', model_provider: 'provider' };
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) break;
    const m = line.match(/^\s*(model|model_reasoning_effort|profile|model_provider)\s*=\s*["']([^"']*)["']/);
    if (m) out[KEYS[m[1]]] = m[2];
  }
  return out;
}

// 스크립트의 --effort 값 고르기. default는 "강도를 넘기지 않음"(모델 기본값, none은 실제 강도 값일 수 있어 쓰지 않는다), 비면 설정·등급에서 물려받은 값.
// --model로 모델을 바꿀 때는 물려받은 강도가 그 모델에 없을 수 있으므로 --effort도 같이 준다 (PIPELINE).
export function pickEffort(cli, inherited) {
  const v = String(cli ?? '').trim();
  if (v === 'default') return '';
  return v || inherited;
}

// ── 외부 CLI 업데이트 (cli-update.mjs) ──
// 버전 문자열에서 첫 x.y.z (예: "codex-cli 0.151.0" → "0.151.0"). 없으면 빈 값.
// 사전 공개 접미사(-alpha.3 등)는 버린다. 0.152.0-alpha.3은 0.152.0과 같은 버전으로 본다.
export function parseVersion(text) {
  return String(text ?? '').match(/\b(\d+\.\d+\.\d+)\b/)?.[1] ?? '';
}

// Node의 spawn(cmd)가 실제로 실행할 파일. Windows의 spawn은 PATH에서 .exe·.com만 찾고 .cmd(npm 전역 설치 실행 파일)는 실행하지 못한다.
// whereOut: `where cmd`(Windows) 또는 `which -a cmd` 출력. { path: 실행될 파일 또는 '', all: 찾은 경로 전부 }
export function resolveCommand(whereOut, platform = process.platform) {
  const all = String(whereOut ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const path = platform === 'win32' ? (all.find((p) => /\.(exe|com)$/i.test(p)) ?? '') : (all[0] ?? '');
  return { path, all };
}

// CLI 업데이트 설정은 이 컴퓨터 전역 상태를 바꾸므로 저장소가 아니라 사용자 설정에 둔다 (공용 키 파일과 같은 폴더).
// 저장소 config에 두면 커밋 하나로 다른 사람의 오케스트레이터가 승인 없이 명령을 실행하게 만들 수 있다.
// { "auto": false, "commands": { "codex": [], "agy": [] } }
export function cliUpdateSettingsPath() {
  return join(dirname(globalEnvPath()), 'cli-update.json');
}
export function loadCliUpdateSettings() {
  try {
    const j = JSON.parse(readFileSync(cliUpdateSettingsPath(), 'utf8'));
    return { auto: j?.auto === true, commands: j?.commands && typeof j.commands === 'object' && !Array.isArray(j.commands) ? j.commands : {} };
  } catch { return { auto: false, commands: {} }; }
}

// 실행 파일이 npm 전역 설치본인가. npm의 bin 링크는 `npm root -g` 안(…/node_modules/@openai/codex/…)으로 이어지므로
// 실제 경로(realpath)가 그 안에 있을 때만 npm으로 본다. 접두 폴더(/usr/local 등)만 같은 Homebrew·apt·수동 설치본은 npm이 아니다.
// 대소문자는 Windows·macOS에서만 무시한다.
export function isNpmInstall(realPath, npmRoot, platform = process.platform) {
  if (!realPath || !npmRoot) return false;
  const norm = (p) => { const s = p.replace(/\\/g, '/').replace(/\/+$/, ''); return platform === 'win32' || platform === 'darwin' ? s.toLowerCase() : s; };
  return norm(realPath).startsWith(`${norm(npmRoot)}/`);
}

// 앱에 들어 있는 CLI (Codex 데스크톱 앱이 함께 설치한 codex). 앱이 스스로 업데이트하므로 키트가 건드리지 않는다.
export function isAppBundled(path) {
  return /[\\/]Programs[\\/]OpenAI[\\/]Codex[\\/]/i.test(path) || /\.app\/Contents\//.test(path);
}

// 업데이트 계획. info: { installed, latest, path, method('npm'|'self'|'app'|''), override(사용자 설정 명령 배열) }
// needsUpdate: true(설치본이 최신보다 낮음) / false / null(최신 버전을 알 수 없음)
// command: 실행할 argv. 사용자 설정 명령이 있으면 그것, 없으면 설치 방식별 기본값. 방법이 없으면 null과 reason.
// 'self'는 그 실행 파일의 도움말에 update 하위 명령이 있을 때만 정한다 (cli-update.mjs).
const NPM_PKG = { codex: '@openai/codex' };
const SAFE_ARG_RE = /^[\w@./:=+~-]+$/;
export function updatePlan(tool, { installed = '', latest = '', path = '', method = '', override = [] } = {}) {
  const needsUpdate = installed && latest ? compareVersions(installed, latest) < 0 : null;
  let command = null, reason = '';
  if (Array.isArray(override) && override.length) {
    if (override.every((a) => typeof a === 'string' && SAFE_ARG_RE.test(a))) command = override;
    else reason = `commands.${tool}의 인자에 허용하지 않는 문자가 있음 (영문·숫자·@./:=+~- 만, 공백·역슬래시 불가)`;
  } else if (method === 'app') reason = 'Codex 앱에 들어 있는 CLI라 앱에서 업데이트해야 함 (키트가 업데이트하지 않음)';
  else if (method === 'npm' && NPM_PKG[tool] && /^\d+\.\d+\.\d+$/.test(latest)) command = ['npm', 'install', '-g', `${NPM_PKG[tool]}@${latest}`];
  else if (method === 'self' && tool === 'codex' && path) command = [path, 'update'];
  else reason = tool === 'agy' ? 'agy에는 업데이트 명령이 없음 (수동 업데이트, 또는 사용자 설정 cli-update.json의 commands.agy에 명령 지정)' : '업데이트 방법을 정하지 못함';
  return { tool, installed, latest, path, method, needsUpdate, command, ...(reason ? { reason } : {}) };
}

// ── 요청 난이도 등급별 모델·추론 강도 (config.json의 autoSelect) ──
// autoSelect.tiers.<등급>.<단계>.<에이전트> = { model, effort }. 빈 값은 stages 값을 그대로 쓴다.
// 등급은 route 판정의 난이도 점수로 정하고(decide.mjs), 각 스크립트는 --tier <등급>으로 받는다.
export function autoSelectOn(config) {
  const a = config?.autoSelect;
  return !!a && a.enabled !== false && !!a.tiers && typeof a.tiers === 'object' && !Array.isArray(a.tiers);
}

export function tierNames(config) {
  return autoSelectOn(config) ? Object.keys(config.autoSelect.tiers) : [];
}

// 등급 값을 stages 위에 덮은 설정을 돌려준다 (원본은 바꾸지 않는다).
// 자동 선택이 꺼져 있거나 등급을 주지 않으면 원래 설정 그대로. 없는 등급 이름은 예외.
// fixed: { '<단계>.<에이전트>': 모델 } — 명령줄에서 직접 준 모델. 등급·stages의 모델 대신 이 모델을 기준으로 강도를 정한다.
export function withTier(config, tier, fixed = {}) {
  if (!tier || !autoSelectOn(config)) return config;
  const tiers = config.autoSelect.tiers;
  if (!Object.hasOwn(tiers, tier)) throw new Error(`알 수 없는 등급: ${tier} (가능: ${Object.keys(tiers).join(', ')})`);
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const stages = structuredClone(isObj(config.stages) ? config.stages : {});
  for (const [stage, agents] of Object.entries(isObj(tiers[tier]) ? tiers[tier] : {})) {
    for (const [agent, over] of Object.entries(isObj(agents) ? agents : {})) {
      let o;
      try { o = stageSettings({ stages: { [stage]: { [agent]: over } } }, stage, agent); }
      catch (e) { throw new Error(`autoSelect.tiers.${tier}: ${e.message}`); }
      const base = stageSettings(config, stage, agent);
      if (fixed[`${stage}.${agent}`]) o.model = fixed[`${stage}.${agent}`];
      // agy 모델에 강도가 이미 들어 있으면(…-low, 표시 이름) 강도를 따로 얹을 수 없다. 그 모델의 강도를 그대로 둔다.
      // 등급이 그런 모델을 지정했으면 stages의 강도도 함께 비운다.
      const pinned = agent === 'agy' && agyPinned(o.model || base.model);
      if (!isObj(stages[stage])) stages[stage] = {};
      const cur = isObj(stages[stage][agent]) ? stages[stage][agent] : (stages[stage][agent] = {});
      if (o.model) cur.model = o.model;
      if (pinned && o.model) cur.effort = '';
      else if (o.effort && !pinned) cur.effort = o.effort;
    }
  }
  return { ...config, stages };
}

// 한 등급에서 실제로 쓰일 값.
export const TIER_TARGETS = [['review', 'codex'], ['implement', 'codex'], ['review', 'agy'], ['research', 'agy'], ['subagents', 'reviewer'], ['subagents', 'researcher']];
export function tierSelection(config, tier) {
  const cfg = withTier(config, tier);
  const out = {};
  for (const [stage, agent] of TIER_TARGETS) (out[stage] ??= {})[agent] = stageSettings(cfg, stage, agent);
  return out;
}

// 판정 정의의 tier 규칙 { from, levels: [{ below, tier }, …, { tier }] }과 요약된 답으로 등급을 고른다.
// 점수가 below보다 작은 첫 단계, 없으면 below가 없는 마지막 단계.
// 답이 없거나 점수가 숫자가 아니거나 0~max 범위를 벗어나면 null (오케스트레이터가 직접 고른다).
export function pickTier(rule, answers, max = Infinity) {
  const q = answers?.[rule?.from];
  const v = q?.value;
  if (!q || q.type !== 'score' || typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max || !Array.isArray(rule.levels)) return null;
  const level = rule.levels.find((l) => typeof l.below !== 'number' || v < l.below);
  return level?.tier ? { tier: level.tier, uncertain: !!q.uncertain } : null;
}

export function hasCommand(cmd) {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' });
  return r.status === 0;
}

// 외부 CLI 실행. pty=true면 macOS/Linux의 `script`로 가짜 터미널을 붙인다 (agy 출력 누락 회피).
export function run(cmd, args, { cwd, timeoutMs, pty = false, input, env } = {}) {
  return new Promise((resolvePromise) => {
    let file = cmd, argv = args;
    if (pty && process.platform !== 'win32' && hasCommand('script')) {
      if (process.platform === 'darwin') { file = 'script'; argv = ['-q', '/dev/null', cmd, ...args]; }
      else { file = 'script'; argv = ['-qec', [cmd, ...args].map(shQuote).join(' '), '/dev/null']; }
    }
    const child = spawn(file, argv, { cwd, env, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    if (input !== undefined) { child.stdin.write(input); child.stdin.end(); }
    const timer = timeoutMs ? setTimeout(() => { timedOut = true; child.kill('SIGTERM'); setTimeout(() => child.kill('SIGKILL'), 5000); }, timeoutMs) : null;
    child.on('error', (e) => { if (timer) clearTimeout(timer); resolvePromise({ code: 127, stdout, stderr: stderr + String(e), timedOut }); });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (pty) stdout = stripTty(stdout);
      resolvePromise({ code: code ?? 1, stdout, stderr, timedOut });
    });
  });
}

function shQuote(s) { return `'${String(s).replace(/'/g, `'\\''`)}'`; }

// 가짜 터미널이 넣는 CR과 ANSI 제어 문자 제거
function stripTty(s) {
  return s.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r/g, '').replace(/^\^D\x08\x08/, '');
}

const QUOTA_RE = /usage limit|rate[ -]?limit|quota|429|too many requests|resource[_ ]exhausted|try again (at|in|later)/i;

// agy를 실행할 작업 폴더를 준비한다: <root>/.agentic/tmp/agy/.agents/hooks.json이 키 파일 가드(agy-guard.mjs)를 부른다.
// agy는 현재 폴더에서 프로젝트 루트까지 .agents/를 찾으므로, 이 폴더에서 연 agy에만 가드가 걸린다.
// 훅 명령 문자열. agy는 Windows에서 훅을 cmd.exe로 실행하므로 작은따옴표가 아니라 큰따옴표로 감싼다
// (작은따옴표면 "The filename, directory name, or volume label syntax is incorrect"로 훅이 실패하고, 가드는 실패를 거부로 처리해 모든 도구가 막힌다. agy 1.5.21 실측).
// Windows 경로에는 큰따옴표가 들어갈 수 없다.
export function hookCommand(exec, script, platform = process.platform) {
  if (platform === 'win32') return `"${exec}" "${script}"`;
  return `${shQuote(exec)} ${shQuote(script)}`;
}

export function agyWorkspace(root) {
  const dir = join(root, '.agentic', 'tmp', 'agy');
  mkdirSync(join(dir, '.agents'), { recursive: true });
  const guard = join(dirname(fileURLToPath(import.meta.url)), 'agy-guard.mjs');
  const hooks = { 'agentic-kit-guard': { PreToolUse: [{ matcher: '*', hooks: [{ command: hookCommand(process.execPath, guard), timeout: 10 }] }] } };
  const file = join(dir, '.agents', 'hooks.json'), text = JSON.stringify(hooks, null, 2) + '\n';
  // 여러 agy를 동시에 띄울 때 다른 실행이 읽는 중인 파일을 비우지 않도록, 내용이 같으면 다시 쓰지 않는다.
  let cur = null;
  try { cur = readFileSync(file, 'utf8'); } catch { /* 없음 */ }
  if (cur !== text) writeFileSync(file, text);
  return dir;
}

// 0이 아닌 종료 코드의 이유. 출력에는 CLI가 되풀이한 프롬프트가 섞일 수 있으므로,
// CLI가 찍은 error 줄이 있으면 그 줄만 보고 분류한다. 없을 때만 끝 20줄 전체를 본다.
// 용량 부족 > 한도 초과 > error 줄 > 종료 코드 순.
const CAPACITY_RE = /at capacity|overloaded|temporarily unavailable|server is busy/i;
export function exitFailure(res) {
  const tail = `${res.stdout}\n${res.stderr}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-20);
  const errors = tail.filter((l) => /^error\b/i.test(l));
  const text = (errors.length ? errors : tail).join('\n');
  if (CAPACITY_RE.test(text)) return '모델 용량 부족';
  if (QUOTA_RE.test(text)) return '사용 한도 초과';
  const line = errors[0];
  return line ? `종료 코드 ${res.code}: ${line.slice(0, 200)}` : `종료 코드 ${res.code}`;
}

// agy가 종료 코드 0으로 답 대신 내놓는 안내문을 찾는다. 안내문이면 이유, 아니면 null.
// - headless 권한 거부: CLI가 줄 맨 앞에 "jetski: no output produced"를 찍는다. 길이와 상관없이 실패로 본다.
// - 한도 초과: 형식이 정해져 있지 않아, 요청한 형식(## 제목)이 없는 짧은 출력에서 한도 문구가 있을 때만 본다.
//   정상 답변에 흔한 "429"·"rate limit"만으로는 판정하지 않는다.
const AGY_HEADLESS_RE = /^\s*jetski:\s*no output produced/im;
const AGY_QUOTA_RE = /usage limit|exhausted your quota|quota (exceeded|exhausted)|resource[_ ]exhausted|too many requests|try again (at|in|later)/i;
// git 작업 트리 지문: HEAD, 상태, 추적 파일 diff, 새 파일(무시 대상 제외) 내용 해시. 저장소 최상위 기준으로 뜬다.
// agy를 실행하기 전후에 비교해, 외부 에이전트가 저장소를 바꿨는지 알아낸다.
// git 저장소가 아니면 null. git 명령이 실패하거나 출력이 너무 크면 예외 (빈 출력을 해시해 감지가 무력화되지 않게).
export function gitSnapshot(dir) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, encoding: 'utf8' });
  if (top.error || top.status !== 0) return null;
  const root = top.stdout.trim();
  const git = (a) => {
    const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (r.error || r.status !== 0) throw new Error(`작업 트리 지문을 뜨지 못함: git ${a[0]} ${r.error ? r.error.code ?? r.error.message : `종료 코드 ${r.status}`}`);
    return r.stdout;
  };
  const h = createHash('sha256');
  // 커밋이 없는 새 저장소는 HEAD가 없다.
  const head = spawnSync('git', ['rev-parse', '--verify', '-q', 'HEAD'], { cwd: root, encoding: 'utf8' });
  h.update(head.status === 0 ? head.stdout : 'no-head');
  h.update(git(['status', '--porcelain=v1', '-z', '--untracked-files=all']));
  // HEAD→인덱스, 인덱스→작업 트리를 따로 본다 (스테이징만 바뀐 경우도 잡는다. HEAD가 없어도 동작).
  h.update(git(['diff', '--cached', '--binary']));
  h.update(git(['diff', '--binary']));
  for (const f of git(['ls-files', '-z', '--others', '--exclude-standard']).split('\0').filter(Boolean)) {
    h.update(f);
    // 무시되지 않은 하위 저장소는 끝이 /인 폴더로 나온다. 링크·폴더는 hash-object가 실패하므로 경로·링크 대상만 본다.
    let st = null;
    try { st = lstatSync(join(root, f)); } catch { /* 사라짐 */ }
    if (st?.isFile()) h.update(git(['hash-object', '--', f]));
    else if (st?.isSymbolicLink()) { try { h.update(`link:${readlinkSync(join(root, f))}`); } catch { h.update('link:?'); } }
    else h.update(st ? `dir:${f}` : `gone:${f}`);
  }
  return h.digest('hex');
}

// 키 파일(.env, .env.*) 경로인가. 예시 파일(.env.example·.env.sample·.env.template)은 아니다. 경로의 마지막 조각만 본다.
const KEY_FILE_EXAMPLES = new Set(['.env.example', '.env.sample', '.env.template']);
export function isKeyFilePath(p) {
  const base = String(p ?? '').replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop();
  return /^\.env(\.[\w.-]+)?$/.test(base) && !KEY_FILE_EXAMPLES.has(base);
}

// 리뷰어 출력에서 지적 목록만 골라낸다 (AGENTS.md "리뷰 결과 형식"). 앞뒤 안내 문장은 버린다.
// ok: 지적이 하나 이상이거나 NO_ISSUES가 단독 줄로 있을 때. 둘 다 없으면 형식이 아닌 출력.
export function parseReview(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const items = lines.filter((l) => /^\s*-\s*\[(must_fix|should_fix|nit)\]/.test(l)).map((l) => l.trim());
  const counts = { must_fix: 0, should_fix: 0, nit: 0 };
  for (const l of items) counts[l.match(/\[(must_fix|should_fix|nit)\]/)[1]]++;
  if (items.length) return { ok: true, text: items.join('\n'), counts };
  if (lines.some((l) => l.trim() === 'NO_ISSUES')) return { ok: true, text: 'NO_ISSUES', counts };
  return { ok: false, text: '', counts };
}

// agy 리뷰 출력 판정. headless 권한 거부 안내가 가장 먼저(형식에 맞는 줄이 섞여도 실패),
// 그다음 리뷰 형식이 맞으면 채택한다. 한도 문구 판정은 형식이 아닐 때만 쓴다
// (리뷰 형식에는 ## 제목이 없어, 지적 본문의 "too many requests" 같은 말을 한도 초과로 오인하지 않게).
export function classifyAgyReview(text) {
  if (AGY_HEADLESS_RE.test(String(text ?? ''))) return { ok: false, reason: 'Antigravity headless 모드 권한 거부' };
  const review = parseReview(text);
  if (review.ok) return review;
  const notice = agyFailure(text);
  return { ok: false, reason: notice ? `Antigravity ${notice}` : '리뷰 형식이 아닌 출력 (지적 목록도 NO_ISSUES도 없음)' };
}

export function agyFailure(text) {
  if (!text) return null;
  if (AGY_HEADLESS_RE.test(text)) return 'headless 모드 권한 거부';
  if (text.length < 400 && !/^#{2,3} /m.test(text) && AGY_QUOTA_RE.test(text)) return '사용 한도 초과';
  return null;
}

// Orca 워커 설정 (config.json의 orca). 없거나 빈 값은 기본값, 잘못된 값은 기본값을 쓰고 errors에 남긴다.
// enabled가 참일 때만 오케스트레이터가 독립 단계를 Orca 워커에 나눠 맡긴다 (.agentic/references/orca-workers.md).
export const ORCA_DEFAULTS = { enabled: false, agent: 'claude', maxWorkers: 4, timeoutMs: 20000 };
export function orcaSettings(config) {
  const raw = config?.orca, errors = [];
  const out = { ...ORCA_DEFAULTS, errors };
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== 'object' || Array.isArray(raw)) { errors.push('orca는 객체여야 함'); return out; }
  if (raw.enabled !== undefined && raw.enabled !== null) {
    if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled; else errors.push('orca.enabled는 true/false');
  }
  if (raw.agent !== undefined && raw.agent !== '') {
    // Orca 에이전트 ID는 명령 인수로 넘어가므로 소문자·숫자·하이픈만 받는다.
    if (typeof raw.agent === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(raw.agent)) out.agent = raw.agent;
    else errors.push(`orca.agent "${raw.agent}"는 Orca 에이전트 ID(소문자·숫자·하이픈)여야 함`);
  }
  const int = (key, min, max) => {
    const v = raw[key];
    if (v === undefined || v === null || v === '') return;
    if (Number.isInteger(v) && v >= min && v <= max) out[key] = v; else errors.push(`orca.${key}는 ${min}~${max} 정수`);
  };
  int('maxWorkers', 1, 8);
  int('timeoutMs', 1000, 600000);
  return out;
}

// orca CLI 조사 결과로 지금 워커를 쓸 수 있는지 판정한다 (외부 호출 없음, orca.mjs가 조사해서 넘긴다).
// probes: { installed, version, status: `orca status --json` 결과, current: `orca worktree current --json` 결과,
//           agents: `orca agent installed --json` 결과, root: 이 체크아웃의 git 최상위 경로,
//           errors: { status|current|agents: 시간 초과·출력 해석 실패 설명 } } — 실행하지 못한 항목은 null.
// env: ORCA_TERMINAL_HANDLE이 있어야 오케스트레이터가 Orca 터미널 안에 있다 (밖이면 Run을 만들 수 없다).
// Orca는 등록된 저장소 안의 다른 체크아웃(예: .claude/worktrees/…)도 상위 작업 공간으로 찾아 주므로,
// 작업 공간 경로가 이 체크아웃과 같을 때만 통과로 본다 (아니면 워커가 엉뚱한 체크아웃에서 갈라진다).
export function samePath(a, b, platform = process.platform) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const norm = (p) => { const s = p.replace(/\\/g, '/').replace(/\/+$/, ''); return platform === 'win32' ? s.toLowerCase() : s; };
  return norm(a) === norm(b);
}
export function assessOrca(settings, probes = {}, env = {}, platform = process.platform) {
  const wsPath = probes.current?.result?.worktree?.path;
  const checks = {
    installed: !!probes.installed,
    runtime: probes.status?.result?.runtime?.reachable === true,
    terminal: typeof env.ORCA_TERMINAL_HANDLE === 'string' && env.ORCA_TERMINAL_HANDLE.trim() !== '',
    workspace: probes.current?.ok === true && samePath(wsPath, probes.root, platform),
    agent: Array.isArray(probes.agents?.result?.agents) && probes.agents.result.agents.some((a) => a?.id === settings.agent),
  };
  const errs = probes.errors ?? {};
  const steps = [
    ['installed', 'orca CLI가 설치되어 있지 않음', 'Orca 앱 설치 (orca CLI가 PATH에 있어야 함)'],
    ['runtime', errs.status ?? 'Orca 런타임에 연결되지 않음', errs.status ? 'Orca 앱 상태 확인 후 다시 실행 (config.json orca.timeoutMs)' : 'orca open 으로 Orca 앱 실행'],
    ['terminal', '오케스트레이터가 Orca 터미널 밖에서 실행 중 (ORCA_TERMINAL_HANDLE 없음)', 'Orca에서 이 저장소를 열고 그 안의 Claude Code에서 작업 (orca repo add --path <저장소>)'],
    ['workspace', errs.current ?? (wsPath ? `현재 체크아웃이 Orca 작업 공간이 아님 (Orca는 ${wsPath}로 봄)` : '현재 폴더가 Orca 작업 공간이 아님'),
      'orca repo add --path <저장소> 로 등록하고, Orca가 만든 작업 공간(worktree) 안에서 실행'],
    ['agent', errs.agents ?? `Orca에 에이전트 "${settings.agent}"가 없음`, 'orca agent installed 로 ID 확인 후 config.json orca.agent 수정'],
  ];
  const failed = steps.filter(([k]) => !checks[k]);
  let reason = '';
  if (!settings.enabled) reason = 'orca.enabled가 거짓 (config.json)';
  else if (settings.errors?.length) reason = `설정 오류: ${settings.errors.join(', ')}`;
  else if (failed.length) reason = failed[0][1];
  return {
    enabled: settings.enabled,
    ready: settings.enabled && !settings.errors?.length && !failed.length,
    reason,
    version: probes.version ?? '',
    agent: settings.agent,
    maxWorkers: settings.maxWorkers,
    checks,
    next: failed.map(([, , hint]) => hint),
  };
}

// UI 검사 설정 (config.json의 ui.impeccable). impeccable(npm, Apache-2.0)의 규칙 검사기 `detect`를 쓴다.
// 제3자 코드를 내려받아 실행하므로 기본은 꺼짐이고, 버전은 정확히 고정한다 (범위·latest 금지).
export const UI_CHECK_DEFAULTS = { enabled: false, version: '4.9.0', timeoutMs: 180000, paths: [] };
export function uiCheckSettings(config) {
  const raw = config?.ui?.impeccable, errors = [];
  const out = { ...UI_CHECK_DEFAULTS, paths: [], errors };
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== 'object' || Array.isArray(raw)) { errors.push('ui.impeccable은 객체여야 함'); return out; }
  if (raw.enabled !== undefined && raw.enabled !== null) {
    if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled; else errors.push('ui.impeccable.enabled는 true/false');
  }
  if (raw.version !== undefined && raw.version !== '') {
    if (typeof raw.version === 'string' && /^\d+\.\d+\.\d+$/.test(raw.version)) out.version = raw.version;
    else errors.push(`ui.impeccable.version "${raw.version}"는 정확한 버전(예: 4.9.0)이어야 함`);
  }
  if (raw.timeoutMs !== undefined && raw.timeoutMs !== null && raw.timeoutMs !== '') {
    if (Number.isInteger(raw.timeoutMs) && raw.timeoutMs >= 10000 && raw.timeoutMs <= 1800000) out.timeoutMs = raw.timeoutMs;
    else errors.push('ui.impeccable.timeoutMs는 10000~1800000 정수');
  }
  if (raw.paths !== undefined && raw.paths !== null) {
    if (Array.isArray(raw.paths) && raw.paths.every(safeRelPath)) out.paths = [...raw.paths];
    else errors.push('ui.impeccable.paths는 저장소 안의 상대 경로 목록 (절대 경로·..·-로 시작 금지)');
  }
  return out;
}

// 검사 대상 경로: 저장소 안의 상대 경로만. 옵션처럼 보이는 값(-…)은 명령 인수로 넘어가므로 막는다.
export function safeRelPath(p) {
  if (typeof p !== 'string' || !p || p.length > 300 || /[\0\r\n]/.test(p)) return false;
  const s = p.replace(/\\/g, '/');
  return !s.startsWith('-') && !s.startsWith('/') && !/^[A-Za-z]:/.test(s) && !s.split('/').includes('..');
}

// 바뀐 파일 중 화면 파일만 고른다 (마크업·스타일·컴포넌트). 의존성·빌드 결과 폴더는 뺀다.
const UI_EXTENSIONS = ['.html', '.htm', '.css', '.scss', '.sass', '.less', '.jsx', '.tsx', '.vue', '.svelte', '.astro'];
const UI_SKIP_DIRS = ['node_modules', 'dist', 'build', '.next', 'out', 'coverage', 'vendor', '.agentic', '.claude'];
export function pickUiFiles(paths) {
  const seen = new Set(), out = [];
  for (const raw of paths ?? []) {
    const p = String(raw).trim().replace(/\\/g, '/');
    if (!p || seen.has(p) || !safeRelPath(p)) continue;
    const lower = p.toLowerCase();
    if (!UI_EXTENSIONS.some((e) => lower.endsWith(e))) continue;
    if (p.split('/').some((seg) => UI_SKIP_DIRS.includes(seg))) continue;
    seen.add(p); out.push(p);
  }
  return out;
}

// `impeccable detect --json` 결과 해석. 종료 코드: 0 지적 없음 / 2 지적 있음 / 그 밖(1 등)은 검사 실패.
// 지적은 category(slop: AI 티, quality: 품질)와 위치만 남긴다. 파일 경로는 root 기준 상대 경로로 바꾼다.
export function parseImpeccable(code, stdout, root = '') {
  if (code !== 0 && code !== 2) return { ok: false, reason: `impeccable 종료 코드 ${code}` };
  let list;
  try { list = JSON.parse(String(stdout).trim() || '[]'); } catch { return { ok: false, reason: 'impeccable 출력이 JSON이 아님' }; }
  if (!Array.isArray(list)) return { ok: false, reason: 'impeccable 출력 형식이 바뀜 (배열 아님)' };
  const base = String(root).replace(/\\/g, '/').replace(/\/+$/, '');
  const rel = (f) => {
    const s = String(f ?? '').replace(/\\/g, '/');
    return base && s.toLowerCase().startsWith(`${base.toLowerCase()}/`) ? s.slice(base.length + 1) : s;
  };
  const findings = list.filter((x) => x && typeof x === 'object').map((x) => ({
    category: typeof x.category === 'string' ? x.category : 'other',
    severity: typeof x.severity === 'string' ? x.severity : '',
    rule: typeof x.antipattern === 'string' ? x.antipattern : '',
    name: typeof x.name === 'string' ? x.name : '',
    file: rel(x.file),
    line: Number.isInteger(x.line) ? x.line : 0,
    snippet: typeof x.snippet === 'string' ? x.snippet.slice(0, 200) : '',
  }));
  if (code === 2 && !findings.length) return { ok: false, reason: 'impeccable이 지적 있음(2)으로 끝났지만 목록이 비어 있음' };
  const counts = {};
  for (const f of findings) counts[f.category] = (counts[f.category] ?? 0) + 1;
  return { ok: true, findings, counts };
}
