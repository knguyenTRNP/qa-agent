import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { childEnvironment } from './policy.mjs';
import { sourceFile, testFile, traceTests } from './impact-graph.mjs';

const execute = promisify(execFile);
const globalFile = /(?:^|\/)(?:\.github\/|\.git[^/]*$|\.env(?:\.|$)|\.npmrc$|package(?:-lock)?\.json$|npm-shrinkwrap\.json$|[^/]*\.lockb?$|pnpm-(?:workspace|lock)\.yaml$|(?:qa|[^/]+)\.config\.[^/]+$|[jt]sconfig[^/]*\.json$|pyproject\.toml$|requirements[^/]*\.txt$|pytest\.ini$|conftest\.py$|setup\.(?:py|cfg)$|tox\.ini$|pom\.xml$|build\.gradle|go\.(?:mod|sum)$|Cargo\.toml$|(?:global[-.]?)?(?:setup|teardown|fixtures?)(?:\.|\/)|(?:migrations|shared|config)\/)/i;
const simplePath = /^[a-zA-Z0-9_./-]+$/;
const match = (name, patterns) => patterns.some(pattern => path.posix.matchesGlob(name, pattern));

async function git(root, ...args) {
  const { stdout } = await execute('git', ['-c', 'core.fsmonitor=false', '--no-pager', ...args], {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024,
    env: { ...childEnvironment(process.env), GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' },
  });
  return stdout;
}

function names(output) {
  if (output && !output.endsWith('\0')) throw new Error('Incomplete Git output');
  const files = output.split('\0').filter(Boolean);
  if (files.some(file => /[\x00-\x1f\x7f\ufffd\\]/.test(file) || path.isAbsolute(file) || file.split('/').includes('..')))
    throw new Error('Unsupported Git path');
  return files;
}

async function changes(root, base, head) {
  const sha = (await git(root, 'rev-parse', '--verify', '--end-of-options', base + '^{commit}')).trim();
  if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new Error('Invalid revision');
  const baseline = (await git(root, 'merge-base', sha, head)).trim();
  if (!/^[0-9a-f]{40,64}$/.test(baseline)) throw new Error('Missing comparison history');
  const tracked = names(await git(root, 'diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--relative',
    '--name-only', '-z', baseline, '--', '.'));
  const untracked = names(await git(root, 'ls-files', '--others', '--exclude-standard', '-z', '--', '.'))
    .filter(file => !/^qa-results\/[0-9T:Z.-]+-[0-9a-f]{8}\//.test(file));
  return { baseline, changed: [...new Set([...tracked, ...untracked])].sort(), untracked };
}

// Keep selection bounded. A partial graph is never used to exclude a test.
async function inventory(root, files, changed) {
  const modules = new Map();
  const hash = createHash('sha256');
  let bytes = 0;
  const inputs = [...new Set([...files].filter(sourceFile).concat(changed))].sort();
  if (inputs.length > 6000) throw new Error('Source count limit');
  for (const file of inputs) {
    const disk = path.join(root, file);
    const stat = await fs.lstat(disk);
    bytes += stat.size;
    if (!stat.isFile() || stat.size > 1024 * 1024 || bytes > 32 * 1024 * 1024 ||
        path.relative(root, await fs.realpath(disk)).split(path.sep).join('/') !== file)
      throw new Error('Unsafe or large input');
    const content = await fs.readFile(disk);
    hash.update(JSON.stringify([file, content.length])).update(content);
    if (sourceFile(file)) modules.set(file, content.toString('utf8'));
  }
  return { modules, fingerprint: hash.digest('hex') };
}

// Only narrow known argument shapes. Never expand a configured test scope or pass an arbitrary
// repository filename to a shell. Keep custom reporters, hooks and unknown runners intact.
function fileScope(check, project, files) {
  const [exe, ...args] = check.command;
  const python = args[0] === '-m' && args[1] === 'pytest' && /^python(?:3(?:\.\d+)?)?(?:\.exe)?$/i.test(path.basename(exe));
  if (python || exe === 'pytest') {
    const start = python ? 2 : 0;
    const flags = args.slice(start).filter(arg => arg.startsWith('-'));
    const targets = args.slice(start).filter(arg => !arg.startsWith('-'));
    if (!flags.every(arg => arg === '-q' || arg.startsWith('--junitxml=')) ||
        !targets.every(file => simplePath.test(file) && file.endsWith('.py') && files.has(file))) return;
    // For pytest discovery, leave collection and testpaths alone. Exclude only known unrelated files.
    if (!targets.length) {
      const tests = [...files].filter(file => file.endsWith('.py') && testFile(file));
      if (!tests.length || !tests.every(file => simplePath.test(file))) return;
      return { prefix: check.command, files: tests, deselect: true };
    }
    return { prefix: [exe, ...args.slice(0, start), ...flags], files: targets };
  }
  let prefix, patterns, declaredScript;
  if (exe === 'npm' && args.join(' ') === 'run test' && args.length === 2) {
    const script = project.checks.find(item => item.command.join(' ') === 'npm run test')?.declaredScript;
    if (!/^node\s+--test(?:\s+--test-reporter=tap)?$/.test(script ?? '')) return;
    declaredScript = script;
    prefix = [...check.command, '--'];
    patterns = [];
  } else if (exe === 'node' && args[0] === '--test') {
    const flags = args.filter(arg => arg.startsWith('-'));
    if (!flags.every(arg => ['--test', '--test-reporter=tap', '--test-isolation=none'].includes(arg))) return;
    prefix = [exe, ...flags];
    patterns = args.filter(arg => !arg.startsWith('-')).map(arg => arg.replace(/^\.\//, ''));
    if (patterns.some(p => !/^[a-zA-Z0-9_.*?/-]+$/.test(p) || p.split('/').includes('..') || !/\.[cm]?[jt]s$/.test(p))) return;
  } else return;
  const entries = [...files];
  // A missing glob may be a real failure. Do not hide it by dropping that argument.
  if (patterns.some(p => !entries.some(file => match(file, [p])))) return;
  const targets = entries.filter(file => patterns.length ? match(file, patterns) :
    /(?:^|\/)(?:test\/.*|test|test-[^/]+|[^/]+[._-]test)\.[cm]?[jt]s$/.test(file));
  if (!targets.length || targets.some(file => !simplePath.test(file) || file.startsWith('-') || !sourceFile(file))) return;
  return { prefix, files: targets, declaredScript };
}

function select(checks, scopes, impact) {
  const hits = new Map(impact.affectedTests.map(test => [test.file, test]));
  const covered = new Set();
  const selected = [], omitted = [], narrowed = [];
  for (const check of checks) {
    const scope = scopes.get(check.id);
    const relevant = scope?.files.filter(file => hits.has(file)) ?? [];
    for (const file of relevant) for (const change of hits.get(file).changes) covered.add(change);
    if (check.impactPaths) {
      const matches = impact.changed.filter(file => match(file, check.impactPaths));
      for (const file of matches) covered.add(file);
      impact.pathMatches.push({ check: check.id, changes: matches });
      if (!matches.length && !relevant.length) { omitted.push(check.id); continue; }
    } else if (scope && !relevant.length && !scope.deselect) {
      omitted.push(check.id);
      continue;
    } else if (scope && relevant.length && relevant.length < scope.files.length) {
      const args = scope.deselect
        ? scope.files.filter(file => !hits.has(file)).map(file => '--deselect=' + file + '::')
        : relevant.map(file => './' + file);
      const command = [...scope.prefix, ...args];
      if (command.join(' ').length < 7000) {
        selected.push({ ...check, command, ...(scope.declaredScript ? { declaredScript: scope.declaredScript } : {}) });
        narrowed.push({ check: check.id, selected: relevant, total: scope.files.length });
        continue;
      }
    }
    selected.push(check);
  }
  impact.unmapped = impact.changed.filter(file => !covered.has(file));
  if (impact.unmapped.length) impact.reasons.push('Some changes have no reliable link to a runnable check.');
  if (!selected.length) impact.reasons.push('No safe nonempty subset was found.');
  if (!omitted.length && !narrowed.length) impact.reasons.push('No configured check can be safely reduced.');
  if (impact.reasons.length) return checks;
  Object.assign(impact, { mode: 'targeted', omittedChecks: omitted, narrowed });
  return selected;
}

export async function analyzeImpact(plan, base = 'HEAD') {
  if (typeof base !== 'string' || !base || base.length > 256 || base.startsWith('-') || /[\s\x00-\x1f]/.test(base))
    throw new Error('Supply a valid Git revision for --base');
  const { project, checks } = plan;
  const impact = { version: 1, mode: 'full', base, head: project.commit, baseline: null, changed: [], affectedTests: [],
    reasons: [], unmapped: [], pathMatches: [], selectedChecks: checks.map(c => c.id), omittedChecks: [], narrowed: [] };
  const full = reason => { impact.reasons.push(reason); return { impact, checks }; };
  if (!project.commit || !project.gitRoot) return full('A Git checkout with a known commit is required.');
  if (path.resolve(project.gitRoot) !== project.root) return full('Run from the repository root to include cross-project changes.');
  if (plan.policy) impact.reasons.push('The active policy requires every configured check.');
  let untracked;
  try {
    const diff = await changes(project.root, base, project.commit);
    impact.baseline = diff.baseline;
    impact.changed = diff.changed;
    untracked = diff.untracked;
  } catch { return full('Could not compare the base and HEAD. Check the revision and fetch complete history.'); }
  if (!impact.changed.length) return full('No changed paths were found.');
  if (impact.changed.length > 300) {
    impact.totalChanged = impact.changed.length;
    impact.changed = impact.changed.slice(0, 300);
    return full('More than 300 changed paths. The list is truncated.');
  }
  const shared = impact.changed.filter(file => globalFile.test(file) || path.join(project.root, file) === plan.configPath);
  if (shared.length) impact.reasons.push('Shared input or configuration changed: ' + shared.slice(0, 5).join(', '));
  try {
    const tracked = names(await git(project.root, 'ls-files', '-z', '--cached', '--', '.'));
    const files = new Set([...tracked, ...untracked].sort());
    if (impact.changed.some(file => !files.has(file))) return full('A file was deleted or renamed. Its previous dependents may still matter.');
    const { modules, fingerprint } = await inventory(project.root, files, impact.changed);
    impact.fingerprint = fingerprint;
    const scopes = new Map(checks.map(c => [c.id, fileScope(c, project, files)]));
    const graph = traceTests(modules, files, impact.changed, [...scopes.values()].flatMap(scope => scope?.files ?? []));
    impact.affectedTests = graph.tests;
    const auto = checks.filter(c => !c.impactPaths).map(c => scopes.get(c.id)).filter(Boolean);
    const languages = new Set(auto.flatMap(scope => scope.files.map(file => file.endsWith('.py'))));
    const uncertain = graph.uncertain.filter(file => languages.has(file.endsWith('.py')));
    if (uncertain.length)
      impact.reasons.push('Dynamic or unresolved imports prevent automatic narrowing: ' + uncertain.slice(0, 4).join(', '));
    const chosen = select(checks, scopes, impact);
    impact.selectedChecks = chosen.map(c => c.id);
    return { impact, checks: chosen };
  } catch { return full('Could not build a complete dependency graph. Check for deleted files, links or scan limits.'); }
}

export function describeImpact(impact) {
  const lines = ['Test impact analysis (' + impact.mode + ')',
    'Base ' + impact.base + ' · merge base ' + (impact.baseline ?? 'unknown') + ' · HEAD ' + (impact.head ?? 'unknown'),
    'Changes: ' + (impact.changed.join(', ') || 'none detected'),
    'Checks: ' + (impact.selectedChecks.join(', ') || 'none configured')];
  for (const item of impact.affectedTests) {
    const others = item.changes.filter(file => file !== item.chain[0]);
    lines.push('  ' + item.chain.join(' -> ') + (others.length ? ' (also affected by ' + others.join(', ') + ')' : ''));
  }
  for (const item of impact.pathMatches) if (item.changes.length) lines.push('  ' + item.check + ' matches ' + item.changes.join(', '));
  for (const item of impact.narrowed) lines.push('  ' + item.check + ' selects ' + item.selected.length + '/' + item.total + ' files');
  if (impact.omittedChecks.length) lines.push('Omitted checks: ' + impact.omittedChecks.join(', '));
  if (impact.unmapped.length) lines.push('Unmapped: ' + impact.unmapped.join(', '));
  lines.push(...impact.reasons, 'Static matches do not establish behavioral coverage.');
  return lines.join('\n');
}
