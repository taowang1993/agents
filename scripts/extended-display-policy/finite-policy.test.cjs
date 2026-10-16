// Pure request planning only: no broker, SDK, job, app, or native command.
const test = require('node:test');
const assert = require('node:assert/strict');
const { planRequest } = require('../../extensions/extended-display/system.cjs');
const { GUI_DENIALS } = require('../../extensions/extended-display/guard.cjs');
const header = '(version 1)(deny default)';
const request = policy => ({
  action: 'job-prepare', policy, executable: '/opt/reviewed/node', args: ['--version'],
  cwd: '/private/reviewed-attempt', env: { PATH: '/usr/bin:/bin' }, timeoutMs: 1000, maxBuffer: 4096,
});

test('finite worker permissions remain exact and retain the unconditional GUI denials', () => {
  const policy = header + '(allow process-fork)(allow file-read-metadata)'
    + '(allow process-exec (literal "/opt/reviewed/node") (literal "/usr/bin/env") (literal "/bin/ps"))';
  const input = request(policy);
  const plan = planRequest(input);
  assert.equal(plan.kind, 'job-prepare');
  assert.equal(plan.command, '/usr/bin/sandbox-exec');
  assert.equal(plan.args[1], policy + '\n' + GUI_DENIALS);
  assert.deepEqual(plan.args.slice(2, 4), ['/usr/bin/env', '-i']);
  assert.deepEqual(plan.target, {
    executable: input.executable, args: input.args, cwd: input.cwd, env: input.env,
  });
  assert.doesNotMatch(plan.args[1], /\(allow process\*\)|\(allow default\)/);
});

for (const clause of [
  '(allow process-fork)', '(deny process-fork)',
  '(allow file-read-metadata)', '(deny file-read-metadata)',
  '(allow process-exec (literal "/bin/ps"))',
  '(deny process-exec (literal "/bin/ps"))',
  '(allow process-exec (literal "/a path/with spaces") (literal "/非英語/node"))',
  String.raw`(allow process-exec (literal "/tmp/a\"b\\c"))`,
]) test(`finite policy preserves the exact clause: ${clause}`, () => {
  const policy = header + clause;
  assert.equal(planRequest(request(policy)).args[1], policy + '\n' + GUI_DENIALS);
});

for (const clause of [
  '(allow process-exec)', '(deny process-exec)',
  '(allow process-exec (subpath "/"))',
  '(allow process-exec (regex ".*"))',
  '(allow process-exec (literal "/bin/ps") (subpath "/"))',
  '(allow process-exec (literal "/bin/ps") (regex ".*"))',
  '(allow process-exec "/bin/ps")', '(allow process-exec (literal /bin/ps))',
  '(allow process-exec (literal "bin/ps"))', '(allow process-exec (literal ""))',
  '(allow process-exec (literal "/bin/ps") (literal "relative"))',
  '(allow process-exec (literal "/bin/ps"))(allow default)',
  '(allow process-exec (literal "/bin/ps"))(import "system.sb")',
  '(allow process-exec (literal "/bin/ps"))(define x (system "open -a Safari"))',
  '(allow process-exec (literal "/bin/ps") (with no-report))',
  '(allow process-exec (literal "/bin/ps")); comment',
  String.raw`(allow process-exec (literal "/tmp/bad\q"))`,
  '(allow process-exec (literal "/tmp/a\nb"))',
  '(allow process-exec (literal "/tmp/a\0b"))',
  '(allow process-fork (literal "/bin/ps"))',
  '(allow file-read-metadata (subpath "/"))',
  '(allow signal)', '(allow signal (target others))',
]) test(`finite policy rejects an unsupported grant: ${JSON.stringify(clause)}`, () => {
  assert.throws(() => planRequest(request(header + clause)), /policy/i);
});

test('finite grants cannot override the mandatory final GUI and Apple Event denials', () => {
  const policy = header + '(allow process-exec (literal "/Applications/Electron.app/Contents/MacOS/Electron"))'
    + '(allow mach-lookup)(allow file-read*)(allow signal (target same-sandbox))';
  const compiled = planRequest(request(policy)).args[1];
  assert.equal(compiled, policy + '\n' + GUI_DENIALS);
  assert.match(GUI_DENIALS, /\(deny mach-lookup/);
  assert.match(GUI_DENIALS, /\(deny appleevent-send\)/);
  assert.ok(GUI_DENIALS.includes(String.raw`^com\.apple\.windowserver`));
});

test('finite policy retains the deny-default header and the original size bound', () => {
  for (const policy of [
    '(version 1)(allow default)(allow process-fork)',
    '(version 1)(allow process-fork)',
    '(deny default)(allow process-fork)',
    header + ' '.repeat(65536),
  ]) assert.throws(() => planRequest(request(policy)), /policy/i);
});
