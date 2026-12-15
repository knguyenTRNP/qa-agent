#!/usr/bin/env node
import { askModel } from '../tools/qa/model.mjs';

// JSON on stdin keeps documents out of the process command line.
try {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 4 * 1024 * 1024) throw new Error('Input too large');
    chunks.push(chunk);
  }
  const packet = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const answer = await askModel(packet);
  process.stdout.write(JSON.stringify(answer));
} catch {
  process.stderr.write('Model request failed. Check the adapter settings, input size and endpoint.\n');
  process.exitCode = 2;
}
