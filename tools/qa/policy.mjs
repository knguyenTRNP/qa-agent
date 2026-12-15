import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const digest = value => createHash('sha256').update(value).digest('hex');
const runtime = new Set(('PATH HOME USERPROFILE SYSTEMROOT WINDIR COMSPEC PATHEXT TEMP TMP TMPDIR ' +
  'LOCALAPPDATA APPDATA PROGRAMFILES PROGRAMFILES(X86) PROGRAMDATA HOMEDRIVE HOMEPATH ' +
  'LANG LC_ALL LC_CTYPE TZ JAVA_HOME DOTNET_ROOT VIRTUAL_ENV GOPATH GOROOT ' +
  'PLAYWRIGHT_BROWSERS_PATH QA_BROWSER_EXECUTABLE QA_PYTHON').split(' '));

export function passNames(option) {
  if (option === undefined) return [];
  const names = option.split(',');
  if (names.some(name => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || /^QA_MODEL_|^NODE_TEST_CONTEXT$/i.test(name)))
    throw new Error('Invalid or reserved environment variable in --pass-env');
  return [...new Set(names)];
}

export function childEnvironment(env, names = []) {
  const allowed = new Set(names.map(name => process.platform === 'win32' ? name.toUpperCase() : name));
  return Object.fromEntries(Object.entries(env).filter(([name]) =>
    runtime.has(name.toUpperCase()) || allowed.has(process.platform === 'win32' ? name.toUpperCase() : name)));
}

// Only the operator can supply a policy. Pin the exact bytes parsed by readConfig.
export async function checkPolicy(options, project, loaded) {
  const passEnv = passNames(options.passEnv);
  if (options.policy === undefined) return { passEnv };
  const file = path.resolve(options.policy);
  if ((await fs.stat(file)).size > 65536) throw new Error('Policy too large');
  const bytes = await fs.readFile(file);
  let policy;
  try { policy = JSON.parse(bytes); } catch { throw new Error('Invalid policy JSON'); }
  const fields = ['version', 'configSha256', 'minTests', 'requireClean', 'allowEnv'];
  if (!policy || policy.version !== 1 || Object.keys(policy).some(k => !fields.includes(k)) ||
      !/^[a-f0-9]{64}$/.test(policy.configSha256) ||
      !Number.isSafeInteger(policy.minTests) || policy.minTests < 0 ||
      typeof policy.requireClean !== 'boolean' ||
      !Array.isArray(policy.allowEnv) || policy.allowEnv.some(v => typeof v !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(v)))
    throw new Error('Invalid QA policy fields');
  if (passEnv.some(k => !policy.allowEnv.includes(k))) throw new Error('Environment variable denied by policy');
  if (!loaded.path || loaded.sha256 !== policy.configSha256 || !loaded.config.checks)
    throw new Error('Policy requires an approved config digest and explicitly declared checks');
  if (options.url !== undefined || options.readySelector !== undefined || options.expectedUrl !== undefined)
    throw new Error('Browser overrides denied by policy');
  if (policy.requireClean && (!project.commit || project.dirty !== false))
    throw new Error('Policy requires a clean Git checkout at a known commit');
  return { passEnv, policy: { sha256: digest(bytes), minTests: policy.minTests, requireClean: policy.requireClean } };
}

export function enforceMinimum(checks, policy) {
  if (!policy) return;
  const observed = checks.reduce((n, c) => n + (c.counts?.observed ?? 0), 0);
  if (observed < policy.minTests) checks.push({ id: 'policy-minimum', status: 'incomplete',
    reason: `Policy requires ${policy.minTests} observed tests, received ${observed}.`, counts: null, durationMs: 0 });
}
