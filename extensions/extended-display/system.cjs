// A private capability, not a shell escape: fixed ps or one restricted Seatbelt launch.
const { createServer } = require('node:http');
const { mkdtemp, chmod, writeFile, rm } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { performance } = require('node:perf_hooks');
const { join, isAbsolute } = require('node:path');
const { tmpdir } = require('node:os');
const { randomBytes, timingSafeEqual, randomUUID, createHash } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { GUI_DENIALS } = require('./guard.cjs');
const { remember, stopRun, revision: runnerRevision } = require('./runner.cjs');
const revision = { system: createHash('sha256').update(readFileSync(__filename)).digest('hex'), runner: runnerRevision };
const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_BODY = 1024 * 1024;
const safeEnv = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' };
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string' && !value.includes('\0') && value.length <= 65536;
const absolute = value => string(value) && isAbsolute(value);
const exact = (value, keys) => record(value) && Object.keys(value).sort().join(',') === keys.sort().join(',');
function check(condition, message) { if (!condition) throw new Error(message); }

function guardedPolicy(policy) {
  check(typeof policy === 'string' && policy.length <= 65536, 'Invalid sandbox policy');
  // Accept only the declarative subset used by filesystem previews. No Scheme
  // evaluation, imports, regexes, custom operations, parameters or allow-default.
  const header = /^\(version 1\)\s*\(deny default\)/;
  const start = policy.match(header);
  check(start, 'Sandbox policy must begin with version 1 and deny default');
  const quoted = '"(?:[^"\\\\\x00-\x1f]|\\\\["\\\\])*"';
  const filter = `\\((?:literal|subpath) ${quoted}\\)`;
  const rule = new RegExp(`\\((?:allow|deny) (?:process\\*|file-read\\*|file-read-data|file-write\\*|network\\*|mach-lookup|sysctl-read)(?: ${filter})*\\)`, 'y');
  let offset = start[0].length;
  while (offset < policy.length) {
    if (/\s/.test(policy[offset])) { offset++; continue; }
    rule.lastIndex = offset;
    const match = rule.exec(policy);
    check(match, 'Unsupported sandbox policy syntax');
    offset = rule.lastIndex;
  }
  // Last, unconditional denials cannot be changed by the accepted grammar.
  return policy + '\n' + GUI_DENIALS;
}

function planRequest(value) {
  if (exact(value, ['action']) && value.action === 'processes') return {
    command: '/bin/ps', args: ['-Aeww', '-o', 'pid=,ppid=,pgid=,command='], env: safeEnv,
    timeoutMs: 5000, maxBuffer: MAX_OUTPUT,
  };
  check(exact(value, ['action', 'policy', 'executable', 'args', 'cwd', 'env', 'timeoutMs', 'maxBuffer']) && value.action === 'sandbox', 'Unsupported guarded system request');
  check(absolute(value.executable) && absolute(value.cwd), 'Executable and cwd must be absolute paths');
  check(Array.isArray(value.args) && value.args.length <= 256 && value.args.every(string), 'Invalid executable arguments');
  check(record(value.env) && Object.keys(value.env).length <= 256 && Object.entries(value.env).every(([key, val]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && string(val)), 'Invalid child environment');
  check(Number.isSafeInteger(value.timeoutMs) && value.timeoutMs > 0 && value.timeoutMs <= 300000, 'Invalid timeout');
  check(Number.isSafeInteger(value.maxBuffer) && value.maxBuffer > 0 && value.maxBuffer <= MAX_OUTPUT, 'Invalid output limit');
  const environment = Object.entries(value.env).filter(([key]) => key !== 'PI_GUARDED_SYSTEM').map(([key, val]) => `${key}=${val}`);
  return {
    command: '/usr/bin/sandbox-exec',
    // Caller environment must NOT reach the unsandboxed launcher (DYLD injection).
    // /usr/bin/env runs only after Seatbelt; target descendants inherit the guard.
    args: ['-p', guardedPolicy(value.policy), '/usr/bin/env', '-i', ...environment, value.executable, ...value.args],
    cwd: value.cwd, env: safeEnv, timeoutMs: value.timeoutMs, maxBuffer: value.maxBuffer,
  };
}

async function executePlan(plan, signal, contract) {
  signal.throwIfAborted();
  if (plan.command === '/bin/ps') {
    const result = await promisify(execFile)(plan.command, plan.args, { env: plan.env, timeout: plan.timeoutMs, maxBuffer: plan.maxBuffer, signal });
    return { ...result, code: 0, signal: null };
  }
  // This owner is outside the caller/worker sandbox. Charge spawn and tracking
  // time too, rather than starting a fresh worker-local budget after launch.
  const startedAt = Date.now(), startedMono = performance.now();
  const child = spawn(plan.command, plan.args, { cwd: plan.cwd, env: plan.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const run = { id: randomUUID(), child, owned: new Map() };
  const stdout = [], stderr = [];
  let bytes = 0, timer, onAbort, result, failure, cleanup;
  const lifetime = () => ({ version: 2, ownerId: contract.id, ownerPid: process.pid, id: run.id,
    rootPid: child.pid ?? null, rootGroupId: child.pid ?? null, startedAt, deadlineAt: startedAt + plan.timeoutMs,
    finishedAt: Date.now(), cleanup });
  try {
    result = await new Promise((resolve, reject) => {
      const consume = (target, data) => {
        bytes += data.length;
        if (bytes > plan.maxBuffer) reject(new Error('Sandbox command exceeded the output limit'));
        else target.push(data);
      };
      child.stdout.on('data', data => consume(stdout, data));
      child.stderr.on('data', data => consume(stderr, data));
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') }));
      onAbort = () => reject(new Error('Guarded system request cancelled'));
      signal.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => reject(new Error('Sandbox command timed out')), Math.max(0, plan.timeoutMs - (performance.now() - startedMono)));
      try { remember(run); } catch (error) { reject(error); }
      run.monitor = setInterval(() => { try { remember(run); } catch (error) { reject(error); } }, 100);
      if (signal.aborted) onAbort();
    });
  } catch (error) { failure = error; }
  finally {
    clearTimeout(timer); signal.removeEventListener('abort', onAbort);
    clearInterval(run.monitor);
    if (child.pid) {
      try { cleanup = await stopRun(run); } // Every exit, including successful root exit.
      catch (error) {
        cleanup = { stopped: false, remaining: null };
        throw Object.assign(new Error(`Guarded system process cleanup failed: ${error.message}`), { cleanupFailed: true, lifetime: lifetime() });
      }
    }
  }
  if (failure) throw Object.assign(failure, { lifetime: lifetime() });
  return { ...result, lifetime: lifetime() };
}

async function startSystemBroker(execute = executePlan) {
  if (process.platform !== 'darwin') throw new Error('Guarded system operations require macOS');
  const root = await mkdtemp(join(tmpdir(), 'pi-gs-'));
  await chmod(root, 0o700);
  const socket = join(root, 's'), configPath = join(root, 'config.json');
  const token = randomBytes(32).toString('hex');
  const auth = Buffer.from('Bearer ' + token);
  const contract = { version: 2, id: randomUUID(), ownerPid: process.pid, revision,
    lifetimeReceipts: execute === executePlan, maxTimeoutMs: 300000 };
  const jobs = new Set(), cleanupFailures = [];
  let closing;
  const server = createServer(async (req, res) => {
    const send = (status, value) => { if (!res.destroyed) { res.writeHead(status, { 'content-type': 'application/json', connection: 'close' }); res.end(JSON.stringify(value)); } };
    const provided = Buffer.from(req.headers.authorization ?? '');
    if (provided.length !== auth.length || !timingSafeEqual(provided, auth)) { req.resume(); send(401, { error: 'Unauthorized' }); return; }
    if (closing || req.method !== 'POST' || req.url !== '/' || jobs.size >= 4) { req.resume(); send(503, { error: 'Guarded system operation unavailable' }); return; }
    const controller = new AbortController();
    let finish;
    const job = { controller, done: new Promise(resolve => { finish = resolve; }) };
    jobs.add(job);
    res.on('close', () => controller.abort());
    try {
      const chunks = []; let bytes = 0;
      for await (const data of req) {
        bytes += data.length;
        if (bytes > MAX_BODY) { send(413, { error: 'Request too large' }); return; }
        chunks.push(data);
      }
      let plan;
      try { plan = planRequest(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (error) { send(400, { error: error.message }); return; }
      if (cleanupFailures.length && plan.command !== '/bin/ps') { send(503, { error: 'Guarded system execution unavailable after failed cleanup' }); return; }
      send(200, await execute(plan, controller.signal, contract));
    } catch (error) {
      if (error.cleanupFailed) cleanupFailures.push(error);
      send(500, { error: String(error.message ?? error), ...(error.lifetime ? { lifetime: error.lifetime } : {}), ...(error.cleanupFailed ? { cleanupFailed: true } : {}) });
    }
    finally { jobs.delete(job); finish(); }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 5000;
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socket, resolve); });
    await chmod(socket, 0o600);
    await writeFile(configPath, JSON.stringify({ socket, token, contract }), { mode: 0o600 });
  } catch (error) { server.close(); await rm(root, { recursive: true, force: true }); throw error; }
  return {
    configPath,
    close() {
      if (!closing) closing = (async () => {
        const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        for (const job of jobs) job.controller.abort();
        server.closeAllConnections();
        await Promise.all([...jobs].map(job => job.done));
        await closed;
        if (cleanupFailures.length) throw new AggregateError(cleanupFailures, 'Guarded system process cleanup could not be verified');
        await rm(root, { recursive: true, force: true });
      })();
      return closing;
    },
  };
}
module.exports = { planRequest, startSystemBroker };
