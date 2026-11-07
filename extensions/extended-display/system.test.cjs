const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, statSync, existsSync, rmSync } = require('node:fs');
const { dirname } = require('node:path');
const { request } = require('node:http');
const { planRequest, startSystemBroker } = require('./system.cjs');
const policy = '(version 1)(deny default)(allow process*)(allow file-read*)(allow mach-lookup)(allow sysctl-read)(allow file-write* (literal "/dev/null"))';
const sandbox = extra => ({ action: 'sandbox', policy, executable: '/usr/bin/true', args: [], cwd: '/tmp', env: { PATH: '/usr/bin:/bin' }, timeoutMs: 1000, maxBuffer: 4096, ...extra });
function call(config, value, token = config.token) {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: config.socket, path: '/', method: 'POST', headers: { authorization: `Bearer ${token}`, connection: 'close' } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', data => { text += data; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
    });
    req.on('error', reject); req.end(JSON.stringify(value));
  });
}
test('system requests expose fixed read-only ps, never caller-selected native commands', () => {
  const plan = planRequest({ action: 'processes' });
  assert.equal(plan.command, '/bin/ps');
  assert.deepEqual(plan.args, ['-Aeww', '-o', 'pid=,ppid=,pgid=,command=']);
  for (const request of [{ action: 'exec', executable: '/bin/sh' }, { action: 'processes', args: ['-p', '1'] }, null, []]) assert.throws(() => planRequest(request));
});
test('sandbox requests retain supplied restrictions and always add the GUI denials', () => {
  const plan = planRequest(sandbox({ env: { DYLD_INSERT_LIBRARIES: '/tmp/plugin.dylib', NODE_OPTIONS: '--require=/tmp/plugin.cjs', PI_GUARDED_SYSTEM: '/private/capability' } }));
  assert.equal(plan.command, '/usr/bin/sandbox-exec');
  assert.equal(plan.args[0], '-p');
  assert.ok(plan.args[1].startsWith(policy));
  assert.match(plan.args[1], /deny mach-lookup/);
  assert.match(plan.args[1], /deny appleevent-send/);
  assert.doesNotMatch(plan.args[1], /allow default/);
  assert.deepEqual(plan.args.slice(2, 4), ['/usr/bin/env', '-i']);
  assert.ok(plan.args.includes('DYLD_INSERT_LIBRARIES=/tmp/plugin.dylib'), 'child environment is applied only after Seatbelt');
  assert.ok(!Object.keys(plan.env).some(key => /^(DYLD_|NODE_OPTIONS|PI_)/.test(key)));
  assert.ok(!plan.args.some(arg => arg.startsWith('PI_GUARDED_SYSTEM=')));
});
test('sandbox policy grammar rejects code, imports, overrides and malformed requests', () => {
  for (const bad of [
    '(version 1)(allow default)', policy + '(allow default)', policy + '(import "system.sb")',
    policy + '(define x (system "open -a Safari"))', policy + '(allow mach-lookup (with no-report))',
    policy + '(allow file-write* (regex ".*"))', policy + '; comment', policy + ')',
    '(version 1)(deny default)(allow file-read* (subpath "x") (deny default))',
  ]) assert.throws(() => planRequest(sandbox({ policy: bad })), /policy/i);
  for (const extra of [{ executable: 'node' }, { executable: '/bin/true\0' }, { args: [1] }, { cwd: '.' }, { timeoutMs: 0 }, { maxBuffer: 1e9 }, { env: { 'BAD=KEY': 'x' } }, { env: { X: 1 } }, { extra: true }]) assert.throws(() => planRequest(sandbox(extra)));
  assert.doesNotThrow(() => planRequest(sandbox({ policy: '(version 1)(deny default)(allow file-read* (subpath "/tmp/a\\\"b\\\\c"))' })));
});
test('sandbox cleanup signals are opt-in and confined to the same sandbox', () => {
  const requested = policy + '\n(allow signal (target same-sandbox))\n(deny network*)';
  const plan = planRequest(sandbox({ policy: requested }));
  assert.equal(plan.args[1], requested + '\n' + require('./guard.cjs').GUI_DENIALS);
  assert.doesNotMatch(planRequest(sandbox()).args[1], /\(allow signal/);
  for (const clause of [
    '(allow signal)', '(allow signal (target self))', '(allow signal (target same-user))',
    '(allow signal (target others))', '(allow signal (target same-sandbox) (target others))',
    '(allow signal (target same-sandbox) (literal "/tmp"))', '(allow signal (target "same-sandbox"))',
    '(allow signal (target same-sandbox))(allow signal)',
  ]) assert.throws(() => planRequest(sandbox({ policy: policy + clause })), /policy/i);
});
test('broker authenticates, validates before execution, bounds bodies, and removes its private socket', async () => {
  const calls = [];
  const broker = await startSystemBroker(async plan => { calls.push(plan); return { stdout: '123 1 123 node\n', stderr: '', code: 0, signal: null }; });
  const config = JSON.parse(readFileSync(broker.configPath, 'utf8'));
  try {
    assert.equal(config.contract.version, 2);
    assert.equal(config.contract.ownerPid, process.pid);
    assert.match(config.contract.id, /^[a-f0-9-]{36}$/);
    assert.match(config.contract.revision.system, /^[a-f0-9]{64}$/);
    assert.match(config.contract.revision.runner, /^[a-f0-9]{64}$/);
    assert.equal(config.contract.lifetimeReceipts, false, 'a fake executor cannot advertise native lifetime proof');
    assert.equal(statSync(broker.configPath).mode & 0o777, 0o600);
    assert.equal(statSync(config.socket).mode & 0o777, 0o600);
    assert.equal((await call(config, { action: 'processes' }, 'wrong')).status, 401);
    assert.equal((await call(config, { action: 'exec' })).status, 400);
    assert.equal((await call(config, { padding: 'x'.repeat(1024 * 1024) })).status, 413);
    assert.equal(calls.length, 0);
    const result = await call(config, { action: 'processes' });
    assert.equal(result.status, 200); assert.equal(result.body.stdout, '123 1 123 node\n');
    assert.equal(calls.length, 1);
  } finally { await broker.close(); await broker.close(); }
  assert.equal(existsSync(broker.configPath), false); assert.equal(existsSync(config.socket), false);
});
test('disconnect and shutdown abort owned jobs, and executor failure is not success', async () => {
  let started; const ready = new Promise(resolve => { started = resolve; });
  const broker = await startSystemBroker((_plan, signal) => new Promise((resolve, reject) => {
    started(); signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
  }));
  const config = JSON.parse(readFileSync(broker.configPath, 'utf8'));
  const pending = call(config, { action: 'processes' }).catch(error => ({ error }));
  await ready; await broker.close(); await pending;
  const failing = await startSystemBroker(async () => { throw new Error('inspection denied'); });
  try {
    const result = await call(JSON.parse(readFileSync(failing.configPath, 'utf8')), { action: 'processes' });
    assert.equal(result.status, 500); assert.match(result.body.error, /inspection denied/);
  } finally { await failing.close(); }
});
test('broker shutdown does not report success after a failed process-tree cleanup', async () => {
  const broker = await startSystemBroker(async plan => {
    if (plan.command === '/bin/ps') return { code: 0, signal: null, stdout: '', stderr: '' };
    throw Object.assign(new Error('tree remains'), { cleanupFailed: true });
  });
  const config = JSON.parse(readFileSync(broker.configPath, 'utf8'));
  try {
    assert.equal((await call(config, sandbox())).status, 500);
    assert.equal((await call(config, sandbox())).status, 503, 'failed cleanup closes execution admission immediately');
    assert.equal((await call(config, { action: 'processes' })).status, 200, 'fixed read-only inspection remains available for independent closure');
    await assert.rejects(broker.close(), /cleanup could not be verified/);
    assert.ok(existsSync(broker.configPath), 'retain diagnostic state on failed cleanup');
  } finally {
    await broker.close().catch(() => {}); // Also close when an earlier assertion fails.
    rmSync(dirname(broker.configPath), { recursive: true, force: true });
  }
});
