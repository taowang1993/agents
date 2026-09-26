// Real OS evidence. Run in normal Terminal, or after Pi reload supplies the capability.
const test = require('node:test');
const assert = require('node:assert/strict');
const { request } = require('node:http');
const { execFileSync } = require('node:child_process');
const { readFileSync, mkdtempSync, writeFileSync, rmSync, realpathSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createServer } = require('node:net');
const { startSystemBroker } = require('./system.cjs');
function call(config, payload) {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: config.socket, path: '/', method: 'POST', headers: { authorization: `Bearer ${config.token}`, connection: 'close' } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; }); res.on('error', reject);
      res.on('end', () => { try { const result = JSON.parse(text); if (res.statusCode !== 200) throw new Error(result.error); resolve(result); } catch (error) { reject(error); } });
    });
    req.on('error', reject); req.end(JSON.stringify(payload));
  });
}
test('native broker preserves data, network and GUI denials, process inspection and descendant cleanup', { skip: process.platform !== 'darwin', timeout: 30000 }, async () => {
  const broker = process.env.PI_GUARDED_SYSTEM ? undefined : await startSystemBroker();
  const config = JSON.parse(readFileSync(process.env.PI_GUARDED_SYSTEM ?? broker.configPath, 'utf8'));
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'guard-native-')));
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'guard-secret-')));
  const listener = createServer(socket => socket.destroy());
  try {
    const snapshot = await call(config, { action: 'processes' });
    assert.equal(snapshot.code, 0);
    assert.match(snapshot.stdout, new RegExp(`^\\s*${process.pid}\\s`, 'm'));
    const source = join(root, 'probe.c'), probe = join(root, 'probe');
    writeFileSync(source, '#include <mach/mach.h>\n#include <servers/bootstrap.h>\n#include <stdio.h>\nint main(){mach_port_t p=MACH_PORT_NULL;printf("%d\\n",bootstrap_look_up(bootstrap_port,"com.apple.windowserver.active",&p));return 0;}');
    execFileSync('clang', [source, '-o', probe]);
    const secret = join(outside, 'secret'); writeFileSync(secret, 'outside');
    await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
    const policy = `(version 1)(deny default)(allow process*)(allow file-read*)(deny file-read-data (subpath "${outside}"))(allow mach-lookup)(allow sysctl-read)(allow file-write* (subpath "${root}") (literal "/dev/null"))`;
    const input = { action: 'sandbox', policy, executable: process.execPath, args: [], cwd: root, env: { PATH: process.env.PATH }, timeoutMs: 5000, maxBuffer: 1024 * 1024 };
    const script = [
      "const a=require('node:assert/strict'),f=require('node:fs'),c=require('node:child_process'),n=require('node:net');",
      `a.throws(()=>f.readFileSync(${JSON.stringify(secret)}),e=>e.code==='EPERM'||e.code==='EACCES');`,
      `a.notEqual(c.execFileSync(${JSON.stringify(probe)},{encoding:'utf8'}).trim(),'0');`,
      `f.writeFileSync(${JSON.stringify(join(root, 'written'))},'inside');`,
      `const socket=n.connect(${listener.address().port},'127.0.0.1');`,
      "socket.on('connect',()=>{socket.destroy();throw new Error('Network escape');});socket.on('error',e=>{a.ok(['EPERM','EACCES'].includes(e.code));console.log('data/network/GUI denied');});",
    ].join('\n');
    const result = await call(config, { ...input, args: ['-e', script] });
    assert.equal(result.code, 0, result.stderr); assert.match(result.stdout, /data\/network\/GUI denied/);
    assert.equal(readFileSync(join(root, 'written'), 'utf8'), 'inside');
    const exit = await call(config, { ...input, args: ['-e', 'process.exit(7)'] }); assert.equal(exit.code, 7);
    const background = await call(config, { ...input, args: ['-e', "const c=require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log(c.pid);c.unref();"] });
    assert.equal(background.code, 0, background.stderr);
    const pid = Number(background.stdout.trim()); assert.ok(Number.isSafeInteger(pid) && pid > 0);
    assert.doesNotMatch((await call(config, { action: 'processes' })).stdout, new RegExp(`^\\s*${pid}\\s`, 'm'));
    await assert.rejects(call(config, { ...input, timeoutMs: 100, args: ['-e', 'setInterval(()=>{},1000)'] }), /timed out/);
    await assert.rejects(call(config, { ...input, maxBuffer: 128, args: ['-e', 'console.log("x".repeat(1024))'] }), /output limit/);
  } finally {
    await new Promise(resolve => listener.close(resolve));
    await broker?.close();
    rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true });
  }
});
