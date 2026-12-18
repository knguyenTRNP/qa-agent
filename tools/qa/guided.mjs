import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { runBounded } from '../../tests/workflows/support/process.mjs';
import { makePlan, initialize, runPlan, repositoryRoot } from './run.mjs';
import { childEnvironment, digest } from './policy.mjs';
import { planSecrets, sanitized, secretValues, redactText } from './privacy.mjs';
import { verifyManifest } from './evidence.mjs';
import { buildPrompt } from './prompt.mjs';

const exists = file => fs.lstat(file).then(() => true, error => {
  if (error.code === 'ENOENT') return false;
  throw error;
});
const settings = root => path.join(process.env.QA_AGENT_HOME || path.join(os.homedir(), '.qa-agent'),
  'projects', digest(root) + '.json');

export async function preferences(project) {
  if (typeof project !== 'string' || !project.trim()) throw new Error('Choose your application folder first.');
  const root = await fs.realpath(project);
  const file = settings(root);
  if (!await exists(file)) return { project: root };
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size > 65536) throw new Error('Invalid local preferences file.');
  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  if (data.version !== 1 || data.project !== root || Boolean(data.policy) !== Boolean(data.policyHash))
    throw new Error('Local preferences do not match the project. Review the saved settings.');
  return data;
}

export async function forget(project) {
  const root = await fs.realpath(project);
  await fs.rm(settings(root), { force: true });
  return { project: root };
}

function field(value, label, length = 1000) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > length || value.includes('\0'))
    throw new Error('Invalid or too long ' + label);
  return value.trim();
}

function npm(args) {
  return process.platform === 'win32'
    ? [process.execPath, path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), ...args]
    : ['npm', ...args];
}

async function available(tool) {
  if (path.isAbsolute(tool)) return exists(tool);
  const ext = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    if (!path.isAbsolute(dir)) continue;
    for (const suffix of ext) if (await exists(path.join(dir, tool + suffix))) return true;
  }
  return false;
}

async function diagnose(plan) {
  const { project } = plan;
  const notices = [], repairs = [], scripts = {};
  const tools = [...new Set(plan.checks.map(c => c.command[0]))];
  for (const tool of tools) {
    if (!tool.includes('/') && !tool.includes('\\') && !await available(tool))
      notices.push(tool + ' is missing from the system path. Ask your assistant to set up this project’s test environment.');
  }
  if (project.inputs.some(i => i.path === 'package.json')) {
    const pkg = JSON.parse(await fs.readFile(path.join(project.root, 'package.json'), 'utf8'));
    for (const [key, value] of Object.entries(pkg.scripts ?? {})) {
      if (typeof value === 'string') scripts[key] = value;
    }
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    if (deps.length && !await exists(path.join(project.root, 'node_modules'))) {
      if (project.packageManager === 'npm' && project.lockfiles.some(f => ['package-lock.json', 'npm-shrinkwrap.json'].includes(f)))
        repairs.push({ id: 'packages', label: 'Install locked project packages', cwd: project.root,
          command: npm(['ci', '--ignore-scripts', '--no-audit', '--no-fund']) });
      else notices.push('Project packages may be missing. Ask your assistant to check the ' + project.packageManager + ' setup.');
    }
  }
  if (!plan.url && !plan.checks.length)
    notices.push('No tests found. Add a running local page or use the AI brief to design the first test. Nothing has run.');
  if (plan.checks.some(c => c.reporter === 'exit-code'))
    notices.push('A check only reports an exit code. Ask your assistant to connect a supported test reporter before relying on its result.');
  if (plan.url) {
    if (!plan.browser.readySelector) notices.push('The page needs a visible readiness check. Ask your assistant to update the approved configuration.');
    const cli = path.join(repositoryRoot, 'node_modules/playwright/cli.js');
    if (!await exists(cli) || !await exists(path.join(repositoryRoot, 'node_modules/@axe-core/playwright/package.json'))) {
      if (await exists(path.join(repositoryRoot, 'node_modules')))
        notices.push('Browser packages are incomplete. Ask your assistant to repair the QA Agent installation.');
      else if (!repairs.some(r => r.cwd === repositoryRoot))
        repairs.push({ id: 'browser-tools', label: 'Install QA browser tools', cwd: repositoryRoot,
          command: npm(['ci', '--ignore-scripts', '--no-audit', '--no-fund']) });
    } else {
      const { chromium } = await import('playwright');
      if (!await exists(process.env.QA_BROWSER_EXECUTABLE || chromium.executablePath())) {
        if (process.env.QA_BROWSER_EXECUTABLE) notices.push('The configured browser is missing. Ask your administrator to restore it.');
        else repairs.push({ id: 'chromium', label: 'Download Chromium', cwd: repositoryRoot,
          command: [process.execPath, cli, 'install', 'chromium'] });
      }
    }
  }
  return { notices, repairs, scripts };
}

export async function review(input) {
  const saved = await preferences(input.project);
  const project = saved.project;
  const policy = process.env.QA_AGENT_POLICY || field(input.policy, 'policy file', 4096) || saved.policy;
  if (saved.policy && path.resolve(policy) !== saved.policy) throw new Error('The policy differs from the saved policy. Review the project with its administrator.');
  const goal = field(input.goal ?? saved.goal, 'goal', 4000);
  const context = field(input.context ?? saved.context, 'business context');
  const options = { project, policy, ...(goal ? { goal } : {}), impact: input.impact, base: input.base };
  const configured = await exists(path.join(project, 'qa.config.json'));
  let url = field(input.url, 'page URL', 2000);
  let visible = field(input.visible, 'visible text', 500);
  // Only a narrow, affirmative request can propose a new browser check. Review is still required.
  const request = /^(?:check|verify|test)(?: that)? ["“]([^"”\n]{1,500})["”] is visible (?:at|on) (https?:\/\/\S+)$/i.exec(goal);
  if (request && !url && !visible && !policy && !configured) {
    [, visible, url] = request;
  }
  let page;
  if (url || visible) {
    if (policy) throw new Error('Browser overrides denied by policy. Use the approved project settings.');
    if (!url || !visible) throw new Error('Supply both a local page address and a short, visible phrase from it.');
    const target = new URL(url);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || target.search || target.hash || target.username || target.password)
      throw new Error('Use a local address without credentials, query parameters or fragments. For staging, use a reviewed project configuration.');
    page = { url: target.href, expectedUrl: target.href, readySelector: 'text=' + JSON.stringify(visible) };
    if (!configured) Object.assign(options, page);
  }
  const plan = await makePlan(options);
  // After saving, repeated page arguments must confirm the stored check without changing it.
  if (page && (configured !== Boolean(plan.configPath) || plan.url !== page.url ||
      (plan.browser.expectedUrl ?? plan.url) !== page.expectedUrl || plan.browser.readySelector !== page.readySelector))
    throw new Error('The requested page or visible text does not match the saved check. Review the existing settings before making changes.');
  if (saved.policyHash && plan.policy?.sha256 !== saved.policyHash)
    throw new Error('The saved policy has changed. Confirm the new policy with your administrator before replacing local preferences.');
  const diagnostics = await diagnose(plan);
  const actualGoal = plan.goal || 'Check the core application behavior.';
  if (request && !url && (plan.url !== URL.parse(request[2])?.href ||
      plan.browser.readySelector !== 'text=' + JSON.stringify(request[1]))) {
    diagnostics.notices.push('A configuration or policy is already in place. Check whether its approved page and text match your request.');
  }
  const fresh = { project, goal: actualGoal, context, policy: policy ? path.resolve(policy) : '', url, visible };
  const { createdAt, ...contract } = plan;
  const reviewId = digest(JSON.stringify([contract, fresh, diagnostics, saved]));
  const secrets = planSecrets(plan);
  const summary = sanitized({
    ...fresh, configured: !!plan.configPath, remembered: !!saved.version,
    framework: plan.project.frameworks, runtime: plan.project.runtime, name: plan.project.name,
    skills: plan.routing.primary, target: plan.url, browser: plan.browser, checks: plan.checks,
    policyInfo: plan.policy, budget: plan.budgetMs, ...diagnostics, ...(plan.impact ? { impact: plan.impact } : {}),
    canRun: !!(plan.checks.length || plan.url),
  }, secrets);
  return { plan, options, fresh, diagnostics, view: { ...summary, reviewId } };
}

export async function brief({ plan, fresh }) {
  return buildPrompt(plan, { goal: [fresh.goal, fresh.context].filter(Boolean).join('\nBusiness context: '), maxChars: 16000 });
}

export async function applyReview(input, id, action, repair) {
  const { plan, fresh, options, diagnostics, view } = await review(input);
  if (!id || id !== view.reviewId) throw new Error('The project or setup changed. Review it again before continuing.');
  if (action === 'save') {
    if (view.canRun && !plan.configPath) {
      if (!((await initialize({ ...options, goal: view.goal })).created))
        throw new Error('A configuration appeared during setup. Review it before continuing.');
    }
    const file = settings(fresh.project);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const memory = { version: 1, project: fresh.project, context: view.context, goal: view.goal,
      ...(plan.policy ? { policy: fresh.policy, policyHash: plan.policy.sha256 } : {}) };
    const tmp = file + '.' + randomUUID();
    await fs.writeFile(tmp, JSON.stringify(memory, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await fs.rename(tmp, file);
    return { remembered: true, configured: view.canRun || view.configured };
  }
  if (action === 'install') {
    const task = diagnostics.repairs.find(r => r.id === repair);
    if (!task) throw new Error('That installation is not in the current review.');
    if (task.id !== 'chromium' && await exists(path.join(task.cwd, 'node_modules')))
      throw new Error('Packages already exist. Review the project again.');
    const result = await runBounded({ command: task.command[0], args: task.command.slice(1), cwd: task.cwd,
      env: { ...childEnvironment(process.env), CI: '1' }, timeoutMs: 300000, maxOutputBytes: 128000 });
    if (result.code !== 0 || result.timedOut) throw new Error('Installation failed. Check network, registry access and folder permissions. ' +
      redactText(result.launchError || result.log || '', secretValues()).slice(-600));
    return { installed: task.id };
  }
  if (action !== 'run' || !view.canRun) throw new Error('Review a runnable check first.');
  const { directory, result } = await runPlan(plan);
  const verified = await verifyManifest(directory);
  const next = [];
  for (const check of result.checks.filter(check => check.status !== 'passed')) {
    let action;
    if (/ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(check.reason))
      action = 'The application did not accept a connection. Have your assistant start the local application and confirm its address.';
    else if (check.id === 'browser-launch')
      action = 'The browser could not start. Review the browser installation and any operating system permissions.';
    else if (check.id === 'browser-application-readiness')
      action = 'Compare the final page address and visible text with the expected ready state. Check for an unexpected sign-in or redirect.';
    else if (check.timedOut)
      action = 'The check timed out. Inspect setup and service availability before adjusting any time limits.';
    else if (check.evidence) {
      const log = (await fs.readFile(path.join(directory, check.evidence), 'utf8')).slice(-64000);
      if (/No module named (?:['"])?pytest/i.test(log))
        action = 'The selected Python environment lacks pytest. Have your assistant restore the project’s approved test dependencies in its virtual environment.';
      else if (/MODULE_NOT_FOUND|Cannot find (?:module|package)|command not found|not recognized as an internal/i.test(log))
        action = 'A test dependency may be missing. Review the detected tools and restore the project’s locked dependencies.';
    }
    if (action) next.push({ skill: 'test-environments', action: check.id + ' — ' + action });
  }
  return { directory, verified, summary: result.summary, checks: result.checks, next: [...next, ...result.nextActions],
    ...(result.plan.impact ? { impact: result.plan.impact } : {}) };
}

export function explain(error) {
  const message = redactText(error.message || 'Setup failed', secretValues());
  if (error.code === 'ENOENT') return 'A file or folder was not found. Check the project and policy locations. ' + message;
  if (['EACCES', 'EPERM'].includes(error.code)) return 'Access was denied. Choose a writable folder or ask your administrator. ' + message;
  if (/policy/i.test(message)) return message + ' Keep the approved policy in place and ask the owner to check it.';
  if (/JSON|config|checks\[/.test(message)) return message + ' Ask your assistant to validate the project files and preserve existing checks.';
  return message;
}
