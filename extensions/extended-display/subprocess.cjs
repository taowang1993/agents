const { PROFILE } = require('./guard.cjs');
function installSubprocessGuard(childProcess, workers) {
  for (const method of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
    const original = childProcess[method].bind(childProcess);
    childProcess[method] = (file, args, ...rest) => {
      if (!Array.isArray(args)) { if (args !== undefined) rest.unshift(args); args = []; }
      if (rest.some(value => value && typeof value === 'object' && value.shell)) throw new Error('Unmanaged subprocess shells are disabled in GUI verification.');
      return original('/usr/bin/sandbox-exec', ['-p', PROFILE, file, ...args], ...rest);
    };
  }
  for (const method of ['exec', 'execSync', 'fork']) childProcess[method] = () => { throw new Error('Unmanaged subprocess launch disabled in GUI verification; use spawn/execFile.'); };
  if (workers) workers.Worker = class { constructor() { throw new Error('Node workers are unsupported in Obsidian verification; they do not inherit the GUI guard.'); } };
  require('node:module').syncBuiltinESMExports();
}
module.exports = { installSubprocessGuard };
