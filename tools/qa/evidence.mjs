import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { escapeHtml } from './privacy.mjs';

function xml(value) {
  return escapeHtml(String(value).replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, ''));
}

// One case per configured check. Incomplete work is a CI error, never a skipped green gate.
export function junit(result) {
  const rows = result.checks.length ? result.checks : [{ id: 'no-checks', status: 'incomplete', reason: 'No checks executed' }];
  const failed = rows.filter(c => c.status === 'failed').length;
  const errors = rows.filter(c => !['passed', 'failed'].includes(c.status)).length;
  const cases = rows.map(c => {
    const type = c.status === 'failed' ? 'failure' : 'error';
    const details = c.status === 'passed' ? '' : `<${type} type="${xml(c.status)}" message="${xml(c.reason)}"/>`;
    return `  <testcase classname="qa-agent" name="${xml(c.id)}" time="${(c.durationMs ?? 0) / 1000}">${details}</testcase>`;
  });
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="qa-agent" tests="${rows.length}" failures="${failed}" errors="${errors}" time="${result.durationMs / 1000}">`,
    ...cases, '</testsuite>', ''].join('\n');
}

async function inventory(root) {
  const files = {};
  for (const folder of ['', 'evidence']) {
    const dir = path.join(root, folder);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!folder && entry.name === 'evidence' && entry.isDirectory()) continue;
      if (!entry.isFile()) throw new Error('Unexpected directory or link in run artifacts');
      if (!folder && entry.name === 'manifest.json') continue;
      const name = folder ? folder + '/' + entry.name : entry.name;
      if (!/^[a-z0-9][a-z0-9./-]*$/.test(name)) throw new Error('Invalid artifact name');
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(path.join(dir, entry.name))) hash.update(chunk);
      files[name] = hash.digest('hex');
    }
  }
  return files;
}

export async function writeManifest(directory) {
  const files = await inventory(directory);
  await fs.writeFile(path.join(directory, 'manifest.json'), JSON.stringify({ version: 1, files }, null, 2) + '\n', { flag: 'wx' });
}

export async function verifyManifest(directory) {
  const filename = path.join(directory, 'manifest.json');
  const stat = await fs.lstat(filename);
  if (!stat.isFile() || stat.size > 65536) throw new Error('Invalid run manifest');
  const actual = await inventory(directory);
  const { version, files } = JSON.parse(await fs.readFile(filename, 'utf8'));
  const mandatory = ['result.json', 'plan.json', 'report.html', 'junit.xml', 'agent-handoff.md', 'minimal.log', 'verbose.log'];
  if (version !== 1 || !files || mandatory.some(name => !actual[name]) ||
      Object.keys(files).length !== Object.keys(actual).length ||
      Object.keys(actual).some(name => files[name] !== actual[name])) throw new Error('Evidence inventory or SHA-256 mismatch');
  return Object.keys(actual).length;
}
