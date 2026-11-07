const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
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

test('status verifies a live owned detached worker before work and excludes foreign process data', () => {
  const root = mkdtempSync(join(tmpdir(), 'owned-status-unit-'));
  try {
    const rows = [{ pid: 42001, parent: 30001, group: 42001, born, command: 'private root command' },
      { pid: 42099, parent: 1, group: 42099, born, command: 'private foreign command' }];
    let observations = 0;
    const { remember, statusRun, revision } = loadRunner(() => { observations++; return rows; });
    const run = { id: 'owned-status', child: { pid: 42001 }, owned: new Map(), report: join(root, 'placement.json') };
    writeFileSync(run.report, JSON.stringify({ pid: 42001, ready: true, events: [], processSnapshot: { forged: true } }));
    remember(run);
    rows.push({ pid: 42002, parent: 42001, group: 42002, born, command: 'private worker command' });
    const status = JSON.parse(JSON.stringify(statusRun(run)));
    assert.equal(observations, 2, 'status must observe the OS now, not reuse a monitor or placement snapshot');
    assert.equal(status.id, 'owned-status');
    assert.equal(status.ready, true);
    assert.deepEqual(status.processSnapshot.processes, [
      { pid: 42001, parent: 30001, group: 42001, birth: born },
      { pid: 42002, parent: 42001, group: 42002, birth: born },
    ]);
    assert.equal(status.processSnapshot.version, 1);
    assert.equal(status.processSnapshot.rootPid, 42001);
    assert.equal(status.processSnapshot.rootBirth, born);
    assert.equal(status.processSnapshot.runnerRevision, revision);
    assert.ok(Number.isFinite(Date.parse(status.processSnapshot.observedAt)));
    assert.doesNotMatch(JSON.stringify(status), /private|forged/u);
    status.processSnapshot.processes[0].birth = 'Caller Changed';
    assert.equal(statusRun(run).processSnapshot.rootBirth, born, 'returned objects cannot change recorded identities');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function statusFixture(t, rows) {
  const root = mkdtempSync(join(tmpdir(), 'owned-status-unit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const api = loadRunner(rows, () => { throw new Error('Status must never signal a process'); });
  const run = { id: 'owned-status', child: { pid: 42001 }, owned: new Map([[42001, born]]), report: join(root, 'placement.json') };
  writeFileSync(run.report, JSON.stringify({ pid: 42001, ready: true, events: [] }));
  return { api, run };
}

for (const [name, rows] of [
  ['missing root', []],
  ['reused root', [{ pid: 42001, parent: 30001, group: 42001, born: 'Tue Oct  6 22:01:00 2026' }, { pid: 42002, parent: 42001, group: 42001, born }]],
  ['changed root group', [{ pid: 42001, parent: 30001, group: 42099, born }]],
]) test(`status refuses a ${name} instead of accepting its old placement report`, t => {
  const { api, run } = statusFixture(t, () => rows);
  assert.throws(() => api.statusRun(run), /no longer live/u);
  if (name === 'reused root') assert.equal(run.owned.size, 1, 'a reused root must not confer ownership on its unrelated child');
});

for (const [name, state] of [
  ['mismatched root', { pid: 42099, ready: true }],
  ['unready root', { pid: 42001, ready: false }],
  ['nonboolean readiness', { pid: 42001, ready: 'false' }],
  ['failed', { pid: 42001, ready: true, error: 'Display Disconnected' }],
]) test(`status refuses a ${name} placement report`, t => {
  const { api, run } = statusFixture(t, () => { throw new Error('Invalid placement must not be used for a process proof'); });
  writeFileSync(run.report, JSON.stringify(state));
  assert.throws(() => api.statusRun(run), /not current or ready/u);
});

test('status refuses stopping or unobserved runs without probing or signalling', t => {
  const { api, run } = statusFixture(t, () => { throw new Error('No process observation permitted'); });
  run.stopping = Promise.resolve();
  assert.throws(() => api.statusRun(run), /stopping or stopped/u);
  delete run.stopping; run.owned.clear();
  assert.throws(() => api.statusRun(run), /birth has not been observed/u);
});

test('native observation errors cannot fall back to a positive cached placement proof', t => {
  const { api, run } = statusFixture(t, () => { throw new Error('Native observation failed'); });
  assert.throws(() => api.statusRun(run), /Native observation failed/u);
});

test('headless status verifies the current owner, root and inert worker without a GUI report', () => {
  let observations = 0;
  const rows = [
    { pid: 30001, parent: 1, group: 30001, born },
    { pid: 42001, parent: 30001, group: 42001, born },
    { pid: 42002, parent: 42001, group: 42001, born },
    { pid: 42099, parent: 1, group: 42099, born, command: 'Foreign Private Data' },
  ];
  const api = loadRunner(() => { observations++; return rows; });
  const run = { id: 'headless', child: { pid: 42001 }, owned: new Map([[42001, born]]), observations: new Map() };
  const snapshot = JSON.parse(JSON.stringify(api.snapshotRun(run, { ownerPid: 30001, workerPid: 42002 })));
  assert.equal(observations, 1, 'owner and actors must come from one fresh native observation');
  assert.deepEqual(snapshot.owner, { pid: 30001, parent: 1, group: 30001, birth: born });
  assert.equal(snapshot.rootPid, 42001);
  assert.equal(snapshot.rootBirth, born);
  assert.equal(snapshot.workerPid, 42002);
  assert.equal(snapshot.workerBirth, born);
  assert.equal(snapshot.runnerRevision, api.revision);
  assert.deepEqual(snapshot.processes, [
    { pid: 42001, parent: 30001, group: 42001, birth: born },
    { pid: 42002, parent: 42001, group: 42001, birth: born },
  ]);
  assert.doesNotMatch(JSON.stringify(snapshot), /Foreign|command|42099/u);
  assert.equal(run.observations.get(42002).parent, 42001);
  assert.equal(run.observations.get(42002).group, 42001);
});

test('headless observations preserve original and latest native parent/group after reparenting', async () => {
  let rows = [{ pid: 42001, parent: 30001, group: 42001, born }, { pid: 42002, parent: 42001, group: 42001, born }];
  const api = loadRunner(() => rows, pid => { rows = rows.filter(p => p.pid !== pid); });
  const run = { child: { pid: 42001 }, owned: new Map(), observations: new Map() };
  api.remember(run);
  rows[1].parent = 1; rows[1].group = 42002;
  api.remember(run);
  const result = await api.stopRun(run);
  const observed = result.nativeObservations.find(p => p.pid === 42002);
  assert.equal(observed.parent, 42001); assert.equal(observed.group, 42001);
  assert.equal(observed.lastParent, 1); assert.equal(observed.lastGroup, 42002);
  assert.equal(observed.birth, born);
  assert.ok(observed.lastObservedAt >= observed.firstObservedAt);
  assert.equal(result.observationsTruncated, false);
  assert.equal(rows.length, 0);
});

test('native history truncation is explicit without dropping any observed ownership identity', () => {
  const rows = Array.from({ length: 4097 }, (_, i) => ({ pid: 42001 + i, parent: i ? 42001 : 30001, group: 42001, born }));
  const api = loadRunner(() => rows);
  const run = { child: { pid: 42001 }, owned: new Map(), observations: new Map() };
  api.remember(run);
  assert.equal(run.observations.size, 4096);
  assert.equal(run.observationsTruncated, true);
  assert.equal(run.owned.size, 4097, 'bounded history must never discard known identities needed for cleanup');
});
