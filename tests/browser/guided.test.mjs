import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { once } from 'node:events';
import { applyReview, review } from '../../tools/qa/guided.mjs';

test('guided setup saves a local page check and verifies its observed state on a later run', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'qa-guided-'));
  const project = path.join(dir, 'my app');
  const previous = process.env.QA_AGENT_HOME;
  process.env.QA_AGENT_HOME = path.join(dir, 'prefs');
  await fs.mkdir(project);
  let redirect = false;
  const site = http.createServer((req, res) => {
    if (redirect && req.url === '/') {
      res.writeHead(302, { location: '/sign-in' });
      return res.end();
    }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><html lang="en"><title>Orders</title><main><h1>Review order</h1></main></html>');
  });
  site.listen(0, '127.0.0.1');
  await once(site, 'listening');
  t.after(async () => {
    if (previous === undefined) delete process.env.QA_AGENT_HOME;
    else process.env.QA_AGENT_HOME = previous;
    site.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const url = 'http://127.0.0.1:' + site.address().port + '/';
  const input = { project, goal: 'Check that "Review order" is visible at ' + url, context: 'No duplicate charge' };
  const proposed = await review(input);
  assert.equal(proposed.view.target, url);
  await applyReview(input, proposed.view.reviewId, 'save');

  const saved = await review({ project });
  assert.equal(saved.view.remembered, true);
  assert.equal(saved.view.context, input.context);
  assert.equal(saved.view.goal, input.goal);
  assert.equal(saved.view.browser.readySelector, 'text="Review order"');
  const run = await applyReview({ project }, saved.view.reviewId, 'run');
  assert.equal(run.checks.find(c => c.id === 'browser-application-readiness')?.status, 'passed',
    run.checks.map(c => c.id + ' ' + c.reason).join('\n'));
  assert.ok(run.checks.some(c => c.id === 'browser-accessibility'));
  assert.ok(run.verified > 0);
  await fs.access(path.join(run.directory, 'report.html'));

  redirect = true;
  const retry = await review({ project });
  const failure = await applyReview({ project }, retry.view.reviewId, 'run');
  assert.equal(failure.checks.find(c => c.id === 'browser-application-readiness')?.status, 'failed');
  assert.ok(failure.next.some(step => step.action.includes('redirect')));
});
