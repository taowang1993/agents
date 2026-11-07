const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync, rmSync } = require('node:fs');
const { join, dirname } = require('node:path');
const { request } = require('node:http');
const { runInNewContext } = require('node:vm');

// Real broker/runner logic and HTTP; only process creation, ps and signals are fake.
// These tests are NOT native process-tree or hard-cutoff acceptance.
function simulatedSystem(closeStatus) {
  let rows = [], nextPid = 42000, mode, rootChild;
  const born = 'Tue Oct  6 22:00:00 2026';
  const childProcess = {
    execFileSync() { return rows.map(p => `${p.pid} ${p.parent} ${p.group} ${born}`).join('\n'); },
    spawn(_file, args) {
      const pid = ++nextPid; mode = args.at(-1);
      const child = Object.assign(new EventEmitter(), { pid, stdout: new EventEmitter(), stderr: new EventEmitter() });
      rootChild = child;
      rows.push({ pid, parent: 1, group: pid });
      setImmediate(() => {
        if (mode === 'exit') {
          rows.push({ pid: ++nextPid, parent: 1, group: pid });
          rows = rows.filter(p => p.pid !== pid);
          child.stdout.emit('data', Buffer.from('ok'));
          child.emit('close', 7, null);
        } else if (['timeout', 'output', 'cleanup-failure', 'process-error'].includes(mode)) {
          child.stdout.emit('data', Buffer.from('before cutoff\n'));
          child.stderr.emit('data', Buffer.from('diagnostic before cutoff\n'));
          if (mode === 'output') child.stdout.emit('data', Buffer.alloc(1024, 120));
          if (mode === 'process-error') child.emit('error', Object.assign(new Error('fixture process error'), { code: 0, signal: 'SIGTERM', errno: -13 }));
        }
      });
      return child;
    },
  };
  const fixtureProcess = { ...process, kill: pid => {
    if (mode === 'cleanup-failure') return;
    rows = rows.filter(p => p.pid !== pid);
    if (closeStatus && pid === rootChild.pid) {
      rootChild.stderr.emit('data', Buffer.from('shutdown diagnostic\n'));
      rootChild.emit('close', closeStatus.code, closeStatus.signal);
    }
  } };
  function load(file, runner) {
    const module = { exports: {} }, filename = join(__dirname, file);
    runInNewContext(readFileSync(filename, 'utf8'), {
      module, __dirname, __filename: filename, process: fixtureProcess, Buffer, AbortController,
      require: name => name === 'node:child_process' ? childProcess : name === './runner.cjs' ? runner : require(name),
      setTimeout, clearTimeout, setInterval, clearInterval,
    });
    return module.exports;
  }
  const runner = load('runner.cjs');
  return { ...load('system.cjs', runner), remaining: () => rows.length };
}
function call(config, payload) {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: config.socket, path: '/', method: 'POST', headers: { authorization: `Bearer ${config.token}`, connection: 'close' } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; }); res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
    });
    req.on('error', reject); req.end(JSON.stringify(payload));
  });
}
const input = mode => ({ action: 'sandbox', policy: '(version 1)(deny default)(allow process*)(allow file-read*)', executable: '/usr/bin/true', args: [mode], cwd: '/tmp', env: {}, timeoutMs: mode === 'timeout' ? 20 : 2000, maxBuffer: mode === 'output' ? 128 : 4096 });

for (const mode of ['exit', 'timeout', 'output']) test(`authenticated ${mode} response includes terminal external-owner cleanup evidence`, { timeout: 5000 }, async () => {
  const system = simulatedSystem(), broker = await system.startSystemBroker();
  const config = JSON.parse(readFileSync(broker.configPath, 'utf8'));
  try {
    const { status, body } = await call(config, input(mode));
    assert.equal(status, mode === 'exit' ? 200 : 500);
    if (mode === 'exit') { assert.equal(body.code, 7); assert.equal(body.stdout, 'ok'); }
    else assert.match(body.error, mode === 'timeout' ? /timed out/ : /output limit/);
    if (mode !== 'exit') {
      assert.equal(body.stdout, 'before cutoff\n');
      assert.equal(body.stderr, 'diagnostic before cutoff\n');
      assert.ok(Buffer.byteLength(body.stdout) + Buffer.byteLength(body.stderr) <= input(mode).maxBuffer);
      assert.equal(Object.hasOwn(body, 'code'), false, 'no close was observed in this fixture');
      assert.equal(Object.hasOwn(body, 'signal'), false);
    }
    const receipt = body.lifetime;
    assert.equal(receipt.version, 2);
    assert.equal(receipt.ownerId, config.contract.id);
    assert.equal(receipt.ownerPid, config.contract.ownerPid);
    assert.equal(receipt.rootGroupId, receipt.rootPid);
    assert.equal(receipt.deadlineAt - receipt.startedAt, input(mode).timeoutMs);
    assert.ok(receipt.finishedAt >= receipt.startedAt);
    assert.equal(receipt.cleanup.stopped, true);
    assert.equal(receipt.cleanup.remaining.length, 0);
    assert.ok(receipt.cleanup.recordedProcesses.length >= 1);
    assert.equal(system.remaining(), 0, 'response cannot precede full fixture cleanup');
  } finally { await broker.close(); }
});

for (const closeStatus of [{ code: 0, signal: null }, { code: null, signal: 'SIGTERM' }]) test(`timeout failure retains observed ${closeStatus.code === null ? 'signal SIGTERM' : 'exit 0'} and shutdown output`, { timeout: 5000 }, async () => {
  const system = simulatedSystem(closeStatus), broker = await system.startSystemBroker();
  const config = JSON.parse(readFileSync(broker.configPath, 'utf8'));
  try {
    const { status, body } = await call(config, input('timeout'));
    assert.equal(status, 500);
    assert.match(body.error, /timed out/);
    assert.equal(body.stdout, 'before cutoff\n');
    assert.equal(body.stderr, 'diagnostic before cutoff\nshutdown diagnostic\n');
    assert.equal(body.code, closeStatus.code);
    assert.equal(body.signal, closeStatus.signal);
    assert.equal(body.lifetime.cleanup.stopped, true);
    assert.equal(system.remaining(), 0);
  } finally { await broker.close(); }
});

test('process error preserves buffered output without borrowing an errno as exit status', { timeout: 5000 }, async () => {
  const system = simulatedSystem(), broker = await system.startSystemBroker();
  const config = JSON.parse(readFileSync(broker.configPath, 'utf8'));
  try {
    const { status, body } = await call(config, input('process-error'));
    assert.equal(status, 500);
    assert.match(body.error, /fixture process error/);
    assert.equal(body.stdout, 'before cutoff\n');
    assert.equal(body.stderr, 'diagnostic before cutoff\n');
    assert.equal(Object.hasOwn(body, 'code'), false);
    assert.equal(Object.hasOwn(body, 'signal'), false);
    assert.equal(body.lifetime.cleanup.stopped, true);
    assert.equal(system.remaining(), 0);
  } finally { await broker.close(); }
});

test('failed cleanup returns failure evidence, never remaining-empty success or further admission', { timeout: 5000 }, async () => {
  const system = simulatedSystem(), broker = await system.startSystemBroker();
  const config = JSON.parse(readFileSync(broker.configPath, 'utf8'));
  try {
    const { status, body } = await call(config, { ...input('cleanup-failure'), timeoutMs: 20 });
    assert.equal(status, 500);
    assert.equal(body.cleanupFailed, true);
    assert.match(body.error, /process cleanup failed/);
    assert.equal(body.stdout, 'before cutoff\n');
    assert.equal(body.stderr, 'diagnostic before cutoff\n');
    assert.equal(Object.hasOwn(body, 'code'), false);
    assert.equal(Object.hasOwn(body, 'signal'), false);
    assert.equal(body.lifetime.cleanup.stopped, false);
    assert.equal(body.lifetime.cleanup.remaining, null);
    assert.equal((await call(config, input('hang'))).status, 503);
    assert.equal(system.remaining(), 1);
  } finally {
    await assert.rejects(broker.close(), /cleanup could not be verified/);
    rmSync(dirname(broker.configPath), { recursive: true, force: true }); // This fixture has no real processes.
  }
});

test('shutdown cleans an active native-executor fixture before revoking the capability', { timeout: 5000 }, async () => {
  const system = simulatedSystem(), broker = await system.startSystemBroker();
  const config = JSON.parse(readFileSync(broker.configPath, 'utf8'));
  const payload = input('hang');
  const pending = call(config, payload).catch(() => undefined);
  try {
    const deadline = Date.now() + 1000;
    while (system.remaining() === 0 && Date.now() < deadline) await new Promise(resolve => setImmediate(resolve));
    assert.ok(system.remaining() > 0, 'fixture must be admitted within one second');
    await broker.close(); await pending;
    assert.equal(system.remaining(), 0);
  } finally { await broker.close(); await pending; }
});
