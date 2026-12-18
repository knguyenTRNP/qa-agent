import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { applyReview, brief, forget, preferences, review } from '../../tools/qa/guided.mjs';
import { askModel } from '../../tools/qa/model.mjs';
import { digest } from '../../tools/qa/policy.mjs';

async function fixture(t, files = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qa guide-'));
  const project = path.join(root, 'sample project');
  const previous = process.env.QA_AGENT_HOME;
  process.env.QA_AGENT_HOME = path.join(root, 'private');
  t.after(async () => {
    if (previous === undefined) delete process.env.QA_AGENT_HOME;
    else process.env.QA_AGENT_HOME = previous;
    await fs.rm(root, { recursive: true, force: true });
  });
  await fs.mkdir(project);
  for (const [file, content] of Object.entries(files)) await fs.writeFile(path.join(project, file), content);
  return { project: await fs.realpath(project), goal: 'Test checkout', context: 'Charge only once' };
}

const config = JSON.stringify({ version: 1, checks: [{ id: 'sample', reporter: 'tap',
  command: [process.execPath, '--test', '--test-reporter=tap', 'unit.mjs'] }] });
const policy = JSON.stringify({ version: 1, configSha256: digest(config), minTests: 1, allowEnv: [], requireClean: false });

test('an assistant can install a locked local dependency, save and run without shell input', async t => {
  const manifest = { name: 'demo', version: '1.0.0', dependencies: { widget: 'file:widget' },
    scripts: { test: 'node --test unit.mjs', postinstall: 'node should-not-run.mjs' } };
  const lock = { name: 'demo', version: '1.0.0', lockfileVersion: 3, packages: {
    '': manifest, widget: { name: 'widget', version: '1.0.0' },
    'node_modules/widget': { resolved: 'widget', link: true },
  } };
  const { project } = await fixture(t, {
    'package.json': JSON.stringify(manifest), 'package-lock.json': JSON.stringify(lock),
    'unit.mjs': "import test from 'node:test'; test('control', () => {});",
  });
  await fs.mkdir(path.join(project, 'widget'));
  await fs.writeFile(path.join(project, 'widget/package.json'), JSON.stringify(lock.packages.widget));
  await fs.writeFile(path.join(project, '.npmrc'), 'offline=true\n');
  const script = fileURLToPath(new URL('../../scripts/guide.mjs', import.meta.url));
  const guide = async (...args) => {
    const { stdout } = await promisify(execFile)(process.execPath, [script, ...args, '--project', project],
      { windowsHide: true, timeout: 30000 });
    return JSON.parse(stdout);
  };
  const before = await guide('review');
  assert.equal(before.repairs[0].id, 'packages');
  await guide('install', '--repair', 'packages', '--review', before.reviewId);
  await fs.access(path.join(project, 'node_modules/widget/package.json'));
  const after = await guide('review');
  assert.deepEqual(after.repairs, []);
  await guide('save', '--review', after.reviewId);
  const output = await guide('run', '--review', (await guide('review')).reviewId);
  assert.equal(output.summary.tests.passed, 1);
  await fs.access(output.report);
});

test('guided discovery shows lifecycle hooks, saves a reusable contract and remembers only preferences', async t => {
  const input = await fixture(t, {
    'package.json': JSON.stringify({ scripts: { test: 'node --test unit.mjs', pretest: 'node -v' } }),
    'unit.mjs': "import test from 'node:test'; test('paid once', () => {});",
  });
  const { view } = await review(input);
  assert.equal(view.configured, false);
  assert.equal(view.scripts.pretest, 'node -v');
  assert.ok(view.skills.some(s => s.skill === 'payment-testing'));
  await applyReview(input, view.reviewId, 'save');
  const memory = await preferences(input.project);
  assert.deepEqual(Object.keys(memory).sort(), ['context', 'goal', 'project', 'version']);
  const saved = await review({ project: input.project });
  assert.equal(saved.view.context, input.context);
  assert.equal(saved.view.configured, true);
  assert.equal(saved.view.goal, input.goal);
  const result = await applyReview(input, saved.view.reviewId, 'run');
  assert.equal(result.summary.tests.passed, 1);
  assert.equal(result.summary.exitCode, 0);
  assert.ok(result.verified >= 8);
  await forget(input.project);
  assert.deepEqual(await preferences(input.project), { project: input.project });
  await fs.access(path.join(input.project, 'qa.config.json'));
});

test('empty projects get a portable brief, never an empty saved contract or verdict', async t => {
  const input = await fixture(t);
  const ready = await review(input);
  assert.equal(ready.view.canRun, false);
  const packet = await brief(ready);
  assert.match(packet.prompt, /Charge only once/);
  assert.ok(!packet.prompt.includes(input.project));
  await assert.rejects(applyReview(input, ready.view.reviewId, 'run'), /runnable/);
  await applyReview(input, ready.view.reviewId, 'save');
  assert.deepEqual(await fs.readdir(input.project), []);
  await assert.rejects(review({ ...input, url: 'https://example.org', visible: 'Order' }), /local address/);
  await assert.rejects(review({ ...input, url: 'http://localhost/?token=secret', visible: 'Order' }), /local address/);
  const page = await review({ ...input, url: 'http://localhost:3000', visible: 'Order' });
  assert.equal(page.view.browser.readySelector, 'text="Order"');
  assert.ok(page.view.canRun);
  const spoken = await review({ ...input, goal: 'Check that "Order" is visible at http://localhost:3000' });
  assert.equal(spoken.view.target, page.view.target);
  assert.equal(spoken.view.browser.readySelector, page.view.browser.readySelector);
  assert.equal((await review({ ...input, goal: 'Check that "Order" is not visible at http://localhost:3000' })).view.canRun, false);
});

test('repeating the local page settings after save confirms the same check without overriding it', async t => {
  const input = { ...await fixture(t), url: 'http://localhost:3000', visible: 'Review order' };
  const initial = await review(input);
  await applyReview(input, initial.view.reviewId, 'save');
  const file = path.join(input.project, 'qa.config.json');
  const original = await fs.readFile(file, 'utf8');
  const saved = await review(input);
  assert.equal(saved.view.target, 'http://localhost:3000/');
  assert.equal(saved.view.browser.readySelector, 'text="Review order"');
  assert.equal(saved.options.url, undefined);
  await applyReview(input, saved.view.reviewId, 'save');
  await assert.rejects(review({ ...input, url: 'http://localhost:3000/other' }), /does not match/);
  await assert.rejects(review({ ...input, visible: 'Something else' }), /does not match/);
  assert.equal(await fs.readFile(file, 'utf8'), original);
  const edited = JSON.parse(original);
  edited.browser.expectedUrl = 'http://localhost:3000/sign-in';
  await fs.writeFile(file, JSON.stringify(edited));
  await assert.rejects(review(input), /does not match/);
});

test('preserves pinned config and saved policy, rejects substituted policy or stale approval', async t => {
  const input = await fixture(t, { 'qa.config.json': config, 'policy.json': policy });
  const approved = { ...input, policy: path.join(input.project, 'policy.json') };
  const { view } = await review(approved);
  await applyReview(approved, view.reviewId, 'save');
  assert.equal(await fs.readFile(path.join(input.project, 'qa.config.json'), 'utf8'), config);
  const saved = await review(input);
  assert.equal(saved.view.policyInfo.minTests, 1);
  await assert.rejects(review({ ...input, url: 'http://localhost:3000', visible: 'Order' }), /denied by policy/);
  await assert.rejects(review({ ...input, policy: 'other.json' }), /differs/);
  await assert.rejects(applyReview(input, view.reviewId, 'run'), /changed/);
  await fs.writeFile(approved.policy, policy + ' ');
  await assert.rejects(review(input), /policy has changed/);
});

test('a changed command and unlisted repair cannot execute', async t => {
  const input = await fixture(t, { 'qa.config.json': config, 'package-lock.json': '{}',
    'package.json': JSON.stringify({ devDependencies: { example: '1' } }) });
  const { view } = await review(input);
  assert.equal(view.repairs[0].id, 'packages');
  assert.ok(view.repairs[0].command.includes('--ignore-scripts'));
  await assert.rejects(applyReview(input, view.reviewId, 'install', 'custom'), /not in/);
  await fs.writeFile(path.join(input.project, 'qa.config.json'), config.replace('unit.mjs', 'changed.mjs'));
  await assert.rejects(applyReview(input, view.reviewId, 'run'), /changed/);
  assert.ok(!(await fs.readdir(input.project)).includes('qa-results'));
});

test('failed tests and unobserved tests stay distinct in verified reports', async t => {
  const input = await fixture(t, { 'qa.config.json': config,
    'unit.mjs': "import test from 'node:test'; test('negative control', () => { throw Error('bad amount'); });" });
  const failed = await applyReview(input, (await review(input)).view.reviewId, 'run');
  assert.equal(failed.summary.status, 'failed');
  assert.equal(failed.summary.tests.failed, 1);
  await fs.writeFile(path.join(input.project, 'unit.mjs'), "import test from 'node:test'; test.skip('missing', () => {});");
  const skipped = await applyReview(input, (await review(input)).view.reviewId, 'run');
  assert.equal(skipped.summary.exitCode, 2);
  assert.equal(skipped.summary.tests.skipped, 1);
});

test('the guided brief contains no project path and can be used with an approved model', async t => {
  const input = await fixture(t);
  const packet = await brief(await review(input));
  assert.ok(!JSON.stringify(packet).includes(path.basename(input.project)));
  let sent;
  const model = http.createServer(async (req, res) => {
    let text = '';
    for await (const data of req) text += data;
    sent = JSON.parse(text);
    res.end(JSON.stringify({ choices: [{ message: { content: 'Proposed case only' } }] }));
  });
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  t.after(() => model.close());
  const answer = await askModel(packet, { QA_MODEL_PROVIDER: 'openai', QA_MODEL_NAME: 'test',
    QA_MODEL_URL: 'http://127.0.0.1:' + model.address().port, QA_MODEL_KEY: 'synthetic' });
  assert.equal(answer.result, 'Proposed case only');
  assert.deepEqual(sent.messages.map(m => m.content), [packet.system, packet.prompt]);
  assert.deepEqual(await fs.readdir(input.project), []);
});
