import path from 'node:path';

const extensions = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx'];
export const sourceFile = file => extensions.includes(path.extname(file)) || file.endsWith('.py');
export const testFile = file => file.endsWith('.py')
  ? /(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/.test(file)
  : sourceFile(file) && /(?:[._-](?:test|spec)|(?:^|\/)test(?:-[^/]+)?)\.[cm]?[jt]sx?$/.test(file);

// Follow literal imports only. Never import or evaluate code from the application.
function javascript(file, text, files, link, uncertain) {
  const from = path.posix.dirname(file);
  for (const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire(?:\.resolve)?\s*\(\s*)["']([^"'\r\n]+)["']/g)) {
    const name = match[1];
    if (!name.startsWith('.')) {
      if (/^(?:@\/|#|~|\/)/.test(name)) uncertain.add(file);
      continue;
    }
    const base = path.posix.join(from, name);
    const choices = [base, ...extensions.flatMap(ext => [base + ext, base + '/index' + ext])];
    // TypeScript projects often spell the emitted JavaScript extension in their imports.
    if (/\.[cm]?js$/.test(base)) choices.push(base.replace(/js$/, 'ts'), base.replace(/js$/, 'tsx'));
    const found = choices.filter(candidate => files.has(candidate));
    if (!found.length) uncertain.add(file);
    found.forEach(dep => link(dep, file));
  }
  if (/\b(?:import|require(?:\.resolve)?)\s*\((?!\s*["'][^"'\r\n]+["']\s*\))|\bimport\.meta\.glob\b/.test(text))
    uncertain.add(file);
}

function python(file, text, files, link, uncertain) {
  function resolve(name) {
    const dots = name.match(/^\.+/)?.[0].length ?? 0;
    const mod = name.slice(dots).replaceAll('.', '/');
    const paths = dots ? [path.posix.join(path.posix.dirname(file), '../'.repeat(dots - 1), mod)] : [mod, 'src/' + mod];
    for (const base of paths) {
      const parts = base.split('/');
      for (let i = 1; i <= parts.length; i++) {
        const prefix = parts.slice(0, i).join('/');
        for (const candidate of [prefix + '.py', prefix + '/__init__.py'])
          if (files.has(candidate)) link(candidate, file);
      }
    }
  }
  for (const m of text.matchAll(/^[ \t]*(?:from\s+([\w.]+)\s+)?import\s+([^#\n;]+)/gm)) {
    if (m[1]) resolve(m[1]);
    if (m[2].includes('(')) uncertain.add(file);
    for (const part of m[2].split(',')) {
      const name = part.trim().split(/\s+/)[0];
      if (name && name !== '*') resolve(m[1] ? m[1] + (m[1].endsWith('.') ? '' : '.') + name : name);
    }
  }
  if (/\b(?:import_module|__import__)\s*\(/.test(text)) uncertain.add(file);
}

export function traceTests(modules, files, changed, candidates) {
  const reverse = new Map(), uncertain = new Set();
  let edges = 0;
  function link(dep, file) {
    if (++edges > 100000) throw new Error('Too many imports');
    if (!reverse.has(dep)) reverse.set(dep, new Set());
    reverse.get(dep).add(file);
  }
  for (const [file, text] of modules) {
    if (file.endsWith('.py')) python(file, text, files, link, uncertain);
    else javascript(file, text, files, link, uncertain);
  }
  const tests = new Set([...modules.keys()].filter(testFile).concat(candidates));
  const affected = new Map();
  let visited = 0;
  // Breadth first for a shortest explanation per change, even with cycles and re-exports.
  for (const change of changed) {
    const parents = new Map([[change, null]]);
    for (const [node] of parents) {
      if (++visited > 250000) throw new Error('Graph traversal limit');
      if (tests.has(node)) {
        const chain = [];
        for (let key = node; key; key = parents.get(key)) chain.push(key);
        if (chain.length > 100 || affected.size >= 3000) throw new Error('Explanation limit');
        chain.reverse();
        if (!affected.has(node)) affected.set(node, { file: node, changes: [], chain });
        const entry = affected.get(node);
        if (chain.length < entry.chain.length) entry.chain = chain;
        entry.changes.push(change);
      }
      for (const importer of reverse.get(node) ?? [])
        if (!parents.has(importer)) parents.set(importer, node);
    }
  }
  return { tests: [...affected.values()].sort((a, b) => a.chain.length - b.chain.length || a.file.localeCompare(b.file)),
    uncertain: [...uncertain].sort() };
}
