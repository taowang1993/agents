const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, rmSync, truncateSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { isObsidianEntry, prepareObsidian } = require('./obsidian.cjs');

test('recognizes only the installed Obsidian archive, never a native executable or unrelated app', () => {
  assert.equal(isObsidianEntry('/Applications/Obsidian.app/Contents/Resources/app.asar'), true);
  assert.equal(isObsidianEntry('/Users/example/Applications/Obsidian.app/Contents/Resources/app.asar'), true);
  for (const entry of [undefined, '/Applications/Obsidian.app/Contents/MacOS/Obsidian', '/Applications/Other.app/Contents/Resources/app.asar', '/tmp/Obsidian.app/Contents/Resources/obsidian.asar', './Obsidian.app/Contents/Resources/app.asar']) {
    assert.equal(isObsidianEntry(entry), false, entry);
  }
});

test('seeds a fresh dark vault without importing settings or editing the source fixture', () => {
  const root = mkdtempSync(join(tmpdir(), 'obsidian-adapter-'));
  const source = mkdtempSync(join(tmpdir(), 'obsidian-fixture-'));
  const entry = join(root, 'Obsidian.app/Contents/Resources/app.asar');
  mkdirSync(entry, { recursive: true });
  writeFileSync(join(entry, 'package.json'), JSON.stringify({ name: 'obsidian', main: 'main.js', version: '1.13.7' }));
  mkdirSync(join(source, 'Attachments'));
  mkdirSync(join(source, '.obsidian/plugins'), { recursive: true });
  writeFileSync(join(source, 'Note.md'), '# Original\n');
  writeFileSync(join(source, 'Attachments/photo.png'), 'pixels');
  writeFileSync(join(source, '.obsidian/plugins/plugin.js'), 'throw Error("must not run")');
  const paths = new Map([['userData', join(root, 'user-data')]]);
  mkdirSync(paths.get('userData'));
  const app = { setPath: (key, path) => paths.set(key, path), getPath: key => paths.get(key), setAppPath: path => { app.path = path; }, setName: name => { app.name = name; } };
  const os = { homedir: () => '/real/home' };
  const home = process.env.HOME;
  try {
    const result = prepareObsidian({ app }, { root, entry, vault: source }, os);
    assert.equal(result.version, '1.13.7');
    assert.equal(app.getVersion(), '1.13.7');
    assert.equal(app.path, entry);
    assert.equal(app.name, 'Obsidian');
    assert.equal(os.homedir(), root, 'the CLI socket must not share the user home');
    assert.equal(process.env.HOME, home, 'never replace the real process HOME');
    assert.equal(paths.get('home'), root);
    assert.ok(paths.get('documents').startsWith(root + '/'));
    assert.ok(paths.get('desktop').startsWith(root + '/'));
    assert.equal(readFileSync(join(result.vault, 'Note.md'), 'utf8'), '# Original\n');
    assert.equal(readFileSync(join(result.vault, 'Attachments/photo.png'), 'utf8'), 'pixels');
    assert.equal(existsSync(join(result.vault, '.obsidian/plugins')), false);
    assert.equal(JSON.parse(readFileSync(join(result.vault, '.obsidian/appearance.json'))).theme, 'obsidian');
    assert.deepEqual(JSON.parse(readFileSync(join(result.vault, '.obsidian/community-plugins.json'))), []);
    const registry = JSON.parse(readFileSync(join(root, 'user-data/obsidian.json')));
    assert.equal(registry.updateDisabled, true);
    assert.deepEqual(Object.values(registry.vaults).map(v => [v.path, v.open]), [[result.vault, true]]);
    writeFileSync(join(result.vault, 'Note.md'), '# Edited Copy\n');
    assert.equal(readFileSync(join(source, 'Note.md'), 'utf8'), '# Original\n');
  } finally { rmSync(root, { recursive: true, force: true }); rmSync(source, { recursive: true, force: true }); }
});

test('rejects wrong archive metadata, symbolic links and non-directory vault fixtures', () => {
  const root = mkdtempSync(join(tmpdir(), 'obsidian-invalid-'));
  const source = join(root, 'source');
  const entry = join(root, 'Obsidian.app/Contents/Resources/app.asar');
  mkdirSync(entry, { recursive: true }); mkdirSync(source);
  const config = { root, entry, vault: source };
  const app = { getPath: () => join(root, 'user-data'), setPath() {}, setAppPath() {}, setName() {} };
  try {
    writeFileSync(join(entry, 'package.json'), JSON.stringify({ name: 'other', main: 'main.js', version: '1.0.0' }));
    assert.throws(() => prepareObsidian({ app }, config, {}), /Obsidian.*metadata/i);
    writeFileSync(join(entry, 'package.json'), JSON.stringify({ name: 'obsidian', main: 'main.js', version: '1.13.7' }));
    writeFileSync(join(source, 'Note.md'), 'keep');
    assert.throws(() => prepareObsidian({ app }, { ...config, vault: join(source, 'Note.md') }, {}), /directory/i);
    assert.throws(() => prepareObsidian({ app }, { ...config, vault: root }, {}), /contain.*launch root/i);
    symlinkSync(join(source, 'Note.md'), join(source, 'linked.md'));
    assert.throws(() => prepareObsidian({ app }, config, {}), /symbolic link/i);
    assert.equal(readFileSync(join(source, 'Note.md'), 'utf8'), 'keep');
    rmSync(join(source, 'linked.md'));
    truncateSync(join(source, 'Note.md'), 100 * 1024 * 1024 + 1);
    assert.throws(() => prepareObsidian({ app }, config, {}), /verification limit/i);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('launcher keeps the generic bootstrap first and forwards only an isolated Obsidian fixture', async () => {
  const { EventEmitter } = require('node:events');
  const { runInNewContext } = require('node:vm');
  const root = mkdtempSync(join(tmpdir(), 'obsidian-launch-test-'));
  const executable = join(root, 'Electron.app/Contents/MacOS/Electron');
  const entry = join(root, 'Obsidian.app/Contents/Resources/app.asar');
  mkdirSync(join(root, 'Electron.app/Contents/MacOS'), { recursive: true });
  mkdirSync(join(root, 'Obsidian.app/Contents/Resources'), { recursive: true });
  writeFileSync(executable, 'not an executable'); writeFileSync(entry, 'not an archive');
  const calls = [], artifacts = [];
  const childProcess = {
    execFileSync: () => '\n', // no real ps or processes in this launcher-plan test
    spawn(file, args, options) {
      const config = JSON.parse(options.env.PI_EXTENDED_DISPLAY_CONFIG);
      calls.push({ file, args, options, config }); artifacts.push(config.root);
      writeFileSync(config.report, JSON.stringify({ ready: true, port: config.port }));
      return Object.assign(new EventEmitter(), { pid: 424242, exitCode: null, signalCode: null });
    },
  };
  const module = { exports: {} };
  runInNewContext(readFileSync(join(__dirname, 'runner.cjs'), 'utf8'), {
    module, __dirname, require: name => name === 'node:child_process' ? childProcess : require(name), process,
    setTimeout, clearTimeout, setInterval, clearInterval,
  });
  const { startRun, stopRun } = module.exports;
  let run;
  try {
    await assert.rejects(startRun({ executable: entry }), /generic Electron runtime/i);
    await assert.rejects(startRun({ executable, entry, url: 'https://example.com' }), /not both/i);
    await assert.rejects(startRun({ executable, vault: root }), /only.*Obsidian/i);
    assert.equal(calls.length, 0);
    ({ run } = await startRun({ executable, entry, vault: root }));
    const call = calls[0];
    assert.equal(call.args[0], '--use-mock-keychain');
    assert.match(call.args[1], /^--user-data-dir=.*\/user-data$/u);
    assert.equal(call.args[2], join(__dirname, 'bootstrap.cjs'));
    assert.equal(call.config.vault, root);
    assert.ok(call.config.entry.endsWith('/Obsidian.app/Contents/Resources/app.asar'));
    assert.equal(call.options.env.HOME, process.env.HOME);
    assert.equal(call.options.env.NODE_OPTIONS, undefined);
    assert.equal(call.options.env.ELECTRON_RUN_AS_NODE, undefined);
  } finally {
    if (run) await stopRun(run);
    for (const artifact of artifacts) rmSync(artifact, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});
