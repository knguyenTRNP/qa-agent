#!/usr/bin/env node
import { startDesktop } from '../tools/desktop/server.mjs';
import { openLink } from '../tools/desktop/system.mjs';

const desktop = await startDesktop();
if (process.argv.includes('--smoke')) {
  try {
    const response = await fetch(desktop.url);
    if (!response.ok || !(await response.text()).includes('QA Agent')) throw new Error('Dashboard unavailable');
    console.log('Dashboard ready');
  } finally { desktop.close(); }
}
else {
  console.log('QA Agent is running locally. Keep this window open while you work.');
  try { await openLink(desktop.url); }
  catch { console.log('Open this private link in your browser. Do not share it.\n' + desktop.url); }
}
