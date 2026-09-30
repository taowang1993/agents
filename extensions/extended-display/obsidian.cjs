const { isAbsolute, join, relative, sep } = require('node:path');
const { readFileSync, writeFileSync, mkdirSync, cpSync, lstatSync, realpathSync } = require('node:fs');

function isObsidianEntry(entry) {
  return typeof entry === 'string' && isAbsolute(entry) && entry.endsWith('/Obsidian.app/Contents/Resources/app.asar');
}

// Read the installed archives; never copy/patch the application or its user profile.
function prepareObsidian({ app }, config, os = require('node:os')) {
  if (!isObsidianEntry(config.entry)) throw new Error('Use Obsidian.app/Contents/Resources/app.asar as the guarded entry.');
  const pkg = JSON.parse(readFileSync(join(config.entry, 'package.json'), 'utf8'));
  if (pkg.name !== 'obsidian' || pkg.main !== 'main.js' || !/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error('Unsupported Obsidian archive metadata.');
  const vault = join(config.root, 'vault');
  if (config.vault) {
    if (!isAbsolute(config.vault) || !lstatSync(config.vault).isDirectory()) throw new Error('Obsidian vault fixture must be an absolute directory, not a symbolic link.');
    const inside = relative(realpathSync(config.vault), realpathSync(config.root));
    if (!inside || (!inside.startsWith('..' + sep) && inside !== '..' && !isAbsolute(inside))) throw new Error('Vault fixture must not contain the isolated launch root.');
    let entries = 0, bytes = 0;
    cpSync(config.vault, vault, { recursive: true, filter(source) {
      const name = relative(config.vault, source);
      if (name === '.obsidian' || name.startsWith('.obsidian' + sep)) return false;
      const stat = lstatSync(source);
      if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) throw new Error('Vault fixtures cannot contain symbolic links or special files.');
      bytes += stat.isFile() ? stat.size : 0;
      if (++entries > 10000 || bytes > 100 * 1024 * 1024 || name.split(sep).length > 32) throw new Error('Vault fixture exceeds the verification limit (100 MiB, 10000 entries, 32 levels).');
      return true;
    } });
  }
  mkdirSync(join(vault, '.obsidian'), { recursive: true });
  writeFileSync(join(vault, '.obsidian/appearance.json'), JSON.stringify({ theme: 'obsidian' }));
  writeFileSync(join(vault, '.obsidian/community-plugins.json'), '[]');
  writeFileSync(join(vault, '.obsidian/app.json'), JSON.stringify({ enablePlugin: false }));
  writeFileSync(join(app.getPath('userData'), 'obsidian.json'), JSON.stringify({
    updateDisabled: true, vaults: { '0000000000000001': { path: vault, ts: Date.now(), open: true } },
  }));
  // Obsidian's main process unlinks its CLI socket at os.homedir(), even with CLI
  // disabled. Isolate that API without changing HOME or touching the user socket.
  os.homedir = () => config.root;
  for (const key of ['home', 'documents', 'desktop']) {
    const path = key === 'home' ? config.root : join(config.root, key);
    mkdirSync(path, { recursive: true }); app.setPath(key, path);
  }
  app.setName('Obsidian');
  app.setAppPath(config.entry);
  app.getVersion = () => pkg.version;
  return { app: 'obsidian', entry: config.entry, version: pkg.version, vault, cliSocket: join(config.root, '.obsidian-cli.sock') };
}
module.exports = { isObsidianEntry, prepareObsidian };
