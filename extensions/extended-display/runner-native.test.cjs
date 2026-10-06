// Runner-only OS checks: no Electron, browser, compiler or Raycast imports.
const test = require('node:test');
const assert = require('node:assert/strict');
const { request } = require('node:http');
const { readFileSync, mkdtempSync, rmSync, existsSync, writeFileSync, statSync, realpathSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { startSystemBroker } = require('./system.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function call(config, payload) {
  let req;
  const promise = new Promise((resolve, reject) => {
    req = request({ socketPath: config.socket, path: '/', method: 'POST', headers: { authorization: `Bearer ${config.token}`, connection: 'close' } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; }); res.on('error', reject);
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(text) }); } catch (error) { reject(error); } });
    });
    req.on('error', reject); req.end(JSON.stringify(payload));
  });
  return { promise, abort: () => req.destroy(new Error('fixture disconnect')) };
}
async function processRows(config) {
  const { status, body } = await call(config, { action: 'processes' }).promise;
  assert.equal(status, 200, 'authenticated process inspection must succeed');
  // Never expose the original command/environment snapshot in test errors/proof.
  return body.stdout.split('\n').flatMap(line => {
    const row = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s/);
    return row ? [{ pid: Number(row[1]), parent: Number(row[2]), group: Number(row[3]) }] : [];
  });
}
test('loaded native owner supplies bounded terminal evidence and closes all tested exit paths', { skip: process.platform !== 'darwin', timeout: 30000 }, async () => {
  const broker = process.env.PI_GUARDED_SYSTEM ? undefined : await startSystemBroker();
  const config = JSON.parse(readFileSync(process.env.PI_GUARDED_SYSTEM ?? broker.configPath, 'utf8'));
  let root;
  const known = new Set(), cases = [];
  const proof = { accepted: false, scope: 'runner-only/non-hostile/recorded-descendants', cases };
  try {
    assert.equal(config.contract?.version, 2, 'The loaded owner is old: reload this Pi session before native verification.');
    assert.equal(config.contract.lifetimeReceipts, true);
    for (const file of ['system', 'runner']) {
      const sha = createHash('sha256').update(readFileSync(join(__dirname, file + '.cjs'))).digest('hex');
      assert.equal(config.contract.revision[file], sha, `Loaded ${file} revision must match the fenced source.`);
    }
    proof.contract = config.contract; // No token/socket/capability path.
    assert.ok((await processRows(config)).some(row => row.pid === config.contract.ownerPid), 'actual owner must exist outside the worker');
    root = realpathSync(mkdtempSync(join(tmpdir(), 'guarded-runner-native.noindex-')));
    const policy = '(version 1)(deny default)(allow process*)(allow file-read*)(allow mach-lookup)(allow sysctl-read)(allow file-write* (literal "/dev/null"))';
    const input = (script, extra = {}) => ({ action: 'sandbox', policy, executable: process.execPath, args: ['--max-old-space-size=32', '-e', script], cwd: root, env: { PATH: '/usr/bin:/bin' }, timeoutMs: 2000, maxBuffer: 4096, ...extra });
    async function checked(name, script, expectedStatus, extra = {}) {
      const payload = input(script, extra), response = await call(config, payload).promise;
      const receipt = response.body.lifetime;
      if (Number.isSafeInteger(receipt?.rootPid)) known.add(receipt.rootPid);
      for (const pid of receipt?.cleanup?.recordedPids ?? []) known.add(pid);
      assert.equal(response.status, expectedStatus, name);
      assert.equal(receipt.version, 2, name);
      assert.equal(receipt.ownerId, config.contract.id, name);
      assert.equal(receipt.ownerPid, config.contract.ownerPid, name);
      assert.equal(receipt.rootGroupId, receipt.rootPid, name);
      assert.equal(receipt.deadlineAt - receipt.startedAt, payload.timeoutMs, name);
      assert.equal(receipt.cleanup.stopped, true, name);
      assert.equal(receipt.cleanup.remaining.length, 0, name);
      assert.ok(receipt.cleanup.recordedProcesses.some(p => p.pid === receipt.rootPid && typeof p.birth === 'string'), name);
      const alive = new Set((await processRows(config)).map(row => row.pid));
      assert.equal([...known].some(pid => alive.has(pid)), false, `${name}: independent post-return closure`);
      cases.push({ name, status: response.status, code: response.body.code ?? null, lifetime: receipt, independentClosure: true });
      return response.body;
    }
    assert.equal((await checked('success', 'if(process.env.PI_GUARDED_SYSTEM)throw Error("capability leaked");console.log("ok")', 200)).stdout.trim(), 'ok');
    assert.equal((await checked('nonzero exit', 'process.exit(7)', 200)).code, 7);
    const background = await checked('root exit with surviving original group', "const c=require('node:child_process').spawn(process.execPath,['--max-old-space-size=32','-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log(c.pid);c.unref();", 200);
    const childPid = Number(background.stdout.trim()); known.add(childPid);
    assert.ok(background.lifetime.cleanup.recordedPids.includes(childPid), 'surviving group child must be owned, not merely absent');
    const detached = await checked('recorded detached/reparented child', "const c=require('node:child_process').spawn(process.execPath,['--max-old-space-size=32','-e','setInterval(()=>{},1000)'],{detached:true,stdio:'ignore'});console.log(c.pid);c.unref();setTimeout(()=>process.exit(0),300);", 200);
    const detachedPid = Number(detached.stdout.trim()); known.add(detachedPid);
    assert.ok(detached.lifetime.cleanup.recordedPids.includes(detachedPid), 'only this deliberately observed detached case is accepted');
    assert.match((await checked('busy worker cutoff', 'while(true){}', 500, { timeoutMs: 200 })).error, /timed out/);
    assert.match((await checked('output cutoff', 'process.stdout.write(Buffer.alloc(2048,120));setInterval(()=>{},1000)', 500, { maxBuffer: 128 })).error, /output limit/);

    const pidFile = join(root, 'disconnect-pids.json');
    const script = `const c=require('node:child_process').spawn(process.execPath,['--max-old-space-size=32','-e','setInterval(()=>{},1000)'],{stdio:'ignore'});require('node:fs').writeFileSync(${JSON.stringify(pidFile)},JSON.stringify([process.pid,c.pid]));setInterval(()=>{},1000);`;
    const startedAt = Date.now();
    const active = call(config, input(script, { policy: policy + `(allow file-write* (literal ${JSON.stringify(pidFile)}))`, timeoutMs: 4000 }));
    const pending = active.promise.catch(() => undefined);
    try {
      const readyDeadline = Date.now() + 1500;
      while (!existsSync(pidFile) && Date.now() < readyDeadline) await sleep(20);
      assert.ok(existsSync(pidFile), 'disconnect fixture must become ready within 1.5 seconds');
      const pids = JSON.parse(readFileSync(pidFile, 'utf8')); assert.equal(pids.length, 2);
      assert.ok(pids.every(pid => Number.isSafeInteger(pid) && pid > 0));
      for (const pid of pids) known.add(pid);
      const row = (await processRows(config)).find(row => row.pid === pids[0]);
      assert.equal(row?.parent, config.contract.ownerPid, 'kernel-observed root parent must be the advertised owner');
      assert.equal(row?.group, pids[0], 'kernel-observed group must be the actual root PID');
      active.abort(); await pending;
      const closureDeadline = Date.now() + 1500;
      let alive;
      do { alive = new Set((await processRows(config)).map(row => row.pid)); if (pids.some(pid => alive.has(pid))) await sleep(20); }
      while (pids.some(pid => alive.has(pid)) && Date.now() < closureDeadline);
      assert.equal(pids.some(pid => alive.has(pid)), false, 'disconnect must clean both roots before the normal 4-second cutoff');
      assert.ok(Date.now() - startedAt < 4000, 'disconnect closure must not be mistaken for normal timeout cleanup');
      cases.push({ name: 'client disconnect', pids, terminalReceipt: null, independentClosure: true });
    } finally { active.abort(); await pending; }
    const finalRows = await processRows(config);
    assert.equal(finalRows.some(row => known.has(row.pid)), false, 'final independent known-tree closure');
    proof.knownPids = [...known]; proof.remaining = [];
    proof.fixtureBytes = statSync(pidFile).size;
    proof.accepted = true;
  } catch (error) {
    proof.error = String(error.message ?? error);
    throw error;
  } finally {
    if (root) {
      const rows = await processRows(config);
      proof.remaining = rows.filter(row => known.has(row.pid)).map(row => row.pid);
      proof.knownPids = [...known];
      if (proof.remaining.length === 0) rmSync(root, { recursive: true, force: true });
      else { proof.accepted = false; proof.retainedFixture = root; }
    }
    await broker?.close();
    if (process.env.PI_GUARDED_RUNNER_PROOF) writeFileSync(process.env.PI_GUARDED_RUNNER_PROOF, JSON.stringify(proof, null, 2) + '\n', { mode: 0o600 });
  }
});
