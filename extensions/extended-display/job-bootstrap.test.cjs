const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

// Execute the real bootstrap with fake IPC, fork and execve. No native process is launched or replaced.
function driver(role, options = {}) {
  const sent = [], releases = [], replacements = [], exits = [], stderr = [], flushes = [];
  const worker = Object.assign(new EventEmitter(), { pid: 42002, send(message, callback) { releases.push(message); callback?.(null); } });
  const native = Object.assign(new EventEmitter(), { pid: role === 'worker' ? 42002 : 42001,
    argv: ['node', 'job-bootstrap.cjs', ...(role === 'worker' ? ['worker'] : [])],
    send(message, callback) { sent.push(message); callback?.(options.sendError ?? null); }, exit(code) { exits.push(code); },
    stderr: { write(data, callback) { stderr.push(data); flushes.push(callback); return true; } },
    execve(file, args, env) { replacements.push({ file, args, env, pid: native.pid }); if (options.execError) throw new Error('exec fixture error'); },
  }, options.noExecve ? { execve: undefined } : {}, options.noChannel ? { send: undefined } : {});
  let forks = 0;
  const filename = join(__dirname, 'job-bootstrap.cjs');
  const load = () => runInNewContext(readFileSync(filename, 'utf8'), {
    process: native, __filename: filename,
    require: name => name === 'node:child_process' ? { fork(file, args, config) {
      forks++; assert.equal(file, filename); assert.equal(args[0], 'worker'); assert.equal(config.execArgv.length, 0); return worker;
    } } : require(name),
  });
  return { load, native, worker, sent, releases, replacements, exits, stderr,
    flushStderr() { flushes.shift()?.(); }, forks: () => forks };
}
const target = { executable: '/approved/node', args: ['approved.mjs'], env: { X: 'approved' } };

test('inert worker replaces itself only after release, preserving the recorded PID and exact argv/environment', () => {
  const f = driver('worker'); f.load();
  assert.equal(f.replacements.length, 0);
  assert.equal(f.forks(), 0);
  assert.equal(f.sent[0].type, 'worker-ready');
  f.native.emit('message', { type: 'run', target });
  const replaced = JSON.parse(JSON.stringify(f.replacements[0]));
  assert.equal(replaced.pid, 42002);
  assert.equal(replaced.file, target.executable);
  assert.deepEqual(replaced.args, [target.executable, ...target.args]);
  assert.deepEqual(replaced.env, target.env);
  f.native.emit('message', { type: 'run', target });
  assert.equal(f.replacements.length, 1, 'the private worker release is one-shot');
});

test('root prepares one inert worker and reports its actual exit, not a fabricated command status', () => {
  const f = driver('root'); f.load();
  assert.equal(f.forks(), 1);
  assert.equal(f.releases.length, 0);
  f.worker.emit('message', { type: 'worker-ready' });
  assert.equal(f.sent[0].type, 'prepared');
  assert.equal(f.sent[0].workerPid, 42002);
  assert.match(f.sent[0].bootstrapRevision, /^[a-f0-9]{64}$/);
  f.native.emit('message', { type: 'run', target });
  assert.equal(f.releases.length, 1);
  f.worker.emit('exit', null, 'SIGTERM');
  assert.deepEqual(JSON.parse(JSON.stringify(f.sent.at(-1))), { type: 'result', code: null, signal: 'SIGTERM' });
  f.native.emit('message', { type: 'run', target });
  assert.equal(f.releases.length, 1);
});

for (const options of [{ noExecve: true }, { noChannel: true }]) test('unsupported ownership or execve has no alternate launcher fallback', () => {
  const f = driver('root', options);
  assert.throws(f.load, /require Node execve/u);
  assert.equal(f.forks(), 0);
  assert.equal(f.replacements.length, 0);
});

test('premature release, worker exit, and invalid worker messages are failures before target execution', () => {
  const f = driver('root'); f.load();
  f.native.emit('message', { type: 'run', target });
  assert.equal(f.releases.length, 0);
  assert.equal(f.sent.at(-1).type, 'error');
  f.worker.emit('message', { type: 'result', code: 0, signal: null });
  assert.equal(f.sent.at(-1).type, 'error');
  f.worker.emit('exit', 0, null);
  assert.equal(f.sent.at(-1).type, 'error');
});

for (const role of ['root', 'worker']) test(`${role} startup IPC errors are written before the helper exits`, () => {
  const f = driver(role, { sendError: Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }) });
  f.load();
  if (role === 'root') f.worker.emit('message', { type: 'worker-ready' });
  assert.deepEqual(f.stderr, ['Owned job IPC send failed: write EPIPE\n']);
  assert.deepEqual(f.exits, [], 'the diagnostic must flush before exit');
  assert.equal(f.releases.length, 0);
  assert.equal(f.replacements.length, 0);
  assert.equal(f.sent.length, 1, 'a failed private channel is not retried');
  f.flushStderr();
  assert.deepEqual(f.exits, [1]);
});

for (const role of ['root', 'worker']) test(`${role} post-release IPC errors keep the existing exit behavior`, () => {
  const f = driver(role, { execError: true }); f.load();
  if (role === 'root') f.worker.emit('message', { type: 'worker-ready' });
  f.native.send = (message, callback) => { f.sent.push(message); callback(new Error('write EPIPE')); };
  f.native.emit('message', { type: 'run', target });
  if (role === 'root') f.worker.emit('exit', 0, null);
  assert.deepEqual(f.stderr, [], 'startup reporting must not change post-release output or exit timing');
  assert.deepEqual(f.exits, [1]);
});

test('execve errors stay errors and inert channel disconnects terminate the helper', () => {
  const f = driver('worker', { execError: true }); f.load();
  f.native.emit('message', { type: 'run', target });
  assert.equal(f.sent.at(-1).type, 'error');
  assert.match(f.sent.at(-1).error, /exec fixture error/u);
  f.native.emit('disconnect');
  assert.deepEqual(f.exits, [1]);
});
