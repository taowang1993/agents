const test = require('node:test');
const assert = require('node:assert/strict');
const { installSubprocessGuard } = require('./subprocess.cjs');

test('main and renderer subprocesses use Seatbelt; shells, forks and Node workers fail closed', () => {
  const calls = [];
  const child = Object.fromEntries(['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork'].map(name => [name, (...args) => { calls.push([name, ...args]); return 'result'; }]));
  const workers = { Worker: class {} };
  installSubprocessGuard(child, workers);
  for (const method of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
    const options = { cwd: '/tmp' }, callback = () => {};
    assert.equal(child[method]('/bin/echo', ['safe'], options, callback), 'result');
    const [name, file, args, ...rest] = calls.at(-1);
    assert.equal(name, method);
    assert.equal(file, '/usr/bin/sandbox-exec');
    assert.equal(args[0], '-p');
    assert.match(args[1], /deny appleevent-send/);
    assert.deepEqual(args.slice(2), ['/bin/echo', 'safe']);
    assert.deepEqual(rest, [options, callback]);
    child[method]('/usr/bin/true', options, callback);
    assert.deepEqual(calls.at(-1).slice(3), [options, callback]);
  }
  const count = calls.length;
  for (const method of ['exec', 'execSync', 'fork']) assert.throws(() => child[method]('open app'), /unmanaged subprocess/i);
  for (const method of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) assert.throws(() => child[method]('/usr/bin/true', [], { shell: true }), /unmanaged subprocess shells/i);
  assert.throws(() => new workers.Worker('code'), /Node workers/i);
  assert.equal(calls.length, count);
});
