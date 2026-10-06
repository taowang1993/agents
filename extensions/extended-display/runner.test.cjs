const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

// Mock only OS observations/signals; exercise the actual ownership and stop APIs.
function loadRunner(rows, kill = () => {}) {
  const childProcess = {
    execFileSync(_file, args) {
      const command = args.includes('pid=,ppid=,pgid=,lstart=,command=');
      return rows().map(p => `${p.pid} ${p.parent} ${p.group} ${p.born}${command ? ' ' + p.command : ''}`).join('\n');
    },
  };
  const module = { exports: {} };
  runInNewContext(readFileSync(join(__dirname, 'runner.cjs'), 'utf8'), {
    module, __dirname, require: name => name === 'node:child_process' ? childProcess : require(name),
    process: { ...process, kill }, setInterval, clearInterval,
    setTimeout: fn => setImmediate(fn), clearTimeout: clearImmediate,
  });
  return module.exports;
}
const born = 'Tue Oct  6 22:00:00 2026';

test('stopping still owns a process after exec changes its command', async () => {
  let rows = [{ pid: 42001, parent: 1, group: 42001, born, command: '/usr/bin/sandbox-exec' }];
  const signals = [];
  const { remember, stopRun } = loadRunner(() => rows, (pid, signal) => {
    signals.push([pid, signal]); rows = rows.filter(p => p.pid !== pid);
  });
  const run = { id: 'exec-regression', child: { pid: 42001 }, owned: new Map() };
  remember(run);
  rows[0].command = '/usr/local/bin/node bounded-worker.cjs';
  const result = await stopRun(run);
  assert.equal(signals.some(([pid]) => pid === 42001), true, 'the original live process must actually be signalled');
  assert.equal(rows.length, 0, 'cleanup cannot claim success while its exec-replaced root remains');
  assert.equal(result.stopped, true);
});

test('stopping does not adopt a reused root PID and its new process group', async () => {
  let rows = [{ pid: 42001, parent: 1, group: 42001, born, command: 'old worker' }];
  const signals = [];
  const { remember, stopRun } = loadRunner(() => rows, (pid, signal) => {
    signals.push([pid, signal]); rows = rows.filter(p => p.pid !== pid);
  });
  const run = { child: { pid: 42001 }, owned: new Map() };
  remember(run);
  rows = [
    { pid: 42001, parent: 1, group: 42001, born: 'Tue Oct  6 22:01:00 2026', command: 'unrelated user app' },
    { pid: 42002, parent: 42001, group: 42001, born: 'Tue Oct  6 22:01:01 2026', command: 'user helper' },
  ];
  await stopRun(run);
  assert.equal(signals.length, 0, 'reused identities and their new group are not ours');
  assert.equal(rows.length, 2, 'unrelated processes must remain untouched');
});

test('a reused recorded parent cannot confer ownership on unrelated descendants', async () => {
  let rows = [
    { pid: 42001, parent: 1, group: 42001, born, command: 'old worker' },
    { pid: 42002, parent: 42001, group: 42002, born, command: 'old detached child' },
  ];
  const signals = [];
  const { remember, stopRun } = loadRunner(() => rows, (pid, signal) => {
    signals.push([pid, signal]); rows = rows.filter(p => p.pid !== pid);
  });
  const run = { child: { pid: 42001 }, owned: new Map() };
  remember(run);
  rows = [
    { pid: 42002, parent: 1, group: 42002, born: 'Tue Oct  6 22:01:00 2026', command: 'unrelated user app' },
    { pid: 42003, parent: 42002, group: 42002, born: 'Tue Oct  6 22:01:01 2026', command: 'user helper' },
  ];
  await stopRun(run);
  assert.equal(signals.length, 0, 'only currently matching parents may confer ownership');
  assert.equal(rows.length, 2);
});

test('cleanup follows surviving group members and recorded reparented descendants', async () => {
  let rows = [
    { pid: 42001, parent: 1, group: 42001, born, command: 'root' },
    { pid: 42002, parent: 42001, group: 42002, born, command: 'detached child' },
  ];
  const signals = [];
  const { remember, stopRun } = loadRunner(() => rows, (pid, signal) => {
    signals.push([pid, signal]); rows = rows.filter(p => p.pid !== pid);
  });
  const run = { child: { pid: 42001 }, owned: new Map() };
  remember(run);
  rows = [
    { pid: 42002, parent: 1, group: 42002, born, command: 'reparented child' },
    { pid: 42003, parent: 1, group: 42001, born, command: 'surviving original group' },
  ];
  const result = await stopRun(run);
  assert.equal(rows.length, 0);
  assert.deepEqual(signals.map(([pid]) => pid).sort(), [42002, 42003]);
  assert.equal(result.remaining.length, 0);
});

test('unconfirmed cleanup is an error, and concurrent stop requests are idempotent', async () => {
  const rows = [{ pid: 42001, parent: 1, group: 42001, born, command: 'unkillable fixture' }];
  const signals = [];
  const { remember, stopRun } = loadRunner(() => rows, (pid, signal) => { signals.push([pid, signal]); });
  const run = { child: { pid: 42001 }, owned: new Map() };
  remember(run);
  const results = await Promise.allSettled([stopRun(run), stopRun(run)]);
  assert.equal(results.every(result => result.status === 'rejected' && /Owned processes remain/.test(result.reason.message)), true);
  assert.deepEqual(signals, [[42001, 'SIGTERM'], [42001, 'SIGKILL']]);
});
