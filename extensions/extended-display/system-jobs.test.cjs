const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync, rmSync } = require('node:fs');
const { join, dirname } = require('node:path');
const { createHash } = require('node:crypto');
const { request } = require('node:http');
const { runInNewContext } = require('node:vm');

// Real broker, tracker and job controller; only OS creation, observation and signals are simulated.
// No build, native ownership acceptance or native cleanup demonstration is performed here.
const born = 'Sun Oct 11 06:00:00 2026';
function fixture() {
  let nextPid = 42000, leaveAlive = false, elapsed = 0, onPrepare, onRelease, onRootClose, onObservation;
  const rows = [{ pid: process.pid, parent: 1, group: process.pid, birth: born }];
  const children = new Map(), targets = [], launches = [], signals = [];
  const childProcess = {
    execFileSync() { onObservation?.(); return rows.map(p => `${p.pid} ${p.parent} ${p.group} ${p.birth}`).join('\n'); },
    execFile(_file, _args, _options, callback) { callback(null, 'fixed inspection\n', ''); },
    spawn(file, args, options) {
      const pid = ++nextPid, workerPid = ++nextPid;
      launches.push({ file, args, options });
      const child = Object.assign(new EventEmitter(), { pid, stdout: new EventEmitter(), stderr: new EventEmitter(),
        send(message, callback) {
          targets.push(message.target);
          callback?.(null);
          setImmediate(() => {
            if (onRelease) { onRelease(child); return; }
            if (message.target.args[0] === 'hang') return;
            child.stdout.emit('data', Buffer.from('job output\n'));
            child.emit('message', { type: 'result', code: 7, signal: null });
          });
        },
      });
      children.set(pid, child);
      rows.push({ pid, parent: process.pid, group: pid, birth: born }, { pid: workerPid, parent: pid, group: pid, birth: born });
      setImmediate(() => {
        if (onPrepare) { onPrepare(child); return; }
        child.emit('message', { type: 'prepared', workerPid,
          bootstrapRevision: createHash('sha256').update(readFileSync(join(__dirname, 'job-bootstrap.cjs'))).digest('hex') });
      });
      return child;
    },
  };
  const nativeProcess = { ...process, kill(pid, signal) {
    signals.push({ pid, signal });
    if (leaveAlive) return;
    const index = rows.findIndex(p => p.pid === pid);
    if (index !== -1) rows.splice(index, 1);
    const child = children.get(pid);
    if (child) { onRootClose?.(child); child.emit('close', null, signal); }
  } };
  const modules = new Map();
  function load(file) {
    if (modules.has(file)) return modules.get(file);
    const module = { exports: {} }, filename = join(__dirname, file);
    runInNewContext(readFileSync(filename, 'utf8'), {
      module, __dirname, __filename: filename, process: nativeProcess, Buffer, AbortController,
      require: name => name === 'node:child_process' ? childProcess : name === 'node:perf_hooks' ? { performance: { now: () => elapsed } }
        : ['./runner.cjs', './jobs.cjs'].includes(name) ? load(name.slice(2)) : require(name),
      setTimeout: (fn, ms) => ms === 300 ? setTimeout(fn, 0) : setTimeout(fn, ms), clearTimeout, setInterval, clearInterval,
    });
    modules.set(file, module.exports);
    return module.exports;
  }
  return { system: load('system.cjs'), rows, targets, launches, signals, children,
    failCleanup() { leaveAlive = true; }, advance(ms) { elapsed += ms; },
    prepareWith(fn) { onPrepare = fn; }, releaseWith(fn) { onRelease = fn; },
    closeWith(fn) { onRootClose = fn; }, observeWith(fn) { onObservation = fn; } };
}
function call(config, payload, token = config.token) {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: config.socket, path: '/', method: 'POST', headers: {
      authorization: `Bearer ${token}`, connection: 'close',
    } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; }); res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
    });
    req.on('error', reject); req.end(JSON.stringify(payload));
  });
}
const input = extra => ({ action: 'job-prepare', policy: '(version 1)(deny default)(allow process*)(allow file-read*)',
  executable: '/usr/bin/true', args: ['nonzero'], cwd: '/tmp', env: {}, timeoutMs: 2000, maxBuffer: 4096, ...extra });
async function setup(t) {
  const f = fixture(), broker = await f.system.startSystemBroker();
  const config = JSON.parse(readFileSync(broker.configPath, 'utf8'));
  t.after(async () => {
    await broker.close().catch(() => {});
    rmSync(dirname(broker.configPath), { recursive: true, force: true }); // No real processes in this fixture.
  });
  return { ...f, broker, config };
}

test('owned build jobs stay inert until an observed release, then retain the actual result and cleanup receipt', { timeout: 5000 }, async t => {
  const f = await setup(t);
  const prepared = await call(f.config, input());
  assert.equal(prepared.status, 200, 'the broker must expose inert owned-job preparation');
  assert.equal(prepared.body.phase, 'prepared');
  assert.equal(f.targets.length, 0, 'preparation must not execute the target');
  assert.equal(prepared.body.processSnapshot.owner.pid, process.pid);
  assert.equal(prepared.body.processSnapshot.workerBirth, born);
  assert.equal(prepared.body.processSnapshot.processes[1].parent, prepared.body.processSnapshot.rootPid);
  assert.match(prepared.body.commandDigest, /^[a-f0-9]{64}$/);
  const running = await call(f.config, { action: 'job-run', id: prepared.body.id, snapshotId: prepared.body.snapshotId });
  assert.equal(running.status, 200);
  assert.equal(f.targets.length, 1);
  assert.equal(running.body.startedAt, prepared.body.startedAt, 'release must not renew the original clock');
  const result = await call(f.config, { action: 'job-status', id: prepared.body.id });
  assert.equal(result.body.phase, 'finished');
  assert.equal(result.body.code, 7, 'the target exit is not the terminated driver exit');
  assert.equal(result.body.signal, null);
  assert.equal(Object.hasOwn(result.body, 'driverStartupExit'), false, 'cleanup is not a startup failure');
  assert.equal(result.body.stdout, 'job output\n');
  assert.equal(result.body.lifetime.ownerId, f.config.contract.id);
  assert.equal(result.body.lifetime.cleanup.stopped, true);
  assert.equal(result.body.lifetime.cleanup.remaining.length, 0);
  assert.equal(result.body.lifetime.cleanup.nativeObservations.length, 2);
  assert.equal(f.rows.length, 1, 'only the fake owner may remain');
  assert.equal(Object.hasOwn(result.body, 'processSnapshot'), false, 'terminal receipts are not live proof');
  assert.deepEqual((await call(f.config, { action: 'job-stop', id: prepared.body.id })).body, result.body);
  assert.deepEqual((await call(f.config, { action: 'job-status', id: prepared.body.id })).body, result.body);
});

test('sealed command approval is checked again at the broker before driver creation', async t => {
  const f = await setup(t), signal = new AbortController().signal, request = input();
  await assert.rejects(f.broker.request(request, signal, '0'.repeat(64)), /command fingerprint/iu);
  assert.equal(f.launches.length, 0, 'a mismatched approval must create no driver');
  const plan = f.system.planRequest(request), approved = require('./jobs.cjs').commandDigest(plan, plan.target);
  const prepared = await f.broker.request(request, signal, approved);
  assert.equal(prepared.commandDigest, approved);
  assert.equal(f.launches.length, 1);
  assert.equal(f.targets.length, 0);
  await assert.rejects(f.broker.request({ action: 'job-status', id: prepared.id }, signal, approved), /command fingerprint/iu);
});

test('shared approval calculation matches the complete controller fingerprint', async t => {
  const f = await setup(t), request = input(), plan = f.system.planRequest(request);
  const { commandDigest } = require('./jobs.cjs');
  assert.equal(typeof commandDigest, 'function', 'approval must use the controller fingerprint implementation');
  const prepared = await f.broker.request(request, new AbortController().signal);
  assert.equal(commandDigest(plan, plan.target), prepared.commandDigest);
  const { kind, target, ...incomplete } = plan;
  const wrong = createHash('sha256').update(JSON.stringify({ plan: incomplete, target,
    revision: require('./jobs.cjs').revision, node: process.execPath })).digest('hex');
  assert.notEqual(wrong, prepared.commandDigest, 'dropping kind and target must not count as approved');
});

for (const exit of [{ code: 23, signal: null }, { code: null, signal: 'SIGABRT' }])
  test(`startup driver exits retain ${exit.signal ?? exit.code} separately from target status`, { timeout: 5000 }, async t => {
    const f = await setup(t);
    f.prepareWith(child => child.emit('close', exit.code, exit.signal));
    const { body: result } = await call(f.config, input());
    assert.equal(result.phase, 'failed');
    assert.equal(result.error, 'Owned job driver exited unexpectedly');
    assert.deepEqual(result.driverStartupExit, { phase: 'preparing', ...exit });
    assert.equal(Object.hasOwn(result, 'code'), false, 'a driver exit is not a target exit');
    assert.equal(Object.hasOwn(result, 'signal'), false);
    assert.equal(Object.hasOwn(result, 'processSnapshot'), false);
    assert.equal(f.targets.length, 0);
    assert.equal(result.lifetime.cleanup.stopped, true);
    assert.deepEqual((await call(f.config, { action: 'job-stop', id: result.id })).body, result);
    assert.deepEqual((await call(f.config, { action: 'job-status', id: result.id })).body, result);
    const signal = new AbortController().signal;
    const borrowed = await f.broker.request({ action: 'job-status', id: result.id }, signal);
    borrowed.driverStartupExit.code = 0;
    const retained = await f.broker.request({ action: 'job-status', id: result.id }, signal);
    assert.deepEqual(JSON.parse(JSON.stringify(retained.driverStartupExit)),
      { phase: 'preparing', ...exit }, 'retained startup details cannot be changed by callers');
  });

test('an unexpected prepared driver exit is still a startup failure, never a target result', async t => {
  const f = await setup(t);
  const { body: prepared } = await call(f.config, input());
  f.children.get(prepared.processSnapshot.rootPid).emit('close', 24, null);
  const { body: result } = await call(f.config, { action: 'job-status', id: prepared.id });
  assert.deepEqual(result.driverStartupExit, { phase: 'prepared', code: 24, signal: null });
  assert.equal(result.phase, 'failed');
  assert.equal(Object.hasOwn(result, 'code'), false);
  assert.equal(Object.hasOwn(result, 'signal'), false);
  assert.equal(f.targets.length, 0);
});

test('cleanup and spawn errno are not presented as startup exit observations', async t => {
  const f = await setup(t);
  const { body: prepared } = await call(f.config, input());
  const { body: stopped } = await call(f.config, { action: 'job-stop', id: prepared.id });
  assert.equal(Object.hasOwn(stopped, 'driverStartupExit'), false);
  f.prepareWith(child => {
    child.emit('error', Object.assign(new Error('spawn fixture error'), { code: 'EACCES', errno: -13 }));
    child.emit('close', -13, null);
  });
  const { body: failed } = await call(f.config, input());
  assert.match(failed.error, /spawn fixture error/u);
  assert.equal(Object.hasOwn(failed, 'driverStartupExit'), false);
  assert.equal(Object.hasOwn(failed, 'code'), false);
  assert.equal(Object.hasOwn(failed, 'signal'), false);
  assert.equal(f.targets.length, 0);
});

test('an unexpected running driver exit invents neither startup nor target status', async t => {
  const f = await setup(t);
  f.releaseWith(child => child.emit('close', 0, null));
  const { body: prepared } = await call(f.config, input());
  await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId });
  const { body: result } = await call(f.config, { action: 'job-status', id: prepared.id });
  assert.equal(result.phase, 'failed');
  assert.equal(Object.hasOwn(result, 'driverStartupExit'), false);
  assert.equal(Object.hasOwn(result, 'code'), false);
  assert.equal(Object.hasOwn(result, 'signal'), false);
});

test('output overflow during cleanup cannot turn into a successful terminal receipt', { timeout: 5000 }, async t => {
  const f = await setup(t);
  f.closeWith(child => child.stdout.emit('data', Buffer.alloc(64, 120)));
  const { body: prepared } = await call(f.config, input({ maxBuffer: 32 }));
  await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId });
  const { body: result } = await call(f.config, { action: 'job-status', id: prepared.id });
  assert.equal(result.phase, 'failed');
  assert.match(result.error, /output limit/u);
  assert.equal(result.code, 7, 'keep the target exit actually received before cleanup');
  assert.equal(result.stdout, 'job output\n');
  assert.equal(result.lifetime.cleanup.stopped, true);
});

test('prepared status cannot lend mutable loaded revisions to an in-process caller', async t => {
  const f = await setup(t), signal = new AbortController().signal;
  const prepared = await f.broker.request(input(), signal);
  const approved = f.config.contract.revision.jobs;
  prepared.revision.jobs = 'Caller Changed';
  const current = await f.broker.request({ action: 'job-status', id: prepared.id }, signal);
  assert.equal(current.revision.jobs, approved);
});

test('authentication, strict control shapes and deny-default policies are checked before preparation', async t => {
  const f = await setup(t);
  assert.equal((await call(f.config, input(), 'wrong')).status, 401);
  for (const bad of [input({ policy: '(version 1)(allow default)' }), input({ cwd: '.' }), input({ extra: true }),
    { action: 'job-stop', id: '42001' }, { action: 'job-run', id: '00000000-0000-0000-0000-000000000000', snapshotId: 'bad' },
    { action: 'job-status', id: '00000000-0000-0000-0000-000000000000', executable: '/bin/sh' }]) {
    assert.equal((await call(f.config, bad)).status, 400);
  }
  assert.equal(f.launches.length, 0);
});

test('the driver has only fixed bootstrap inputs and the target cannot inherit private capability channels', async t => {
  const f = await setup(t);
  const { body: prepared } = await call(f.config, input({ env: {
    PI_GUARDED_SYSTEM: '/private/capability', PI_SECRET: 'secret', NODE_CHANNEL_FD: '9',
    NODE_OPTIONS: '--require=/private/target-only.cjs', DYLD_INSERT_LIBRARIES: '/private/target-only.dylib', X: 'approved',
  } }));
  const launch = f.launches[0];
  assert.equal(launch.file, '/usr/bin/sandbox-exec');
  assert.ok(launch.args[1].endsWith(require('./guard.cjs').GUI_DENIALS));
  assert.equal(launch.args.at(-1), join(__dirname, 'job-bootstrap.cjs'));
  assert.deepEqual(JSON.parse(JSON.stringify(launch.options.stdio)), ['ignore', 'pipe', 'pipe', 'ipc']);
  assert.equal(launch.options.detached, true);
  assert.ok(!launch.args.some(arg => /^(PI_|DYLD_|NODE_OPTIONS=)/u.test(arg)));
  assert.ok(!Object.keys(launch.options.env).some(key => /^(PI_|DYLD_|NODE_)/u.test(key)));
  assert.doesNotMatch(JSON.stringify(prepared), /secret|target-only|capability/u);
  await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId });
  assert.deepEqual(JSON.parse(JSON.stringify(f.targets[0].env)), { NODE_OPTIONS: '--require=/private/target-only.cjs',
    DYLD_INSERT_LIBRARIES: '/private/target-only.dylib', X: 'approved' });
});

test('release requires the latest snapshot, cannot replace target inputs, and cannot be replayed', async t => {
  const f = await setup(t);
  const { body: prepared } = await call(f.config, input());
  const { body: current } = await call(f.config, { action: 'job-status', id: prepared.id });
  assert.notEqual(current.snapshotId, prepared.snapshotId);
  assert.equal((await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId })).status, 500);
  assert.equal((await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: current.snapshotId, target: '/bin/sh' })).status, 400);
  assert.equal(f.targets.length, 0);
  assert.equal((await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: current.snapshotId })).status, 200);
  assert.equal((await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: current.snapshotId })).status, 500);
  assert.equal(f.targets.length, 1);
});

test('prepared inputs are copied, not borrowed from an in-process caller', async t => {
  const f = await setup(t), original = input();
  const prepared = await f.broker.request(original, new AbortController().signal);
  original.args[0] = 'hang'; original.executable = '/bin/sh'; original.env.X = 'unapproved';
  await f.broker.request({ action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId }, new AbortController().signal);
  assert.equal(f.targets[0].executable, '/usr/bin/true');
  assert.deepEqual(JSON.parse(JSON.stringify(f.targets[0].args)), ['nonzero']);
  assert.equal(f.targets[0].env.X, undefined);
});

for (const actor of ['owner', 'root', 'worker', 'root group', 'worker parent']) test(`release refuses a changed ${actor} native identity`, { timeout: 5000 }, async t => {
  const f = await setup(t);
  const { body: prepared } = await call(f.config, input());
  const snapshot = prepared.processSnapshot;
  if (actor === 'owner') f.rows[0].birth = 'Reused Owner';
  if (actor === 'root') f.rows.find(p => p.pid === snapshot.rootPid).birth = 'Reused Root';
  if (actor === 'worker') f.rows.find(p => p.pid === snapshot.workerPid).birth = 'Reused Worker';
  if (actor === 'root group') f.rows.find(p => p.pid === snapshot.rootPid).group = 42099;
  if (actor === 'worker parent') f.rows.find(p => p.pid === snapshot.workerPid).parent = 42099;
  const { body: result } = await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId });
  assert.equal(result.phase, 'failed');
  assert.match(result.error, /identity|live|parent|cleanup/u);
  assert.equal(f.targets.length, 0);
  if (['owner', 'root', 'worker'].includes(actor)) {
    const reused = actor === 'owner' ? process.pid : actor === 'root' ? snapshot.rootPid : snapshot.workerPid;
    assert.ok(!f.signals.some(signal => signal.pid === reused), 'a reused or foreign actor must not be signalled');
  }
});

test('status and stop remain available when all four execution slots are occupied', async t => {
  const f = await setup(t), prepared = [];
  for (let i = 0; i < 4; i++) prepared.push((await call(f.config, input({ args: ['hang'] }))).body);
  assert.equal((await call(f.config, input())).status, 503);
  assert.equal((await call(f.config, { action: 'processes' })).status, 503, 'fixed inspections also retain the execution ceiling');
  assert.equal((await call(f.config, { action: 'job-status', id: prepared[0].id })).status, 200);
  const results = await Promise.all([call(f.config, { action: 'job-stop', id: prepared[0].id }), call(f.config, { action: 'job-stop', id: prepared[0].id })]);
  assert.deepEqual(results[0].body, results[1].body);
  assert.equal(results[0].body.lifetime.cleanup.stopped, true);
  assert.equal(f.targets.length, 0);
  assert.equal(f.signals.length, 2, 'concurrent stops must not duplicate cleanup');
});

test('original monotonic budget is checked again before release, without renewing it', async t => {
  const f = await setup(t);
  const { body: prepared } = await call(f.config, input());
  f.advance(2001);
  const { body: result } = await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId });
  assert.match(result.error, /timed out/u);
  assert.equal(result.lifetime.startedAt, prepared.startedAt);
  assert.equal(result.lifetime.deadlineAt, prepared.deadlineAt);
  assert.equal(f.targets.length, 0);
  assert.equal(result.lifetime.cleanup.stopped, true);
});

test('the deadline stops an unreleased inert job and its receipt remains recoverable', async t => {
  const f = await setup(t);
  const { body: prepared } = await call(f.config, input({ timeoutMs: 30 }));
  await new Promise(resolve => setTimeout(resolve, 60));
  const { body: result } = await call(f.config, { action: 'job-status', id: prepared.id });
  assert.equal(result.phase, 'failed');
  assert.match(result.error, /timed out/u);
  assert.equal(result.lifetime.cleanup.remaining.length, 0);
  assert.equal(f.targets.length, 0);
});

test('driver failure retains buffered and shutdown output without inventing an exit from errno', async t => {
  const f = await setup(t);
  f.releaseWith(child => {
    child.stdout.emit('data', Buffer.from('before failure\n'));
    child.stderr.emit('data', Buffer.from('diagnostic\n'));
    child.emit('error', Object.assign(new Error('fixture error'), { code: 0, signal: 'SIGTERM', errno: -13 }));
  });
  f.closeWith(child => child.stderr.emit('data', Buffer.from('shutdown diagnostic\n')));
  const { body: prepared } = await call(f.config, input());
  await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId });
  const { body: result } = await call(f.config, { action: 'job-status', id: prepared.id });
  assert.match(result.error, /fixture error/u);
  assert.equal(result.stdout, 'before failure\n');
  assert.equal(result.stderr, 'diagnostic\nshutdown diagnostic\n');
  assert.equal(Object.hasOwn(result, 'code'), false);
  assert.equal(Object.hasOwn(result, 'signal'), false);
  assert.equal(result.lifetime.cleanup.stopped, true);
});

test('failed cleanup closes execution admission but preserves per-job receipt and stop access', async t => {
  const f = await setup(t);
  const { body: prepared } = await call(f.config, input());
  f.failCleanup();
  const stopped = await call(f.config, { action: 'job-stop', id: prepared.id });
  assert.equal(stopped.body.cleanupFailed, true);
  assert.equal(stopped.body.lifetime.cleanup.stopped, false);
  assert.equal(stopped.body.lifetime.cleanup.remaining, null);
  assert.equal((await call(f.config, input())).status, 503);
  assert.equal((await call(f.config, { action: 'processes' })).status, 200);
  assert.deepEqual((await call(f.config, { action: 'job-status', id: prepared.id })).body, stopped.body);
  assert.deepEqual((await call(f.config, { action: 'job-stop', id: prepared.id })).body, stopped.body);
  await assert.rejects(f.broker.close(), /cleanup could not be verified/u);
});

test('owner shutdown stops prepared jobs before revoking their capability', async t => {
  const f = await setup(t);
  await call(f.config, input());
  await f.broker.close();
  assert.equal(f.rows.length, 1);
  assert.equal(f.targets.length, 0);
});

test('an already cancelled request cannot create an actor', async t => {
  const f = await setup(t);
  await assert.rejects(f.broker.request(input(), AbortSignal.abort(new Error('already cancelled'))), /already cancelled/u);
  assert.equal(f.launches.length, 0);
});

test('a foreign broker cannot control an owned job ID', async t => {
  const f = await setup(t), other = await setup(t);
  const { body: prepared } = await call(f.config, input());
  assert.equal((await call(other.config, { action: 'job-stop', id: prepared.id })).status, 500);
  assert.equal(other.signals.length, 0);
  assert.equal((await call(f.config, { action: 'job-status', id: prepared.id })).body.phase, 'prepared');
});

test('background observations do not invalidate the prepared release token', async t => {
  const f = await setup(t);
  const { body: prepared } = await call(f.config, input());
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal((await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId })).status, 200);
  assert.equal(f.targets.length, 1);
});

test('a normal target exit awaiting its driver reply is not mistaken for lost pre-release ownership', async t => {
  const f = await setup(t);
  let reply;
  f.releaseWith(child => {
    const worker = f.rows.findIndex(p => p.parent === child.pid);
    f.rows.splice(worker, 1);
    reply = () => child.emit('message', { type: 'result', code: 0, signal: null });
  });
  const { body: prepared } = await call(f.config, input());
  await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId });
  await new Promise(resolve => setTimeout(resolve, 150));
  const { body: waiting } = await call(f.config, { action: 'job-status', id: prepared.id });
  assert.equal(waiting.phase, 'running');
  assert.equal(Object.hasOwn(waiting.processSnapshot, 'workerPid'), false, 'do not claim a departed worker is live');
  reply();
  const { body: result } = await call(f.config, { action: 'job-status', id: prepared.id });
  assert.equal(result.phase, 'finished');
  assert.equal(result.code, 0);
});

test('retained receipts cannot be mutated by an in-process caller and the retention bound never evicts evidence', async t => {
  const f = await setup(t), signal = new AbortController().signal;
  let first;
  for (let i = 0; i < 8; i++) {
    const prepared = await f.broker.request(input(), signal);
    const result = await f.broker.request({ action: 'job-stop', id: prepared.id }, signal);
    first ??= prepared.id;
    result.lifetime.cleanup.remaining.push(99999);
  }
  const preserved = await f.broker.request({ action: 'job-status', id: first }, signal);
  assert.equal(preserved.lifetime.cleanup.remaining.length, 0);
  await assert.rejects(f.broker.request(input(), signal), /retained-job limit/u);
  assert.equal(f.launches.length, 8, 'quota rejection must precede any new actor');
});

test('a substituted executor cannot advertise or enter the native owned-job path', async t => {
  const f = fixture(), broker = await f.system.startSystemBroker(async () => ({ code: 0, signal: null, stdout: '', stderr: '' }));
  const config = JSON.parse(readFileSync(broker.configPath, 'utf8'));
  t.after(() => broker.close());
  assert.equal(config.contract.ownedJobsVersion, false);
  assert.match((await call(config, input())).body.error, /substituted executor/u);
  assert.equal(f.launches.length, 0);
});

test('a native observation that consumes the remaining budget cannot release the target', async t => {
  const f = await setup(t);
  const { body: prepared } = await call(f.config, input());
  f.observeWith(() => { f.advance(2001); f.observeWith(undefined); });
  const { body: result } = await call(f.config, { action: 'job-run', id: prepared.id, snapshotId: prepared.snapshotId });
  assert.equal(f.targets.length, 0, 'budget must be checked after the potentially blocking native read');
  assert.match(result.error, /timed out/u);
  assert.equal(result.lifetime.cleanup.stopped, true);
});
