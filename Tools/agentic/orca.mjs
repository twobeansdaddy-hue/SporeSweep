#!/usr/bin/env node
// Orca 워커를 지금 쓸 수 있는지 확인한다 (바꾸는 것 없음: 앱을 켜거나 저장소를 등록하지 않는다).
// 오케스트레이터는 1단계에서 독립 단계를 Orca 워커에 나눌지 정할 때 이 결과를 본다 (.agentic/references/orca-workers.md).
// 사용: node tools/agentic/orca.mjs status
// 출력: JSON { enabled, ready, reason, version, agent, maxWorkers, checks, next }
// 종료 코드: 0 (쓸 수 없어도 0, ready: false와 이유) / 2 사용법 오류
import { dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findRoot, loadEnv, loadConfig, childEnv, hasCommand, run, orcaSettings, assessOrca } from './lib.mjs';

const ROOT = findRoot(dirname(fileURLToPath(import.meta.url)));
loadEnv(ROOT);
const args = process.argv.slice(2);
if (args.length !== 1 || args[0] !== 'status') { console.error('사용: orca.mjs status'); process.exit(2); }

const settings = orcaSettings(loadConfig(ROOT));
const top = spawnSync('git', ['-C', ROOT, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
const probes = { installed: hasCommand('orca'), version: '', status: null, current: null, agents: null, errors: {}, root: top.status === 0 ? top.stdout.trim() : ROOT };

// orca는 실패해도 JSON을 stdout에 찍고 0이 아닌 코드로 끝날 수 있다. 종료 코드보다 JSON을 본다.
// 실패하면 null을 돌려주고, 왜 실패했는지 probes.errors[이름]에 남긴다 (판정 이유에 쓴다).
async function orcaJson(name, argv) {
  const r = await run('orca', [...argv, '--json'], { cwd: ROOT, env: childEnv(), timeoutMs: settings.timeoutMs });
  if (r.timedOut) { probes.errors[name] = `orca ${argv.join(' ')} 시간 초과 (${settings.timeoutMs}ms)`; return null; }
  const text = r.stdout.trim();
  try { return JSON.parse(text); } catch { /* 여러 줄 중 마지막 JSON만 시도 */ }
  try { return JSON.parse(text.slice(text.lastIndexOf('\n{') + 1)); } catch { /* 아래 */ }
  probes.errors[name] = `orca ${argv.join(' ')} 출력을 읽지 못함 (종료 코드 ${r.code})`;
  return null;
}

if (probes.installed) {
  const ver = await run('orca', ['--version'], { cwd: ROOT, env: childEnv(), timeoutMs: settings.timeoutMs });
  probes.version = ver.code === 0 ? ver.stdout.trim().split(/\r?\n/).pop().slice(0, 40) : '';
  probes.status = await orcaJson('status', ['status']);
  // 런타임이 없으면 나머지는 모두 runtime_unavailable이므로 묻지 않는다.
  if (probes.status?.result?.runtime?.reachable === true) {
    [probes.current, probes.agents] = await Promise.all([orcaJson('current', ['worktree', 'current']), orcaJson('agents', ['agent', 'installed'])]);
  }
}

console.log(JSON.stringify(assessOrca(settings, probes, process.env), null, 2));
