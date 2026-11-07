const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { readFileSync, realpathSync, existsSync } = require('node:fs');
const { join } = require('node:path');

test('shell hooks retain Seatbelt and attach only a private session capability, revoked on shutdown', async () => {
  const root = JSON.parse(execFileSync('pnpm', ['list', '-g', '@earendil-works/pi-coding-agent', '--depth', '0', '--json'], { encoding: 'utf8' }))[0].dependencies['@earendil-works/pi-coding-agent'].path;
  const sdk = createRequire(realpathSync(join(root, 'package.json')));
  const jiti = sdk('jiti').createJiti(__filename, { alias: { typebox: sdk.resolve('typebox'), '@earendil-works/pi-coding-agent': join(root, 'dist/index.js') } });
  const { default: extension } = await jiti.import(join(__dirname, 'index.ts'));
  const hooks = new Map(), tools = new Map();
  await extension({ on: (name, handler) => hooks.set(name, handler), registerTool: tool => tools.set(tool.name, tool) });
  let configPath;
  try {
    const job = tools.get('guarded_job');
    assert.ok(job, 'the owned headless-job controls must be a registered tool');
    assert.equal(job.parameters.type, 'object', 'tool providers require an object-shaped arguments schema');
    assert.equal(job.parameters.properties.packetPath.type, 'string');
    assert.equal(job.parameters.properties.packetSha256.pattern, '^[a-f0-9]{64}$');
    await assert.rejects(job.execute('sealed-fields-never-fall-back', { action: 'prepare', packetPath: '' }), /Sealed preparation/u);
    assert.equal(await hooks.get('tool_call')({ toolName: 'guarded_job', input: { action: 'status', id: '00000000-0000-0000-0000-000000000000' } }), undefined);
    await assert.rejects(job.execute('unknown-headless-job', { action: 'status', id: '00000000-0000-0000-0000-000000000000' }), /Unknown owned job ID/u);
    const launcher = tools.get('extended_display');
    assert.equal(launcher.parameters.properties.vault.type, 'string');
    assert.match(launcher.parameters.properties.entry.description, /Obsidian\.app/u);
    await assert.rejects(launcher.execute('native-executable-rejected', { action: 'launch', executable: '/bin/sh' }), /generic Electron runtime/u);
    const input = { command: 'printf safely' };
    await hooks.get('tool_call')({ toolName: 'bash', input });
    assert.ok(input.command.startsWith('/usr/bin/sandbox-exec -p '));
    assert.match(input.command, /deny appleevent-send/);
    configPath = input.command.match(/\/[^'\s]+\/config\.json/)[0];
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    assert.match(config.token, /^[a-f0-9]{64}$/);
    assert.ok(!input.command.includes(config.token));
    assert.ok(existsSync(config.socket));
    const once = input.command;
    await hooks.get('tool_call')({ toolName: 'bash', input });
    assert.equal(input.command, once, 'do not nest the guard on repeated hook delivery');
    assert.equal((await hooks.get('tool_call')({ toolName: 'mcp', input: { tool: 'exec' } })).block, true);
  } finally { await hooks.get('session_shutdown')(); }
  assert.equal(existsSync(configPath), false);
});
