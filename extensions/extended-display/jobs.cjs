const { spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { remember, snapshotRun, stopRun } = require('./runner.cjs');
const bootstrap = join(__dirname, 'job-bootstrap.cjs');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const revision = { jobs: digest(readFileSync(__filename)), bootstrap: digest(readFileSync(bootstrap)) };
const copy = value => JSON.parse(JSON.stringify(value));
// Hash the complete broker plan, including kind and target, exactly as admitted.
const commandDigest = (plan, target) => digest(JSON.stringify({ plan, target, revision, node: process.execPath }));

function createOwnedJobs(contract, onCleanupFailure) {
  const jobs = new Map();
  let closing = false;
  const get = id => {
    const job = jobs.get(id);
    if (!job) throw new Error('Unknown owned job ID; cannot control another owner or user process.');
    return job;
  };
  const output = job => ({ ...job.exitStatus, stdout: Buffer.concat(job.stdout).toString('utf8'), stderr: Buffer.concat(job.stderr).toString('utf8') });
  function finish(job, error) {
    if (job.finishing) return job.finishing;
    job.phase = 'stopping';
    clearInterval(job.run.monitor); clearTimeout(job.timer);
    job.finishing = Promise.resolve().then(async () => {
      let cleanup, cleanupFailed = false, closeTimer;
      try {
        cleanup = await stopRun(job.run);
        await Promise.race([job.closed, new Promise((_resolve, reject) => {
          closeTimer = setTimeout(() => reject(new Error('Owned driver streams did not close')), 1000);
        })]);
      }
      catch (failure) {
        cleanup = { stopped: false, remaining: null }; cleanupFailed = true;
        error = Object.assign(new Error(`Owned job process cleanup failed: ${failure.message}`), { cleanupFailed: true });
        onCleanupFailure(error);
      } finally { clearTimeout(closeTimer); }
      error ??= job.outputFailure;
      job.phase = error ? 'failed' : 'finished';
      job.final = { id: job.run.id, phase: job.phase, commandDigest: job.commandDigest, ...output(job),
        ...(error ? { error: String(error.message) } : {}), ...(cleanupFailed ? { cleanupFailed: true } : {}),
        ...(job.driverStartupExit ? { driverStartupExit: job.driverStartupExit } : {}),
        lifetime: { version: 2, ownerId: contract.id, ownerPid: contract.ownerPid, revision: contract.revision,
          id: job.run.id, rootPid: job.run.child.pid ?? null, rootGroupId: job.run.child.pid ?? null,
          startedAt: job.startedAt, deadlineAt: job.startedAt + job.timeoutMs, finishedAt: Date.now(), cleanup },
      };
      job.readyResolve();
      return job.final;
    });
    return job.finishing;
  }
  function observe(job, issueSnapshot = false) {
    if (performance.now() - job.startedMono >= job.timeoutMs) throw new Error('Owned job timed out');
    const snapshot = snapshotRun(job.run, { ownerPid: contract.ownerPid, ownerBirth: job.ownerBirth, workerPid: job.phase === 'prepared' ? job.workerPid : undefined });
    if (performance.now() - job.startedMono >= job.timeoutMs) throw new Error('Owned job timed out');
    if (job.run.observationsTruncated) throw new Error('Owned job native observation limit exceeded');
    job.ownerBirth ??= snapshot.owner.birth;
    if (issueSnapshot && job.phase === 'prepared') job.snapshotId = randomUUID();
    return { id: job.run.id, phase: job.phase, ownerId: contract.id, revision: contract.revision,
      commandDigest: job.commandDigest, startedAt: job.startedAt, deadlineAt: job.startedAt + job.timeoutMs,
      ...(job.phase === 'prepared' ? { snapshotId: job.snapshotId } : {}), processSnapshot: snapshot };
  }
  async function status(id) {
    const job = get(id);
    if (job.finishing) return copy(await job.finishing);
    try { return copy(observe(job, true)); }
    catch (error) { return copy(await finish(job, error)); }
  }
  return {
    get activeCount() { return [...jobs.values()].filter(job => !job.final).length; },
    async prepare(plan, target, signal) {
      signal.throwIfAborted();
      if (closing || jobs.size >= 8) throw new Error('Owned job admission unavailable; retained-job limit reached or owner closing.');
      if (typeof process.execve !== 'function') throw new Error('Owned jobs require a Node runtime with execve; no spawn fallback.');
      if (digest(readFileSync(bootstrap)) !== revision.bootstrap) throw new Error('Owned job bootstrap changed since loading.');
      const startedAt = Date.now(), startedMono = performance.now();
      const child = spawn(plan.command, ['-p', plan.args[1], '/usr/bin/env', '-i',
        'PATH=/usr/bin:/bin:/usr/sbin:/sbin', 'LANG=en_US.UTF-8', 'NODE_DISABLE_COMPILE_CACHE=1',
        'NODE_CHANNEL_FD=3', 'NODE_CHANNEL_SERIALIZATION_MODE=json', process.execPath, bootstrap],
      { cwd: plan.cwd, env: plan.env, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
      const job = { run: { id: randomUUID(), child, owned: new Map(), observations: new Map() },
        phase: 'preparing', target: copy(target), timeoutMs: plan.timeoutMs, startedAt, startedMono,
        stdout: [], stderr: [], bytes: 0,
        commandDigest: commandDigest(plan, target),
      };
      job.ready = new Promise(resolve => { job.readyResolve = resolve; });
      job.closed = new Promise(resolve => { job.closedResolve = resolve; });
      jobs.set(job.run.id, job);
      const consume = (chunks, data) => {
        if (job.bytes + data.length > plan.maxBuffer) {
          job.outputFailure ??= new Error('Owned job exceeded the output limit');
          void finish(job, job.outputFailure); return;
        }
        job.bytes += data.length; chunks.push(data);
      };
      child.stdout.on('data', data => consume(job.stdout, data));
      child.stderr.on('data', data => consume(job.stderr, data));
      child.once('error', error => { void finish(job, error); });
      child.once('close', (code, signal) => {
        // Startup driver closure is neither a target result nor a cleanup signal.
        if (job.phase === 'preparing' || job.phase === 'prepared') job.driverStartupExit = { phase: job.phase, code, signal };
        job.closedResolve(); void finish(job, new Error('Owned job driver exited unexpectedly'));
      });
      child.on('message', message => {
        if (job.finishing) return;
        if (message?.type === 'prepared' && job.phase === 'preparing' && Number.isSafeInteger(message.workerPid) && message.workerPid > 0
          && message.bootstrapRevision === revision.bootstrap) {
          job.workerPid = message.workerPid; job.phase = 'prepared'; job.readyResolve();
        } else if (message?.type === 'result' && job.phase === 'running'
          && (message.code === null || Number.isSafeInteger(message.code)) && (message.signal === null || typeof message.signal === 'string')) {
          job.exitStatus = { code: message.code, signal: message.signal }; void finish(job);
        } else void finish(job, new Error(message?.type === 'error' && typeof message.error === 'string' ? message.error : 'Invalid owned job driver message'));
      });
      const onAbort = () => { void finish(job, new Error('Owned job preparation cancelled')); };
      signal.addEventListener('abort', onAbort, { once: true });
      job.timer = setTimeout(() => { void finish(job, new Error('Owned job timed out')); }, Math.max(0, plan.timeoutMs - (performance.now() - startedMono)));
      try { remember(job.run); }
      catch (error) { void finish(job, error); }
      if (!job.finishing) job.run.monitor = setInterval(() => {
        try {
          if (job.workerPid) observe(job);
          else remember(job.run);
        } catch (error) { void finish(job, error); }
      }, 100);
      if (signal.aborted) onAbort();
      try { await job.ready; return await status(job.run.id); }
      finally { signal.removeEventListener('abort', onAbort); }
    },
    status,
    async run(id, snapshotId, signal) {
      signal.throwIfAborted();
      const job = get(id);
      if (closing || job.finishing || job.phase !== 'prepared' || snapshotId !== job.snapshotId) throw new Error('Owned job requires its latest prepared snapshot; release is unavailable.');
      try { observe(job); signal.throwIfAborted(); }
      catch (error) { return copy(await finish(job, error)); }
      job.phase = 'running'; job.snapshotId = undefined;
      const onAbort = () => { void finish(job, new Error('Owned job release cancelled')); };
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        await new Promise((resolve, reject) => job.run.child.send({ type: 'run', target: job.target }, error => error ? reject(error) : resolve()));
        return await status(id);
      } catch (error) { return copy(await finish(job, error)); }
      finally { signal.removeEventListener('abort', onAbort); }
    },
    async stop(id) { return copy(await finish(get(id), new Error('Owned job explicitly stopped'))); },
    async close() {
      closing = true;
      await Promise.all([...jobs.values()].map(job => finish(job, new Error('Owned job owner shutting down'))));
    },
  };
}
module.exports = { createOwnedJobs, revision, commandDigest };
