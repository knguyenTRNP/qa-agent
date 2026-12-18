#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { applyReview, brief, explain, forget, preferences, review } from '../tools/qa/guided.mjs';
import { openLink } from '../tools/desktop/system.mjs';

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    ...Object.fromEntries(['project', 'goal', 'context', 'policy', 'url', 'visible', 'review', 'repair']
      .map(name => [name, { type: 'string' }])),
    open: { type: 'boolean' },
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
        try { await openLink(pathToFileURL(output.report).href); }
        catch { output.openError = 'No desktop browser available. Provide a link to the verified report.'; }
      }
    }
  } else throw new Error('Unknown guided action. See AI_SETUP.md.');
  console.log(JSON.stringify(output, null, 2));
} catch (error) {
  console.error(explain(error));
  process.exitCode = 2;
}
