import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePlan, runPlan } from '../../tools/qa/run.mjs';
import { review, applyReview } from '../../tools/qa/guided.mjs';
import { validateConfig } from '../../tools/qa/config.mjs';
import { verifyManifest } from '../../tools/qa/evidence.mjs';
import { digest } from '../../tools/qa/policy.mjs';
import { parseArgs } from '../../scripts/qa.mjs';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../../scripts/qa.mjs', import.meta.url));
const sample = {
  '.gitignore': 'qa-results/\n',
  'package.json': JSON.stringify({ private: true, scripts: { test: 'node --test' } }),
  'src/math.mjs': 'export const cents = x => x * 100;',
  'src/orders.mjs': "export { cents } from './math.mjs';",
  'tests/orders.test.mjs': "import test from 'node:test'; import assert from 'node:assert/strict'; import {cents} from '../src/orders.mjs'; test('order',()=>assert.equal(cents(2),200));",
  'tests/account.test.mjs': "import test from 'node:test'; test('account',()=>{});",
};
const nodeCheck = { id: 'unit', reporter: 'tap', command: ['node', '--test', '--test-reporter=tap', 'tests/*.test.mjs'] };
const config = (...checks) => JSON.stringify({ version: 1, checks });
async function fixture(t, files = sample) {
  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'qa impact-'));
  t.after(() => fs.rm(project, { recursive: true, force: true }));
  const git = (...args) => exec('git', ['-c', 'user.name=Tester', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: project, windowsHide: true });
  const write = async (file, content) => {
    const disk = path.join(project, file);
    await fs.mkdir(path.dirname(disk), { recursive: true });
    await fs.writeFile(disk, content);
  };
  for (const [name, content] of Object.entries(files)) await write(name, content);
  await git('init', '-q', '-b', 'main');
  await git('add', '.');
  await git('commit', '-qm', 'Baseline');
  const plan = options => makePlan({ project, impact: true, ...options });
  return { project, write, git, plan };
}

test('branch diff traces re-exports, narrows npm, detects a defect and keeps normal runs full', async t => {
  const { project, git, write, plan } = await fixture(t);
  const base = (await git('rev-parse', 'HEAD')).stdout.trim();
  await git('switch', '-c', 'feature/orders');
  await write('src/math.mjs', 'export const cents = x => x * 10;');
  await git('commit', '-am', 'Change order math');
  await git('switch', 'main');
  await write('upstream-only.txt', 'Separate work on main');
  await git('add', '.');
  await git('commit', '-qm', 'Move the base forward');
  await git('switch', 'feature/orders');
  const { stdout } = await exec(process.execPath, [cli, 'impact', '--project', project, '--base', 'main', '--json']);
  const preview = JSON.parse(stdout);
  assert.equal(preview.mode, 'targeted');
  assert.equal(preview.baseline, base);
  assert.deepEqual(preview.changed, ['src/math.mjs']);
  assert.deepEqual(preview.affectedTests[0].chain, ['src/math.mjs', 'src/orders.mjs', 'tests/orders.test.mjs']);
  assert.deepEqual(preview.checks[0].command, ['npm', 'run', 'test', '--', './tests/orders.test.mjs']);
  await assert.rejects(fs.access(path.join(project, 'qa-results')));
  const failed = await runPlan(await plan({ base: 'main' }));
  assert.equal(failed.result.summary.tests.failed, 1);
  assert.equal(failed.result.summary.tests.observed, 1);
  await write('src/math.mjs', 'export const cents = x => 100 * x;');
  const fixed = await runPlan(await plan({ base: 'main' }));
  assert.equal(fixed.result.summary.tests.passed, 1);
  assert.equal(fixed.result.summary.exitCode, 0);
  const html = await fs.readFile(path.join(fixed.directory, 'report.html'), 'utf8');
  assert.match(html, /Selected checks passed/);
  assert.match(html, /Partial run/);
  assert.match(html, /impact\.json/);
  await verifyManifest(fixed.directory);
  await fs.appendFile(path.join(fixed.directory, 'impact.json'), ' ');
  await assert.rejects(verifyManifest(fixed.directory), /mismatch/);
  const full = await runPlan(await makePlan({ project }));
  assert.equal(full.result.summary.tests.passed, 2);
  assert.equal(full.result.plan.impact, undefined);
});

test('staged, unstaged and untracked changes are included, and edits invalidate the guided review', async t => {
  const { project, git, write, plan } = await fixture(t, { ...sample, 'qa.config.json': config(nodeCheck) });
  assert.equal((await plan()).impact.mode, 'full');
  await write('src/math.mjs', 'export const cents = x => 100*x;');
  await git('add', 'src/math.mjs');
  await write('src/orders.mjs', sample['src/orders.mjs'] + '\n');
  await write('tests/new.test.mjs', "import test from 'node:test'; test('new',()=>{});");
  const input = { project, impact: true };
  const first = await review(input);
  assert.deepEqual(first.view.impact.changed, ['src/math.mjs', 'src/orders.mjs', 'tests/new.test.mjs']);
  assert.deepEqual(first.view.checks[0].command.slice(3), ['./tests/new.test.mjs', './tests/orders.test.mjs']);
  await write('src/orders.mjs', sample['src/orders.mjs'] + '\n// changed since review\n');
  await assert.rejects(applyReview(input, first.view.reviewId, 'run'), /changed/);
  const current = await review(input);
  const output = await applyReview(input, current.view.reviewId, 'run');
  assert.equal(output.impact.mode, 'targeted');
  assert.equal(output.summary.tests.passed, 2);
});

test('policy, uncertain dependencies, unknown bases, global inputs and deleted files keep the entire suite', async t => {
  const declared = config(nodeCheck);
  const { project, write, plan } = await fixture(t, { ...sample, 'qa.config.json': declared,
    'policy.json': JSON.stringify({ version: 1, configSha256: digest(declared), requireClean: false, allowEnv: [], minTests: 2 }) });
  await write('src/math.mjs', sample['src/math.mjs'] + '\n');
  const protectedPlan = await plan({ policy: path.join(project, 'policy.json') });
  assert.equal(protectedPlan.impact.mode, 'full');
  assert.deepEqual(protectedPlan.checks[0].command, nodeCheck.command);
  assert.equal((await runPlan(protectedPlan)).result.summary.tests.passed, 2);
  assert.match((await plan({ base: 'missing-ref' })).impact.reasons.join(' '), /compare/);
  await assert.rejects(plan({ base: '--help' }), /revision/);
  await write('src/load.mjs', 'export const load = name => import(name);');
  assert.match((await plan()).impact.reasons.join(' '), /unresolved/);
  await fs.unlink(path.join(project, 'src/load.mjs'));
  await write('package-lock.json', '{}');
  assert.match((await plan()).impact.reasons.join(' '), /Shared input/);
  await fs.unlink(path.join(project, 'package-lock.json'));
  await fs.unlink(path.join(project, 'src/orders.mjs'));
  assert.equal((await plan()).impact.mode, 'full');
});

test('explicit patterns select entire checks across stacks, preserve unmapped checks and retain the browser', async t => {
  const auth = { ...nodeCheck, id: 'auth', impactPaths: ['services/auth/**'] };
  const orders = { ...nodeCheck, id: 'orders', impactPaths: ['services/orders/**'] };
  const smoke = { id: 'smoke', command: ['npm', 'run', 'smoke'], reporter: 'exit-code' };
  const { write, plan } = await fixture(t, { ...sample, 'qa.config.json': config(auth, orders, smoke) });
  await write('services/auth/Login.java', 'class Login {}');
  const targeted = await plan({ url: 'http://localhost:3000/' });
  assert.equal(targeted.impact.mode, 'targeted');
  assert.deepEqual(targeted.checks.map(c => c.id), ['auth', 'smoke']);
  assert.deepEqual(targeted.impact.omittedChecks, ['orders']);
  assert.equal(targeted.url, 'http://localhost:3000/');
  await write('unmapped.sql', '-- missing dependency');
  const full = await plan();
  assert.deepEqual(full.impact.unmapped, ['unmapped.sql']);
  assert.equal(full.checks.length, 3);
  assert.equal(full.impact.mode, 'full');
  for (const impactPaths of [[], ['../outside'], ['/absolute'], ['!foo'], 'test'])
    assert.throws(() => validateConfig({ version: 1, checks: [{ ...auth, impactPaths }] }), /impactPaths/);
});

test('Python relative imports and TypeScript extension substitution identify affected files', async t => {
  const { write, plan } = await fixture(t, {
    'src/billing/amount.py': 'value = 1', 'src/billing/api.py': 'from .amount import value',
    'tests/test_api.py': 'from billing.api import value', 'tests/test_more.py': 'def test_more(): pass',
    'web/model.ts': 'export const val = 1;', 'web/a.spec.ts': "import {val} from './model.js';",
    'qa.config.json': config({ id: 'python', command: ['python', '-m', 'pytest', '-q', 'tests/test_api.py', 'tests/test_more.py'], reporter: 'exit-code' }),
  });
  await write('src/billing/amount.py', 'value = 2');
  const py = await plan();
  assert.equal(py.impact.mode, 'targeted');
  assert.deepEqual(py.checks[0].command.slice(-1), ['./tests/test_api.py']);
  await write('web/model.ts', 'export const val = 2;');
  const both = await plan();
  assert.ok(both.impact.affectedTests.some(entry => entry.file === 'web/a.spec.ts'));
  assert.equal(both.impact.mode, 'full');
  assert.deepEqual(both.impact.unmapped, ['web/model.ts']);
});

test('without Git the ordinary plan remains usable and impact never authorizes an empty subset', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'qa-zip-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const plan = await makePlan({ project: dir, impact: true });
  assert.equal(plan.impact.mode, 'full');
  assert.match(plan.impact.reasons[0], /Git/);
  assert.equal((await runPlan(plan)).result.summary.exitCode, 2);
  assert.throws(() => parseArgs(['init', '--impact']), /Unsupported/);
});

test('pytest keeps discovery rules and deselects only known unrelated tests', async t => {
  const { write, plan } = await fixture(t, {
    'pytest.ini': '[pytest]\ntestpaths = tests\n',
    'app.py': 'price = 100', 'tests/test_order.py': 'from app import price\ndef test_order(): assert price == 100',
    'tests/test_other.py': 'def test_other(): pass',
  });
  await write('app.py', 'price = 99');
  const preview = await plan();
  assert.equal(preview.impact.mode, 'targeted');
  assert.equal(preview.checks[0].command.at(-1), '--deselect=tests/test_other.py::');
  assert.ok(preview.checks[0].command.includes('--junitxml={qaReport}'));
});

test('cycles, literal dynamic imports and a renamed source never produce a silent empty selection', async t => {
  const { write, plan, git } = await fixture(t, {
    ...sample, 'src/math.mjs': "import './orders.mjs'; export const cents = x => x * 100;",
    'src/orders.mjs': "export const load = () => import('./math.mjs');",
  });
  await write('src/math.mjs', "import './orders.mjs'; export const cents = x => x * 20;");
  const result = await plan();
  assert.equal(result.impact.mode, 'targeted');
  assert.deepEqual(result.impact.affectedTests[0].chain, ['src/math.mjs', 'src/orders.mjs', 'tests/orders.test.mjs']);
  await git('mv', 'src/math.mjs', 'src/other.mjs');
  const renamed = await plan();
  assert.equal(renamed.impact.mode, 'full');
  assert.match(renamed.impact.reasons.join(' '), /renamed/);
});
