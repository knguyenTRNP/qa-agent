#!/usr/bin/env node
import { parseArgs, promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { applyReview, brief, explain, forget, preferences, review } from '../tools/qa/guided.mjs';
import { childEnvironment } from '../tools/qa/policy.mjs';

async function openReport(filename) {
  const url = pathToFileURL(filename);
  if (url.host) throw new Error('Only local reports can open automatically.');
  const [command, ...args] = process.platform === 'win32'
    ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url.href]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', url.href];
  await promisify(execFile)(command, args, {
    windowsHide: true, env: childEnvironment(process.env), maxBuffer: 65536, timeout: 15000,
  });
}

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    ...Object.fromEntries(['project', 'goal', 'context', 'policy', 'url', 'visible', 'review', 'repair', 'base']
      .map(name => [name, { type: 'string' }])),
    open: { type: 'boolean' },
    impact: { type: 'boolean' },
  } });
  const [action = 'review'] = positionals;
  if (positionals.length > 1 || !values.project) throw new Error('Supply an action and --project. See AI_SETUP.md.');
  let output;
  if (action === 'preferences') output = await preferences(values.project);
  else if (action === 'forget') output = await forget(values.project);
  else if (action === 'review') output = (await review(values)).view;
  else if (action === 'brief') output = await brief(await review(values));
  else if (['run', 'install', 'save'].includes(action)) {
    output = await applyReview(values, values.review, action, values.repair);
    if (action === 'run') {
      process.exitCode = output.summary.exitCode;
      output.report = path.join(output.directory, 'report.html');
      if (values.open) {
        try { await openReport(output.report); }
        catch { output.openError = 'Could not open the report. Provide a link to the verified file.'; }
      }
    }
  } else throw new Error('Unknown guided action. See AI_SETUP.md.');
  console.log(JSON.stringify(output, null, 2));
} catch (error) {
  console.error(explain(error));
  process.exitCode = 2;
}
