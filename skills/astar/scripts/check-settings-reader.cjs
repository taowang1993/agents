const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const skill = fs.readFileSync(path.join(__dirname, '..', 'SKILL.md'), 'utf8');
const match = skill.match(/\/usr\/bin\/perl -MJSON::PP -e '([\s\S]*?)'\s+"\$HOME\/Library\/Application Support\/astar\/settings\.json"/);
assert(match, 'Cannot find the documented settings reader');
const reader = match[1];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astar-reader-check-'));
const file = path.join(dir, 'settings.json');
const fields = ['defaultIp', 'winTunAddr', 'winTunGw', 'winTunMask'];
const fixed = {
  proxyModel: 3,
  defaultIp: { interfaces: 'en9', ip: '192.168.99.22' },
  winTunAddr: '20.0.0.2', winTunGw: '20.0.0.1', winTunMask: '255.255.255.0',
  secret: 'fixture-secret-do-not-print',
};
try {
  for (const settings of [{ proxyModel: 3, secret: fixed.secret }, fixed]) {
    const input = JSON.stringify(settings);
    fs.writeFileSync(file, input, { mode: 0o600 });
    const output = execFileSync('/usr/bin/perl', ['-MJSON::PP', '-e', reader, file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    assert.match(output, /^proxyModel: 3$/m);
    for (const key of fields) {
      const line = output.split('\n').find(line => line.startsWith(key + ': '));
      assert(line, 'Missing output for ' + key);
      const value = line.slice(key.length + 2);
      if (Object.hasOwn(settings, key)) assert.deepEqual(JSON.parse(value), settings[key]);
      else assert.equal(value, '[missing]');
    }
    assert(!output.includes(settings.secret), 'Reader leaked account data');
    assert.equal(fs.readFileSync(file, 'utf8'), input, 'Reader changed the settings');
  }
  fs.writeFileSync(file, '{invalid');
  assert.throws(() => execFileSync('/usr/bin/perl', ['-MJSON::PP', '-e', reader, file], { stdio: ['ignore', 'pipe', 'pipe'] }));
  console.log('PASS: missing and repaired fields, secret redaction, read-only behavior, and invalid JSON rejection.');
} finally {
  fs.unlinkSync(file);
  fs.rmdirSync(dir);
}
