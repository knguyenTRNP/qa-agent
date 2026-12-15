import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { askModel, modelConfig } from '../../tools/qa/model.mjs';
import { buildPrompt, catalog } from '../../tools/qa/prompt.mjs';

const packet = { system: 'Test reviewer', prompt: 'Check a synthetic order' };
const base = { QA_MODEL_NAME: 'fixture', QA_MODEL_KEY: 'test-only-marker', QA_MODEL_PROVIDER: 'openai' };
async function serve(t, handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    handler(req.headers, JSON.parse(Buffer.concat(chunks)), res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return 'http://127.0.0.1:' + server.address().port + '/chat';
}

for (const [provider, reply] of Object.entries({
  openai: { choices: [{ message: { content: 'proposal' }, finish_reason: 'stop' }] },
  anthropic: { content: [{ type: 'text', text: 'proposal' }], stop_reason: 'end_turn' },
  ollama: { message: { content: 'proposal' }, done: true },
  gemini: { candidates: [{ content: { parts: [{ text: 'private', thought: true }, { text: 'proposal' }] }, finishReason: 'STOP' }] },
})) test(provider + ' uses the right request and response envelope on loopback', async t => {
  let call;
  const url = await serve(t, (headers, body, res) => { call = { headers, body }; res.end(JSON.stringify(reply)); });
  const result = await askModel(packet, { ...base, QA_MODEL_PROVIDER: provider, QA_MODEL_URL: url });
  assert.equal(result.result, 'proposal');
  assert.equal(result.provider, provider);
  assert.equal(call.headers['content-type'], 'application/json');
  assert.ok(!JSON.stringify(call.body).includes(base.QA_MODEL_KEY));
  if (provider === 'gemini') {
    assert.equal(call.body.contents[0].parts[0].text, packet.prompt);
    assert.equal(call.body.systemInstruction.parts[0].text, packet.system);
    assert.equal(call.headers['x-goog-api-key'], base.QA_MODEL_KEY);
  } else {
    assert.equal(call.body.model, 'fixture');
    assert.equal(call.body.messages.at(-1).content, packet.prompt);
    if (provider === 'anthropic') {
      assert.equal(call.headers['x-api-key'], base.QA_MODEL_KEY);
      assert.equal(call.body.system, packet.system);
    } else {
      assert.equal(call.body.messages[0].content, packet.system);
      assert.equal(call.headers.authorization, 'Bearer ' + base.QA_MODEL_KEY);
    }
  }
});

test('rejects ambiguous or insecure endpoint configuration without a request', () => {
  for (const url of ['http://external.invalid/api', 'https://user:secret@example.org', 'https://example.org/?key=test', 'file:///tmp/chat'])
    assert.throws(() => modelConfig({ ...base, QA_MODEL_URL: url }));
  assert.throws(() => modelConfig({}), /QA_MODEL_PROVIDER/);
  assert.throws(() => modelConfig({ ...base, QA_MODEL_PROVIDER: 'command', QA_MODEL_COMMAND: '["relative"]' }), /absolute/);
});

test('refuses redirects, server errors, partial responses and timeouts without leaking bodies', async t => {
  let calls = 0;
  const url = await serve(t, (_, __, res) => {
    calls++;
    if (calls === 1) res.writeHead(307, { location: '/unexpected' }).end();
    else if (calls === 2) res.writeHead(401).end('private server details');
    else if (calls === 3) res.end('{"choices":[{"message":{"content":"partial"},"finish_reason":"length"}]}');
    else if (calls === 4) res.end('not-json');
  });
  for (const pattern of [/redirected/, /HTTP 401$/, /incomplete/, /Invalid/, /timed out/])
    await assert.rejects(askModel(packet, { ...base, QA_MODEL_URL: url, QA_MODEL_TIMEOUT_MS: '500' }), pattern);
  assert.equal(calls, 5);
});

test('every catalog skill can be selected without disclosing project internals', async () => {
  const plan = { project: { frameworks: ['pytest'], root: 'private-source', changedFiles: ['client-name'] } };
  const skills = await catalog();
  assert.equal(skills.length, 50);
  for (const { name } of skills) {
    const data = await buildPrompt(plan, { goal: 'token=secret-marker https://example.org/?q=private-token', skill: name, maxChars: 2500 });
    assert.ok(data.system.length + data.prompt.length <= 2500);
    assert.ok(data.system.includes('## ' + name));
    assert.doesNotMatch(JSON.stringify(data), /client-name|private-source|private-token|secret-marker/);
  }
  await assert.rejects(buildPrompt(plan, { goal: 'test', skill: '../LICENSE' }), /catalog/);
});

test('command adapter accepts JSON from stdin, isolates credentials and never executes the answer', async t => {
  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'qa-ask-'));
  t.after(() => fs.rm(project, { force: true, recursive: true }));
  const adapter = path.join(project, 'test adapter.mjs');
  await fs.writeFile(adapter, `import fs from 'node:fs';
    const packet = JSON.parse(fs.readFileSync(0, 'utf8'));
    if (process.env.UNRELATED_SECRET || process.cwd() === import.meta.dirname || packet.version !== 1 ||
        !packet.prompt.includes('synthetic') || !packet.system.includes('NOT RUN')) process.exit(3);
    console.log(JSON.stringify({text:'node -e "throw 1"'}));`);
  const env = { ...process.env, ...base, UNRELATED_SECRET: 'private', QA_MODEL_PROVIDER: 'command',
    QA_MODEL_COMMAND: JSON.stringify([process.execPath, adapter]) };
  delete env.NODE_TEST_CONTEXT;
  const invoke = (mode, extra = []) => promisify(execFile)(process.execPath, ['scripts/qa.mjs', mode,
    '--project', project, '--goal', 'Check synthetic refunds', '--json', ...extra], { env, timeout: 8000 });
  assert.equal(JSON.parse((await invoke('ask')).stdout).result, 'node -e "throw 1"');
  env.QA_MODEL_COMMAND = 'invalid';
  assert.match(JSON.parse((await invoke('prompt')).stdout).prompt, /synthetic/);
  await assert.rejects(invoke('ask'), { code: 2 });
  assert.deepEqual(await fs.readdir(project), ['test adapter.mjs']);
});
