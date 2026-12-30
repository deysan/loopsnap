// A small `pnpm dev` for the tests of check-dev.mjs: starts one process per app and ends with them.
//   node fake-dev.mjs '<JSON list of apps>'
// An app: { name, port?, mode?, text? }. Modes:
//   ok        says ready, answers, ends at SIGINT
//   silent    never says ready
//   hang      takes connections, but never answers
//   deaf      ignores SIGINT
//   stubborn  ignores SIGINT and SIGTERM
//   crash     ends at once
//   detach    at SIGINT leaves a process with a session of its own behind, as Next.js does
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const [first = '[]', role] = process.argv.slice(2);
const input = JSON.parse(first);

if (role === 'app') runApp(input);
else {
  // SIGINT goes to the whole group, so the apps get it too, and this process waits for them.
  process.on('SIGINT', () => {});
  for (const app of input) {
    const child = spawn(process.execPath, [SELF, JSON.stringify(app), 'app'], { stdio: 'inherit' });
    if (app.mode === 'crash') child.on('exit', () => process.exit(3));
  }
}

/** @param {{ name: string, port?: number, mode?: string, text?: string }} app */
function runApp({ name, port, mode = 'ok', text = 'hello' }) {
  if (mode === 'crash') process.exit(3);
  const ignore = () => {};
  process.on('SIGINT', () => {
    if (mode === 'deaf' || mode === 'stubborn') return;
    if (mode === 'detach') {
      const args = ['-e', 'setInterval(() => {}, 1000)', 'left-behind'];
      spawn(process.execPath, args, { detached: true, stdio: 'ignore' }).unref();
    }
    process.exit(0);
  });
  if (mode === 'stubborn') process.on('SIGTERM', ignore);
  const ready = () => {
    if (mode !== 'silent') process.stdout.write(`\u001B[32m${name}:dev:\u001B[0m Ready\n`);
  };
  if (port === undefined) {
    setInterval(ignore, 1000);
    ready();
    return;
  }
  // /env shows what the app got, so that a test can read it.
  createServer((request, response) => {
    if (mode === 'hang') return;
    response.end(request.url === '/env' ? JSON.stringify(process.env) : text);
  }).listen(port, ready);
}
