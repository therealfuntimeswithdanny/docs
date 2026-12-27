// Runs the browser tests: `npm run test:browser`, or some of them with
// `npm run test:browser -- row blanks`. Each file has its own pretend PDS, so a
// few run at once. More than that slows the pages down until they time out.
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

const AT_ONCE = 3;
const all = (await readdir(import.meta.dirname))
  .filter((file) => file.endsWith('.mjs') && !['index.mjs', 'harness.mjs'].includes(file) && !file.endsWith('-setup.mjs'))
  .map((file) => file.slice(0, -4));
const asked = process.argv.slice(2);
const unknown = asked.filter((name) => !all.includes(name));
if (unknown.length) {
  console.error(`No such test: ${unknown.join(', ')}. There are: ${all.join(', ')}`);
  process.exit(1);
}

const waiting = asked.length ? asked : all;
const failed = [];
const run = (name) =>
  new Promise((resolve) => {
    let output = '';
    const child = spawn(process.execPath, [join(import.meta.dirname, `${name}.mjs`)]);
    child.stdout.on('data', (data) => {
      output += data;
    });
    child.stderr.on('data', (data) => {
      output += data;
    });
    child.on('close', (code) => {
      const passed = output.match(/^ok /gm)?.length ?? 0;
      console.log(`${code ? 'FAIL' : 'ok  '} ${name} (${passed} passed)`);
      if (code) {
        failed.push(name);
        console.log(
          output
            .split('\n')
            .filter((line) => !line.startsWith('ok '))
            .join('\n'),
        );
      }
      resolve();
    });
  });
const worker = async () => {
  while (waiting.length) await run(waiting.shift());
};
await Promise.all(Array.from({ length: AT_ONCE }, worker));
console.log(failed.length ? `Failed: ${failed.join(', ')}` : 'All passed');
process.exitCode = failed.length ? 1 : 0;
