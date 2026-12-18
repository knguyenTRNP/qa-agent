#!/usr/bin/env node
import { buildPrompt, catalog } from '../tools/qa/prompt.mjs';
import { askModel } from '../tools/qa/model.mjs';
import { verifyManifest } from '../tools/qa/evidence.mjs';
import { describeImpact } from '../tools/qa/impact.mjs';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { initialize, makePlan, runPlan } from '../tools/qa/run.mjs';
import { sanitized, secretValues, redactText, planSecrets } from '../tools/qa/privacy.mjs';

const help = `QA Agent: bounded checks, skill routing, and evidence reports

Usage:
  node scripts/qa.mjs list
  node scripts/qa.mjs prompt --goal TEXT [--skill NAME[,NAME]] [--json]
  node scripts/qa.mjs ask --goal TEXT [--skill NAME[,NAME]] [--json]
  node scripts/qa.mjs verify --run-dir PATH
  node scripts/qa.mjs impact [--project PATH] [--base REF] [--json]
  node scripts/qa.mjs plan [--project PATH] [--goal TEXT]
  node scripts/qa.mjs run [--project PATH] [--config PATH] [--goal TEXT]
  node scripts/qa.mjs run --url URL --ready-selector SELECTOR [--expected-url URL]
  node scripts/qa.mjs init [--project PATH] [--wire-agent]

Options:
  --impact             Select impacted checks for plan or run (full suite by default)
  --base REF           Compare to the merge base with this revision (implies --impact)
  --project PATH       Project directory (default: current directory)
  --config PATH        QA config, relative to project or absolute
  --goal TEXT          User goal for routing; does not authorize extra commands
  --url URL            HTTP(S) application target; also passed as BASE_URL
  --ready-selector CSS Application-owned visible ready state for browser checks
  --expected-url URL   Exact post-navigation URL (default: --url)
  --output PATH        Parent directory for a unique run folder
  --verbose            Print the redacted command log after the run
  --wire-agent         Explicitly add/update a bounded project AGENTS.md workflow
  --skill NAMES        One to three comma-separated skills for prompt or ask
  --max-chars N        Budget for model input, 2000..200000 (default 48000)
  --json               Machine-readable list, prompt or model response
  --policy FILE        Operator-approved config digest, environment and evidence minimum
  --pass-env NAMES     Extra comma-separated environment variables for project tests
  --help               Show this help

plan writes nothing and executes no tests. run discovers package.json scripts.test
when checks are not configured. It never installs tools, starts your app, or deploys.
init preserves an existing qa.config.json. --wire-agent changes only that project's
AGENTS.md. Run reports: report.html, result.json, plan.json, agent-handoff.md,
minimal.log, verbose.log, and per-command evidence.

Exit codes: 0 = observed configured checks passed; 1 = failure; 2 = blocked/incomplete.
Only ask contacts an operator-configured model. Model output cannot determine a verdict.
`;

export function parseArgs(argv) {
  const args = [...argv];
  const command = args[0] && !args[0].startsWith('-') ? args.shift() : 'plan';
  if (!['run', 'plan', 'impact', 'init', 'list', 'prompt', 'ask', 'verify'].includes(command)) throw new Error(`Unknown command: ${command}`);
  const options = {};
  const valued = new Map([['--project', 'project'], ['--config', 'config'], ['--goal', 'goal'], ['--url', 'url'], ['--ready-selector', 'readySelector'], ['--expected-url', 'expectedUrl'], ['--output', 'output'], ['--run-dir', 'runDir'], ['--skill', 'skill'], ['--max-chars', 'maxChars'], ['--policy', 'policy'], ['--pass-env', 'passEnv']]);
  const flags = new Map([['--json', 'json'], ['--verbose', 'verbose'], ['--wire-agent', 'wireAgent'], ['--help', 'help']]);
  valued.set('--base', 'base');
  flags.set('--impact', 'impact');
  for (let i = 0; i < args.length; i++) {
    const name = valued.get(args[i]) ?? flags.get(args[i]);
    if (!name) throw new Error(`Unknown option: ${args[i]}`);
    if (options[name] !== undefined) throw new Error(`Option repeated: ${args[i]}`);
    if (flags.has(args[i])) options[name] = true;
    else { if (i + 1 >= args.length || args[i + 1].startsWith('--')) throw new Error(`Missing value for ${args[i]}`); options[name] = args[++i]; }
  }
  if (options.wireAgent && command !== 'init') throw new Error('--wire-agent is only valid with init');
  if (command === 'init' && options.config) throw new Error('init writes qa.config.json; --config is only valid for plan or run');
  const common = ['project', 'goal', 'url', 'readySelector', 'expectedUrl'];
  const plan = [...common, 'config', 'policy', 'passEnv', 'impact', 'base'];
  const model = ['goal', 'project', 'skill', 'maxChars', 'json'];
  const allowed = { plan, impact: [...plan, 'json'], run: [...plan, 'output', 'verbose'], init: [...common, 'wireAgent'],
    list: ['json'], prompt: model, ask: model, verify: ['runDir'] };
  for (const key of Object.keys(options)) if (key !== 'help' && !allowed[command].includes(key))
    throw new Error('Unsupported option for ' + command + ': ' + key);
  return { command, options };
}

export async function main(argv = process.argv.slice(2)) {
  try {
    const { command, options } = parseArgs(argv);
    if (options.help) { process.stdout.write(help); return 0; }
    if (command === 'verify') {
      if (!options.runDir) throw new Error('verify requires --run-dir');
      const count = await verifyManifest(options.runDir);
      process.stdout.write('Verified ' + count + ' files against manifest.json\n');
      return 0;
    }
    if (command === 'list') {
      const skills = await catalog();
      process.stdout.write((options.json ? JSON.stringify(skills) : skills.map(s => s.name + '\t' + s.category).join('\n')) + '\n');
      return 0;
    }
    if (command === 'init') {
      const result = await initialize(options);
      process.stdout.write(`${result.created ? 'Created' : 'Preserved'} ${result.config}\n${result.agentFile ? `QA workflow: ${result.agentFile}\n` : ''}`);
      return 0;
    }
    if (command === 'impact') options.impact = true;
    const plan = await makePlan(options);
    if (command === 'impact') {
      const safe = sanitized(plan, planSecrets(plan));
      process.stdout.write((options.json ? JSON.stringify({ ...safe.impact, checks: safe.checks, browserTarget: safe.url }, null, 2)
        : describeImpact(safe.impact) + (safe.url ? '\nBrowser target retained: ' + safe.url : '') + '\nPreview only. No checks ran.') + '\n');
      return 0;
    }
    if (['prompt', 'ask'].includes(command)) {
      const packet = await buildPrompt(plan, options);
      if (command === 'prompt') {
        process.stdout.write((options.json ? JSON.stringify(packet) : packet.system + '\n\n' + packet.prompt) + '\n');
      } else {
        const reply = sanitized(await askModel(packet), secretValues());
        process.stdout.write((options.json ? JSON.stringify(reply) : reply.result) + '\n');
      }
      return 0;
    }
    if (command === 'plan') {
      process.stdout.write(`${JSON.stringify(sanitized(plan, planSecrets(plan)), null, 2)}\n`);
      return 0;
    }
    const { result, directory } = await runPlan(plan, { ...options, onLog: message => process.stdout.write(`${message}\n`) });
    process.stdout.write(`Report: ${path.join(directory, 'report.html')}\nResult: ${path.join(directory, 'result.json')}\n`);
    if (options.verbose) process.stdout.write(await fs.readFile(path.join(directory, 'verbose.log'), 'utf8'));
    return result.summary.exitCode;
  } catch (error) {
    process.stderr.write(`QA blocked: ${redactText(error.message, secretValues())}\n`);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
