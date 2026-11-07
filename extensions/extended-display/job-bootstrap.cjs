// Fixed inert driver. The recorded worker keeps its native birth when replaced by the approved executable.
const { fork } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
if (!process.send || typeof process.execve !== 'function') throw new Error('Owned jobs require Node execve and their private owner channel.');
let released = false;
const send = value => process.send(value, error => {
  if (error) {
    if (released) process.exit(1);
    else process.stderr.write(`Owned job IPC send failed: ${String(error.message)}\n`, () => process.exit(1));
  }
});
process.on('disconnect', () => process.exit(1));
if (process.argv[2] === 'worker') {
  send({ type: 'worker-ready' });
  process.once('message', message => {
    if (message?.type !== 'run') { send({ type: 'error', error: 'Invalid worker release' }); return; }
    const target = message.target; released = true;
    try { process.execve(target.executable, [target.executable, ...target.args], target.env); }
    catch (error) { send({ type: 'error', error: String(error.message) }); }
  });
} else {
  const worker = fork(__filename, ['worker'], { execArgv: [], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  let ready = false;
  worker.on('message', message => {
    if (message?.type === 'worker-ready' && !ready) {
      ready = true;
      send({ type: 'prepared', workerPid: worker.pid, bootstrapRevision: createHash('sha256').update(readFileSync(__filename)).digest('hex') });
    } else if (released && message?.type === 'error') send(message);
    else send({ type: 'error', error: 'Invalid inert worker message' });
  });
  worker.once('error', error => send({ type: 'error', error: String(error.message) }));
  worker.once('exit', (code, signal) => send(released ? { type: 'result', code, signal } : { type: 'error', error: 'Inert worker exited before release' }));
  process.once('message', message => {
    if (!ready || released || message?.type !== 'run') { send({ type: 'error', error: 'Invalid owned job release' }); return; }
    released = true;
    worker.send(message, error => { if (error) send({ type: 'error', error: String(error.message) }); });
  });
}
