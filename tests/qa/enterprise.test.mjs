import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { makePlan, runPlan } from '../../tools/qa/run.mjs';
import { routeSkills } from '../../tools/qa/route.mjs';
import { childEnvironment, digest, passNames } from '../../tools/qa/policy.mjs';
import { junit, verifyManifest } from '../../tools/qa/evidence.mjs';
import { planSecrets, sanitized, redactText } from '../../tools/qa/privacy.mjs';
import { parseArgs } from '../../scripts/qa.mjs';

async function fixture(t, files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'qa-controls-'));
  t.after(() => fs.rm(dir, { force: true, recursive: true }));
  for (const [file, text] of Object.entries(files)) await fs.writeFile(path.join(dir, file), text);
  return dir;
}

const config = JSON.stringify({ version: 1, checks: [{ id: 'unit', reporter: 'tap',
  command: [process.execPath, '--test', '--test-reporter=tap', 'unit.mjs'] }] });
const policy = { version: 1, configSha256: digest(config), minTests: 1, requireClean: false, allowEnv: ['FIXTURE_COLOR'] };
const unit = "import test from 'node:test'; test('control', () => {});";
async function controlled(t, settings = {}) {
  const project = await fixture(t, { 'qa.config.json': config, 'unit.mjs': unit,
    'policy.json': JSON.stringify({ ...policy, ...settings }) });
  return { project, policy: path.join(project, 'policy.json') };
}

test('the reviewed policy rejects tampering, unknown fields and unapproved settings before launch', async t => {
  const options = await controlled(t);
  for (const extra of [{ url: 'https://example.test' }, { expectedUrl: 'https://example.test' },
    { readySelector: 'main' }, { passEnv: 'CLOUD_SECRET' }])
    await assert.rejects(makePlan({ ...options, ...extra }), /denied by policy/);
  await fs.writeFile(path.join(options.project, 'qa.config.json'), config + ' ');
  await assert.rejects(makePlan(options), /digest/);
  await assert.rejects(makePlan(await controlled(t, { extra: true })), /policy fields/);
  await assert.rejects(makePlan(await controlled(t, { requireClean: true })), /clean Git/);
  await assert.rejects(fs.stat(path.join(options.project, 'qa-results')), { code: 'ENOENT' });
  assert.throws(() => parseArgs(['ask', '--policy', 'ignored']), /Unsupported/);
  assert.throws(() => parseArgs(['run', '--pass-env', 'A', '--pass-env', 'B']), /repeated/);
});

test('passing one test cannot satisfy a two-test floor, and JUnit records the gap', async t => {
  const plan = await makePlan(await controlled(t, { minTests: 2 }));
  const { result, directory } = await runPlan(plan);
  assert.equal(result.checks[0].status, 'passed');
  assert.equal(result.summary.exitCode, 2);
  assert.equal(result.summary.tests.observed, 1);
  assert.equal(result.checks.at(-1).id, 'policy-minimum');
  assert.match(await fs.readFile(path.join(directory, 'junit.xml'), 'utf8'), /errors="1"/);
  assert.match(result.plan.policy.sha256, /^[a-f0-9]{64}$/);
});

test('child processes receive runtime settings and explicit variables only', async t => {
  assert.deepEqual(childEnvironment({ PATH: 'safe', NODE_OPTIONS: 'unsafe', GITHUB_TOKEN: 'secret', EXTRA: 'yes' }, ['EXTRA']),
    { PATH: 'safe', EXTRA: 'yes' });
  assert.throws(() => passNames('QA_MODEL_KEY'), /reserved/);
  assert.throws(() => passNames('A,,B'), /Invalid/);
  const options = await controlled(t);
  const marker = 'canary-42-yellow';
  const env = { FIXTURE_COLOR: marker, QA_PRIVATE_TEST_SECRET: 'canary-42-hidden' };
  for (const [name, value] of Object.entries(env)) {
    const old = process.env[name];
    process.env[name] = value;
    t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old; });
  }
  await fs.writeFile(path.join(options.project, 'unit.mjs'), `import test from 'node:test'; import assert from 'node:assert/strict';
    test('env', () => { assert.equal(process.env.QA_PRIVATE_TEST_SECRET, undefined);
      assert.equal(process.env.FIXTURE_COLOR, '${marker}'); console.log(process.env.FIXTURE_COLOR); });`);
  const { directory, result } = await runPlan(await makePlan({ ...options, passEnv: 'FIXTURE_COLOR' }));
  assert.equal(result.summary.exitCode, 0);
  assert.doesNotMatch(await fs.readFile(path.join(directory, 'verbose.log'), 'utf8'), /canary-42/);
});

test('verification checks full inventory, rejects changes, extra files and missing evidence', async t => {
  const { directory } = await runPlan(await makePlan(await controlled(t)));
  assert.equal(await verifyManifest(directory), 8);
  const extra = path.join(directory, 'unexpected.log');
  await fs.writeFile(extra, 'added');
  await assert.rejects(verifyManifest(directory), /mismatch/);
  await fs.unlink(extra);
  const log = path.join(directory, 'evidence/unit.log');
  await fs.appendFile(log, 'modified');
  await assert.rejects(verifyManifest(directory), /mismatch/);
  await fs.unlink(log);
  await assert.rejects(verifyManifest(directory), /mismatch/);
});

test('report paths cannot cross into an external directory via a parent link', async t => {
  const external = await fixture(t, { 'report.xml': '<testsuite><testcase name="private-marker"/></testsuite>' });
  const project = await fixture(t, { 'qa.config.json': JSON.stringify({ version: 1, checks: [
    { id: 'linked', command: [process.execPath, '-e', 'process.exit(0)'], reporter: 'junit-xml', resultFile: 'linked/report.xml' },
  ] }) });
  await fs.symlink(external, path.join(project, 'linked'), 'junction');
  const { result } = await runPlan(await makePlan({ project }));
  assert.equal(result.summary.exitCode, 2);
  assert.match(result.checks[0].reason, /outside the project/);
  assert.equal(result.checks[0].resultEvidence, undefined);
});

test('discovers pytest only from explicit pytest configuration and recognizes other stack markers', async t => {
  const project = await fixture(t, { 'pyproject.toml': '[project]\nname="sample"', 'go.mod': '', 'pom.xml': '', 'service.csproj': '' });
  let plan = await makePlan({ project });
  assert.equal(plan.checks.length, 0);
  for (const framework of ['python', 'go', 'maven', 'dotnet']) assert.ok(plan.project.frameworks.includes(framework));
  await fs.writeFile(path.join(project, 'pytest.ini'), '[pytest]\n');
  plan = await makePlan({ project });
  assert.equal(plan.checks[0].reporter, 'junit-xml');
  assert.equal(plan.checks[0].command[2], 'pytest');
});

test('manual and exploratory workflows can be selected without a project test framework', () => {
  for (const [goal, expected] of [['Manual test cases for invoices', 'test-case-management'],
    ['Plan an exploratory charter', 'exploratory-testing'], ['Review acceptance criteria', 'shift-left-testing'],
    ['Incident review', 'quality-postmortem'], ['Define QA metrics', 'qa-metrics']])
    assert.equal(routeSkills({ goal, project: { frameworks: [], checks: [] } }).primary[0].skill, expected);
});

test('redacts structured credentials and escapes failure messages in JUnit', () => {
  assert.doesNotMatch(redactText('{"token":"private-123"} --password private-123 token=private-123'), /private-123/);
  assert.match(junit({ durationMs: 0, checks: [] }), /errors="1"/);
  const xml = junit({ durationMs: 10, checks: [{ id: 'x', status: 'failed', reason: '<bad> & "\u0001' }] });
  assert.match(xml, /&lt;bad&gt; &amp; &quot;/);
  assert.doesNotMatch(xml, /\u0001/);
});

test('sensitive flags are masked in the plan, echoed output and all persisted reports', async t => {
  const secret = 'mock-credential-4321';
  const command = [process.execPath, '-e', 'console.log(process.argv.at(-1))', '--', '--token', secret];
  const project = await fixture(t, { 'qa.config.json': JSON.stringify({ version: 1,
    checks: [{ id: 'fixture', command, reporter: 'exit-code' }] }) });
  const plan = await makePlan({ project });
  assert.ok(!JSON.stringify(sanitized(plan, planSecrets(plan))).includes(secret));
  const { directory } = await runPlan(plan);
  const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'));
  for (const name of Object.keys(manifest.files))
    assert.ok(!(await fs.readFile(path.join(directory, name), 'utf8')).includes(secret), name);
});

test('concurrent runs receive different temporary report paths and remove the raw files', async t => {
  const script = "const fs = require('node:fs'); console.log(process.argv[1]); " +
    "fs.writeFileSync(process.argv[1], '<testsuite tests=\"1\"><testcase name=\"synthetic\"/></testsuite>')";
  const command = [process.execPath, '-e', script, '{qaReport}'];
  const project = await fixture(t, { 'qa.config.json': JSON.stringify({ version: 1,
    checks: [{ id: 'parallel', command, reporter: 'junit-xml', resultFile: '{qaReport}' }] }) });
  const plan = await makePlan({ project });
  const runs = await Promise.all([runPlan(plan), runPlan(plan)]);
  assert.notEqual(runs[0].directory, runs[1].directory);
  for (const { result, directory } of runs) {
    assert.equal(result.summary.exitCode, 0, result.checks[0].reason);
    const rawPath = (await fs.readFile(path.join(directory, 'evidence/parallel.log'), 'utf8')).trim();
    assert.equal(path.dirname(rawPath), directory);
    await assert.rejects(fs.stat(rawPath), { code: 'ENOENT' });
    assert.equal(await verifyManifest(directory), 9);
  }
});
