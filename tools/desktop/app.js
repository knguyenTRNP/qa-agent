'use strict';
const $ = id => document.getElementById(id);
const value = id => $(id).value.trim();
const set = (id, text) => { $(id).textContent = text; };
const add = (parent, type, text, css) => {
  const node = document.createElement(type);
  if (css) node.className = css;
  node.textContent = text;
  parent.append(node);
  return node;
};
const token = location.hash.slice(1) || sessionStorage.getItem('session');
history.replaceState(null, '', '/');
sessionStorage.setItem('session', token);
let request, reviewId, loading, loadedFolder;
async function api(action, args = {}) {
  let response;
  try {
    response = await fetch('/api', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-QA-Session': token },
      body: JSON.stringify({ action, ...args }) });
  } catch { throw new Error('Local session unavailable. Reopen QA Agent from the launcher.'); }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function message(id, text = '') {
  set(id, text);
  $(id).hidden = !text;
}
async function work(label, action) {
  message('error');
  message('status', label);
  document.querySelectorAll('button').forEach(b => { b.disabled = true; });
  $('status').scrollIntoView({ block: 'nearest' });
  try {
    const notice = await action();
    if ($('status')) message('status', notice || '');
  } catch (error) {
    message('status');
    message('error', error.message);
    $('error').scrollIntoView({ block: 'nearest' });
  } finally { document.querySelectorAll('button').forEach(b => { b.disabled = false; }); }
}
const initial = ['stage', 'title', 'subtitle'].map(id => $(id).textContent);
function screen(name, stage, title, subtitle) {
  for (const id of ['setup', 'review', 'results']) $(id).hidden = id !== name;
  set('stage', stage);
  set('title', title);
  set('subtitle', subtitle);
  $('title').focus();
  window.scrollTo(0, 0);
}
function home() {
  message('error');
  message('status');
  $('key').value = '';
  screen('setup', ...initial);
}

async function loadFolder() {
  const project = value('folder');
  if (!project || loadedFolder === project) return;
  if (loadedFolder) {
    for (const id of ['goal', 'context', 'policy', 'url', 'visible']) $(id).value = '';
  }
  $('remembered').hidden = true;
  const data = await api('preferences', { project });
  if (project !== value('folder')) return;
  loadedFolder = project;
  if (data.version) {
    for (const field of ['goal', 'context', 'policy']) if (!value(field)) $(field).value = data[field] || '';
    $('remembered').hidden = false;
  }
}

$('browse').onclick = () => work('Choose your project folder…', async () => {
  const picked = await api('pick');
  if (picked.project) {
    $('folder').value = picked.project;
    await loadFolder();
  }
});
$('folder').onchange = () => {
  loading = loadFolder().catch(error => message('error', error.message));
};
$('forget').onclick = () => work('Removing local preferences…', async () => {
  if (!confirm('Forget the saved goal, business context and any remembered policy for this folder? Project files and reports will stay in place.')) return;
  await api('forget', { project: value('folder') });
  $('remembered').hidden = true;
  $('policy').value = $('goal').value = $('context').value = '';
  return 'Local preferences removed.';
});
$('quit').onclick = () => work('Closing session…', async () => {
  await api('quit');
  sessionStorage.clear();
  $('key').value = '';
  document.querySelector('main').textContent = 'Session ended. You can close this tab.';
  $('quit').remove();
  document.querySelector('.local').remove();
});

async function showReview() {
  const view = await api('review', request);
  reviewId = view.reviewId;
  screen('review', '02  /  REVIEW', 'Review your checks', view.goal);
  set('projectName', view.name);
  set('projectPath', view.project);
  $('tags').replaceChildren();
  for (const label of [view.runtime.platform + ' · ' + view.runtime.arch, 'Node ' + view.runtime.node, ...view.framework,
    view.configured ? 'Project configuration' : 'Auto-detected', ...(view.policyInfo ? ['Policy · ' + view.policyInfo.minTests + ' minimum tests'] : [])])
    add($('tags'), 'span', label);
  $('issues').replaceChildren();
  for (const issue of view.notices) add($('issues'), 'p', issue, 'notice');
  $('checks').replaceChildren();
  for (const check of view.checks) {
    const item = add($('checks'), 'div', '', 'item');
    add(item, 'strong', check.id);
    add(item, 'p', check.reporter + ' · ' + check.timeoutMs / 1000 + 's limit');
    add(item, 'pre', JSON.stringify(check.command));
    if (check.resultFile) add(item, 'p', 'Writes ' + check.resultFile);
  }
  if (view.target) {
    add($('checks'), 'strong', 'Browser check');
    add($('checks'), 'p', 'Open ' + view.target + ' · Expect ' + (view.browser.expectedUrl || view.target));
    add($('checks'), 'p', 'Look for ' + (view.browser.readySelector || 'missing readiness condition') +
      (view.browser.accessibility === false ? '' : ' and scan accessibility.'));
  }
  $('hooks').hidden = !Object.keys(view.scripts).length;
  $('hooks').open = !$('hooks').hidden;
  set('scripts', JSON.stringify(view.scripts, null, 2));
  set('scope', view.canRun ? 'All listed checks will run within a ' + view.budget / 1000 +
    's budget. Your goal guides the AI brief. Verify that the tests cover it.' : 'Planning only. No runnable checks yet.');
  set('skills', view.skills.map(s => s.skill + ' — ' + s.reason).join(' '));
  set('brief', view.prompt.system + '\n\n' + view.prompt.prompt);
  $('proposal').hidden = true;
  $('repairs').hidden = !view.repairs.length;
  $('repairs').replaceChildren();
  if (view.repairs.length) {
    add($('repairs'), 'h2', 'Missing tools');
    add($('repairs'), 'p', 'Review the download and destination. Install only in a trusted folder.');
    for (const repair of view.repairs) {
      add($('repairs'), 'pre', repair.cwd + '\n' + JSON.stringify(repair.command));
      add($('repairs'), 'button', repair.label, 'wide').onclick = () => work('Installing… This may take several minutes.', async () => {
        await api('install', { reviewId, repair: repair.id });
        await showReview();
        return 'Installation completed. Review the refreshed checks.';
      });
    }
  }
  $('run').hidden = !view.canRun;
  $('memory').hidden = !!request.demo;
  set('saveInfo', 'Remember this goal and context on this computer. ' + (view.configured ?
    'Keep the existing configuration.' : view.canRun ? 'Create qa.config.json in the project.' : 'No configuration will be created yet.'));
  set('trust', view.canRun ? 'Tests can run arbitrary code with your account’s permissions. Only run a trusted project against approved test environments.' :
    'Use the AI brief to design tests, or go back and add a running local page.');
}

$('example').onclick = () => {
  if (value('goal') && !confirm('Replace the current goal with a local page example?')) return;
  $('goal').value = 'Check that "Review order" is visible at http://localhost:3000/checkout';
  $('goal').focus();
};

$('projectForm').onsubmit = event => {
  event.preventDefault();
  work('Inspecting project settings…', async () => {
    await loading;
    await loadFolder();
    request = { project: value('folder'), goal: value('goal'), context: value('context'),
      url: value('url'), visible: value('visible'), policy: value('policy') };
    await showReview();
  });
};
$('demo').onclick = () => work('Loading sample checks…', async () => { request = { demo: true }; await showReview(); });
$('back').onclick = $('another').onclick = home;
$('save').onclick = () => work('Saving setup…', async () => {
  await api('save', { reviewId });
  request.url = request.visible = $('url').value = $('visible').value = '';
  $('remembered').hidden = false;
  await showReview();
  return 'Setup saved. Review the checks before running.';
});
$('copy').onclick = () => work('Copying…', async () => {
  try { await navigator.clipboard.writeText($('brief').textContent); }
  catch { throw new Error('Clipboard unavailable. Expand the preview to select and copy the brief.'); }
  return 'Brief copied. Paste it into your approved AI chat.';
});
$('modelForm').onsubmit = event => {
  event.preventDefault();
  work('Requesting a proposal…', async () => {
    const key = value('key');
    $('key').value = '';
    $('proposal').hidden = true;
    const data = await api('ask', { reviewId, key, provider: value('provider'), model: value('model'), endpoint: value('endpoint') });
    set('answer', data.proposal);
    $('proposal').hidden = false;
    $('proposal').scrollIntoView({ block: 'nearest' });
  });
};

$('run').onclick = () => work('Running approved checks and verifying evidence…', async () => {
  $('key').value = '';
  const data = await api('run', { reviewId });
  const { summary, checks } = data;
  screen('results', '03  /  REPORT', 'Test results', $('projectName').textContent + ' · ' + summary.checks.total + (summary.checks.total === 1 ? ' check' : ' checks'));
  set('outcome', 'Run ' + summary.status);
  $('outcome').className = summary.status === 'passed' ? 'good' : 'warn';
  $('metrics').replaceChildren();
  for (const key of ['observed', 'passed', 'failed', 'skipped']) {
    const metric = add($('metrics'), 'div', '');
    add(metric, 'strong', summary.tests[key]);
    add(metric, 'span', key);
  }
  $('observations').replaceChildren();
  for (const check of checks) {
    const item = add($('observations'), 'div', '', 'item');
    add(item, 'strong', check.id + ' · ' + check.status, check.status === 'passed' ? 'good' : 'warn');
    add(item, 'p', check.reason);
  }
  set('verified', data.verified + ' files match the run manifest. Only the listed checks were evaluated.');
  set('location', data.directory);
  $('next').replaceChildren();
  for (const item of data.next) add($('next'), 'p', item.action);
});
$('repeat').onclick = () => work('Rechecking setup…', showReview);
$('open').onclick = () => work('Verifying the full report…', async () => { await api('open'); });
