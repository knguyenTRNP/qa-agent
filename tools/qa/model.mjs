import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { childEnvironment } from './policy.mjs';

const limit = 2 * 1024 * 1024;
const protocols = ['openai', 'anthropic', 'gemini', 'ollama', 'command'];
function required(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing or empty ${label}`);
  return value;
}

// The operator configures transport. A checkout, prompt or model answer never selects a destination.
export function modelConfig(env = process.env) {
  const provider = env.QA_MODEL_PROVIDER;
  if (!protocols.includes(provider)) throw new Error('Set QA_MODEL_PROVIDER to ' + protocols.join(', '));
  const model = required(env.QA_MODEL_NAME, 'QA_MODEL_NAME').trim();
  const timeout = Number(env.QA_MODEL_TIMEOUT_MS ?? 60000);
  if (!Number.isInteger(timeout) || timeout < 100 || timeout > 150000) throw new Error('QA_MODEL_TIMEOUT_MS must be 100..150000');
  const config = { provider, model, timeout, key: env.QA_MODEL_KEY };
  if (provider === 'command') {
    let argv;
    try { argv = JSON.parse(env.QA_MODEL_COMMAND); } catch {}
    if (!Array.isArray(argv) || !argv.length || !argv.every(s => typeof s === 'string' && s.length && !s.includes('\0')) ||
        !path.isAbsolute(argv[0])) throw new Error('QA_MODEL_COMMAND requires a JSON argv array with an absolute executable');
    return { ...config, argv };
  }
  let url;
  try { url = new URL(env.QA_MODEL_URL); } catch { throw new Error('Set QA_MODEL_URL to the complete model endpoint'); }
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new Error('Use HTTPS or HTTP loopback with no URL credentials, query or fragment');
  }
  return { ...config, url };
}

function request({ provider, model, key }, { system, prompt }) {
  const headers = { 'content-type': 'application/json' };
  const user = { role: 'user', content: prompt };
  const messages = system ? [{ role: 'system', content: system }, user] : [user];
  if (provider === 'anthropic') {
    if (key) headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    return { headers, body: { model, max_tokens: 4096, ...(system && { system }), messages: [user] } };
  }
  if (provider === 'gemini') {
    if (key) headers['x-goog-api-key'] = key;
    return { headers, body: { ...(system && { systemInstruction: { parts: [{ text: system }] } }),
      contents: [{ role: 'user', parts: [{ text: prompt }] }] } };
  }
  if (key) headers.authorization = 'Bearer ' + key;
  return { headers, body: { model, messages, stream: false } };
}

function answer(provider, data) {
  if (data?.error) throw new Error('Model returned an error');
  let text;
  if (provider === 'openai') {
    const choice = data?.choices?.[0];
    if (choice?.finish_reason && choice.finish_reason !== 'stop') throw new Error('Incomplete chat completion');
    text = choice?.message?.content;
  } else if (provider === 'anthropic') {
    if (data?.stop_reason && !['end_turn', 'stop_sequence'].includes(data.stop_reason)) throw new Error('Incomplete Messages response');
    text = data?.content?.filter(p => p.type === 'text').map(p => p.text).join('\n');
  } else if (provider === 'gemini') {
    const candidate = data?.candidates?.[0];
    if (candidate?.finishReason && candidate.finishReason !== 'STOP') throw new Error('Incomplete generateContent response');
    text = candidate?.content?.parts?.filter(p => !p.thought).map(p => p.text).join('\n');
  } else if (provider === 'ollama') {
    if (data?.done !== true || data.done_reason === 'length') throw new Error('Incomplete Ollama response');
    text = data.message?.content;
  } else text = data?.text;
  return required(text, 'model answer').trim();
}

async function commandResponse(config, packet) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'qa-adapter-'));
  try {
    return await new Promise((resolve, reject) => {
      const [file, ...args] = config.argv;
      const env = childEnvironment(process.env);
      if (config.key) env.QA_MODEL_KEY = config.key;
      const child = execFile(file, args, { cwd: directory, env, shell: false, windowsHide: true,
        timeout: config.timeout, killSignal: 'SIGKILL', maxBuffer: limit, encoding: 'utf8' }, (err, stdout) => {
        if (err) reject(new Error('Model command failed, exceeded output limit or timed out'));
        else resolve(stdout);
      });
      child.stdin.on('error', () => reject(new Error('Model command closed its input')));
      child.stdin.end(JSON.stringify({ version: 1, model: config.model, ...packet }) + '\n');
    });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

async function httpResponse(config, packet) {
  const { headers, body } = request(config, packet);
  const signal = AbortSignal.timeout(config.timeout);
  let response;
  try {
    response = await fetch(config.url, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal });
  } catch { throw new Error('Model request failed, redirected or timed out'); }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Model endpoint returned HTTP ${response.status}`);
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > limit) throw new Error('Model response exceeds 2 MiB');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function askModel({ system = '', prompt }, env = process.env) {
  const config = modelConfig(env);
  required(prompt, 'prompt');
  if (typeof system !== 'string' || Buffer.byteLength(system + prompt) > limit) throw new Error('Invalid or oversized model input');
  const start = Date.now();
  const raw = await (config.provider === 'command' ? commandResponse : httpResponse)(config, { system, prompt });
  let result;
  try { result = answer(config.provider, JSON.parse(raw)); }
  catch { throw new Error('Invalid, empty or incomplete model response'); }
  return { result, modelUsage: { [config.model]: {} }, provider: config.provider, duration_ms: Date.now() - start };
}
