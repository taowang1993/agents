const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const { planRequest } = require('./system.cjs');
const { commandDigest } = require('./jobs.cjs');

const sha = value => createHash('sha256').update(value).digest('hex');
const request = () => ({ action: 'prepare', policy: '(version 1)(deny default)(allow process*)(allow file-read* (literal "/approved/libngtcp2/1.25.0_1"))(allow file-read* (literal "/approved/libnghttp3"))',
  executable: '/usr/bin/true', args: [], cwd: '/private/tmp', env: {}, timeoutMs: 2000, maxBuffer: 4096 });
function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'job-packet-test.noindex-')));
  fs.chmodSync(root, 0o700);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const packetPath = join(root, 'prepare.json'), approved = request(), bytes = JSON.stringify(approved) + '\n';
  fs.writeFileSync(packetPath, bytes, { mode: 0o600, flag: 'wx' });
  const plan = planRequest({ ...approved, action: 'job-prepare' });
  return { root, approved, bytes, input: { action: 'prepare', packetPath, packetSha256: sha(bytes), expectedCommandDigest: commandDigest(plan, plan.target) } };
}

test('sealed preparation submits the approved file without policy transcription', async t => {
  const f = fixture(t), { executeJob } = require('./job-tool.cjs');
  const observed = [], result = await executeJob(f.input, async () => ({ async request(...args) {
    observed.push(args); return { id: 'fake-owned-job', phase: 'prepared', commandDigest: args[2] };
  } }), new AbortController().signal);
  assert.equal(observed.length, 1);
  assert.deepEqual(observed[0][0], { ...f.approved, action: 'job-prepare' });
  assert.equal(observed[0][2], f.input.expectedCommandDigest);
  assert.equal(result.details.commandDigest, f.input.expectedCommandDigest);
  assert.equal(result.details.packetAdmission.packetSha256, f.input.packetSha256);
  assert.equal(result.details.packetAdmission.identity.nlink, '1');
  assert.equal(result.details.packetAdmission.compiledPolicySha256, sha(planRequest(observed[0][0]).args[1]));
});

test('the actual altered-library-policy pattern is rejected before even creating a broker', async t => {
  const f = fixture(t), { executeJob } = require('./job-tool.cjs');
  const altered = { ...f.approved, policy: f.approved.policy.replace('1.25.0_1', '1.22.1').replace('(allow file-read* (literal "/approved/libnghttp3"))', '') };
  fs.writeFileSync(f.input.packetPath, JSON.stringify(altered) + '\n');
  let brokers = 0;
  const getter = async () => { brokers++; throw new Error('must not start'); };
  await assert.rejects(executeJob(f.input, getter), /packet fingerprint/iu);
  assert.equal(brokers, 0);
  f.input.packetSha256 = sha(fs.readFileSync(f.input.packetPath));
  await assert.rejects(executeJob(f.input, getter), /command fingerprint/iu);
  assert.equal(brokers, 0, 'rehashing altered settings does not replace independent command approval');
});

const rejectedCases = [
  ['inline policy override', f => { f.input.policy = f.approved.policy; }],
  ['inline arguments override', f => { f.input.args = []; }],
  ['packet on run', f => { f.input.action = 'run'; }],
  ['packet on status', f => { f.input.action = 'status'; }],
  ['packet on stop', f => { f.input.action = 'stop'; }],
  ['empty path', f => { f.input.packetPath = ''; }],
  ['relative path', f => { f.input.packetPath = 'prepare.json'; }],
  ['missing packet hash', f => { delete f.input.packetSha256; }],
  ['invalid command digest', f => { f.input.expectedCommandDigest = 'bad'; }],
  ['shared parent', f => { fs.chmodSync(f.root, 0o755); }],
  ['shared file', f => { fs.chmodSync(f.input.packetPath, 0o644); }],
  ['hardlinked file', f => { fs.linkSync(f.input.packetPath, join(f.root, 'link')); }],
  ['aliased file', f => { const path = join(f.root, 'alias'); fs.symlinkSync(f.input.packetPath, path); f.input.packetPath = path; }],
  ['directory leaf', f => { fs.unlinkSync(f.input.packetPath); fs.mkdirSync(f.input.packetPath, { mode: 0o700 }); }],
  ['empty file', f => { fs.truncateSync(f.input.packetPath, 0); }],
  ['oversized file', f => { fs.truncateSync(f.input.packetPath, 1048577); }],
  ['malformed JSON', f => { fs.writeFileSync(f.input.packetPath, '{'); }],
  ['invalid UTF-8', f => { fs.writeFileSync(f.input.packetPath, Buffer.from([0xff])); }],
  ['primitive packet', f => { fs.writeFileSync(f.input.packetPath, 'null'); }],
  ['extra packet field', f => { fs.writeFileSync(f.input.packetPath, JSON.stringify({ ...f.approved, extra: true })); }],
  ['non-prepare packet', f => { fs.writeFileSync(f.input.packetPath, JSON.stringify({ ...f.approved, action: 'run' })); }],
  ['invalid target', f => { fs.writeFileSync(f.input.packetPath, JSON.stringify({ ...f.approved, executable: 'node' })); }],
  ['weakened policy', f => { fs.writeFileSync(f.input.packetPath, JSON.stringify({ ...f.approved, policy: '(version 1)(allow default)' })); }],
];
for (const [name, mutate] of rejectedCases) test(`sealed preparation rejects ${name} without a broker`, async t => {
  const f = fixture(t), { executeJob } = require('./job-tool.cjs');
  mutate(f);
  if (fs.existsSync(f.input.packetPath) && fs.statSync(f.input.packetPath).isFile() && !['missing packet hash', 'empty file', 'oversized file'].includes(name)) {
    f.input.packetSha256 = sha(fs.readFileSync(f.input.packetPath));
  }
  let brokers = 0;
  await assert.rejects(executeJob(f.input, async () => { brokers++; throw new Error('broker reached'); }));
  assert.equal(brokers, 0);
});

for (const change of ['replacement', 'content', 'parent permissions', 'hardlink', 'short read'])
  test(`sealed preparation rejects ${change} during the held read`, async t => {
    const f = fixture(t), { executeJob } = require('./job-tool.cjs'), original = fs.readSync;
    let changed = false, brokers = 0;
    fs.readSync = (...args) => {
      if (change === 'short read') return 0;
      const count = original(...args);
      if (!changed) {
        changed = true;
        if (change === 'replacement') { fs.renameSync(f.input.packetPath, join(f.root, 'old')); fs.writeFileSync(f.input.packetPath, f.bytes, { mode: 0o600 }); }
        else if (change === 'content') fs.appendFileSync(f.input.packetPath, ' ');
        else if (change === 'parent permissions') fs.chmodSync(f.root, 0o755);
        else fs.linkSync(f.input.packetPath, join(f.root, 'link'));
      }
      return count;
    };
    try { await assert.rejects(executeJob(f.input, async () => { brokers++; throw new Error('broker reached'); }), /changed|incomplete/iu); }
    finally { fs.readSync = original; }
    assert.equal(brokers, 0);
  });

test('legacy inline preparation and stop retain their public behavior', async () => {
  const { executeJob } = require('./job-tool.cjs'), seen = [];
  const getter = async () => ({ request: async payload => { seen.push(payload); return payload.action === 'job-stop'
    ? { phase: 'failed', error: 'explicit stop' } : { phase: 'prepared' }; } });
  assert.equal((await executeJob(request(), getter)).isError, false);
  assert.deepEqual(seen[0], { ...request(), action: 'job-prepare' });
  assert.equal((await executeJob({ action: 'stop', id: 'owned' }, getter)).isError, false);
});

test('an already cancelled sealed preparation never creates a broker', async t => {
  const f = fixture(t), { executeJob } = require('./job-tool.cjs'); let brokers = 0;
  await assert.rejects(executeJob(f.input, async () => { brokers++; }, AbortSignal.abort(new Error('cancelled'))), /cancelled/u);
  assert.equal(brokers, 0);
});
