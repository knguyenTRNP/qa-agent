import http from 'node:http';
import fs from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { once } from 'node:events';
import { askModel } from '../qa/model.mjs';
import { repositoryRoot } from '../qa/run.mjs';
import { applyReview, brief, explain, forget, preferences, review } from '../qa/guided.mjs';
import { pathToFileURL } from 'node:url';
import { verifyManifest } from '../qa/evidence.mjs';
import { openLink, chooseFolder } from './system.mjs';

const assets = new Map([['/', ['index.html', 'text/html']], ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']]]);
const sample = path.join(repositoryRoot, 'examples/refunds');
const samplePolicy = path.join(repositoryRoot, 'examples/refunds.policy.json');

async function readBody(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 65536) throw new Error('Request exceeds 64 KB.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

export async function startDesktop({ idleMs = 30 * 60 * 1000, picker = chooseFolder } = {}) {
  const token = randomBytes(32).toString('hex');
  let origin, busy = false, current, timer, reportDir;
  const close = () => {
    clearTimeout(timer);
    server.close();
    server.closeIdleConnections();
  };
  const reset = () => { clearTimeout(timer); timer = setTimeout(close, idleMs).unref(); };
  async function dispatch(body) {
    const { action } = body;
    if (action === 'open' && reportDir) {
      await verifyManifest(reportDir);
      await openLink(pathToFileURL(path.join(reportDir, 'report.html')).href);
      return {};
    }
    if (action === 'pick') return { project: await picker() };
    if (action === 'preferences') return preferences(body.project);
    if (action === 'forget') { current = null; return forget(body.project); }
    if (action === 'review') {
      current = null;
      const input = body.demo ? { project: sample, policy: samplePolicy } : {
        project: body.project, goal: body.goal, context: body.context, policy: body.policy, url: body.url, visible: body.visible,
      };
      const ready = await review(input);
      current = { input, id: ready.view.reviewId, prompt: await brief(ready), demo: body.demo === true };
      return { ...ready.view, prompt: current.prompt };
    }
    if (!current || current.id !== body.reviewId) throw new Error('Review your project again before continuing.');
    if (action === 'ask') {
      const { provider, model, endpoint, key } = body;
      if (!['openai', 'anthropic', 'gemini', 'ollama'].includes(provider) ||
        ![model, endpoint, key ?? ''].every(value => typeof value === 'string'))
        throw new Error('Choose an HTTP model connection.');
      const answer = await askModel(current.prompt, { QA_MODEL_PROVIDER: provider, QA_MODEL_NAME: model,
        QA_MODEL_URL: endpoint, QA_MODEL_KEY: key });
      return { proposal: answer.result };
    }
    if (current.demo && action !== 'run') throw new Error('The sample only supports a test run.');
    const { input, id } = current;
    current = null;
    const response = await applyReview(input, id, action, body.repair);
    if (action === 'run') reportDir = response.directory;
    return response;
  }
  const server = http.createServer(async (req, res) => {
    const send = (status, data, mime = 'application/json') => {
      res.writeHead(status, { 'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
        'Cross-Origin-Resource-Policy': 'same-origin' });
      res.end(mime === 'application/json' ? JSON.stringify(data) : data);
    };
    if ('http://' + req.headers.host !== origin) return send(403, { error: 'Invalid host.' });
    if (req.method === 'GET' && assets.has(req.url)) {
      const [file, type] = assets.get(req.url);
      try { return send(200, await fs.readFile(new URL(file, import.meta.url)), type); }
      catch { return send(404, { error: 'Missing dashboard file.' }); }
    }
    if (req.url !== '/api' || req.method !== 'POST' || req.headers.origin !== origin ||
        req.headers['x-qa-session'] !== token || req.headers['content-type'] !== 'application/json')
      return send(403, { error: 'Reopen QA Agent from the launcher.' });
    if (busy) return send(409, { error: 'Another action is in progress.' });
    busy = true;
    clearTimeout(timer);
    let shutdown = false;
    try {
      const body = await readBody(req);
      if (body.action === 'quit') { shutdown = true; send(200, {}); }
      else send(200, await dispatch(body));
    } catch (error) { send(400, { error: explain(error) }); }
    finally { busy = false; if (shutdown) close(); else reset(); }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  reset();
  return { url: origin + '/#' + token, close, server };
}
