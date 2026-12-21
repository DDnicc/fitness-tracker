// Runs every e2e script one after another and prints a summary.
// Usage: npm run test:e2e            (all)
//        npm run test:e2e -- jsdom   (only the jsdom suites; or: browser)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const groups = process.argv[2] ? [process.argv[2]] : ['jsdom', 'browser'];
const results = [];

for (const group of groups) {
  for (const file of fs.readdirSync(path.join(here, group)).filter((f) => f.endsWith('.mjs')).sort()) {
    const name = `${group}/${file}`;
    console.log(`\n=== ${name}`);
    const r = spawnSync(process.execPath, [path.join(here, group, file)], { stdio: 'inherit' });
    results.push([name, r.status === 0]);
  }
}

console.log('\n=== Summary');
for (const [name, pass] of results) console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`);
const failed = results.filter(([, pass]) => !pass).length;
console.log(failed ? `\n${failed} of ${results.length} scripts failed` : `\nAll ${results.length} scripts passed`);
process.exit(failed ? 1 : 0);
