// Obsidian enables renderer Node. Install these before any of its renderer code.
require('./subprocess.cjs').installSubprocessGuard(require('node:child_process'), require('node:worker_threads'));
const shell = require('electron').shell;
for (const method of ['openExternal', 'openPath', 'showItemInFolder', 'trashItem']) {
  shell[method] = () => { throw new Error('Native shell operations are disabled in guarded Obsidian verification.'); };
}
