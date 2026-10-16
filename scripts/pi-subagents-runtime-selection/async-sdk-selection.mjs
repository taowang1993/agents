import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const COMMON = Object.freeze({
  projectionVersion: 1,
  scope: 'normal-async-launch-sdk-selection',
  loadedSdkBytesVerified: false,
});
const MANIFEST_LIMIT = 64 * 1024;
const IDENTITY_FIELDS = ['dev', 'ino', 'uid', 'gid', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'];
const identity = (stat) => IDENTITY_FIELDS.map((key) => String(stat[key])).join(':');
const unavailable = (reason) => ({ ...COMMON, status: 'unavailable', reason });

function readManifest(file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const before = fs.fstatSync(fd, { bigint: true });
    if (!before.isFile() || before.size > BigInt(MANIFEST_LIMIT)) throw Error('Unsupported manifest');
    const buffer = Buffer.alloc(MANIFEST_LIMIT + 1);
    let used = 0;
    while (used < buffer.length) {
      const count = fs.readSync(fd, buffer, used, buffer.length - used, used);
      if (count === 0) break;
      used += count;
    }
    const after = fs.fstatSync(fd, { bigint: true });
    const named = fs.lstatSync(file, { bigint: true });
    if (used !== Number(before.size) || identity(before) !== identity(after) || identity(before) !== identity(named)) {
      throw Error('Manifest changed during read');
    }
    const bytes = buffer.subarray(0, used);
    const manifest = JSON.parse(bytes.toString('utf8'));
    if (manifest?.name !== '@earendil-works/pi-coding-agent' || typeof manifest.version !== 'string' || !manifest.version.trim() || manifest.version.length > 128) {
      throw Error('Invalid SDK manifest');
    }
    return { version: manifest.version, sha256: createHash('sha256').update(bytes).digest('hex'), identity: identity(before) };
  } finally {
    fs.closeSync(fd);
  }
}

export function appendAsyncSdkSelection(action, result, readSelection) {
  if (action !== 'get' || result.isError) return result;
  const selection = readSelection();
  const text = `Async SDK Selection (Not Loaded-Byte Verification)\n${JSON.stringify(selection)}`;
  const [first, ...rest] = result.content;
  // The custom management renderer displays only the first content block.
  return {
    ...result,
    content: first?.type === 'text'
      ? [{ ...first, text: `${first.text}\n\n${text}` }, ...rest]
      : [{ type: 'text', text }, ...result.content],
    details: { ...result.details, asyncSdkSelection: selection },
  };
}

// The caller supplies its existing module-cached launch root, not a new resolution.
export function createAsyncSdkSelection(cachedRoot) {
  if (typeof cachedRoot !== 'string' || !path.isAbsolute(cachedRoot)) {
    return () => unavailable('invalid-cached-root');
  }
  const manifestPath = path.join(cachedRoot, 'package.json');
  let captured;
  try {
    captured = readManifest(manifestPath);
  } catch {
    return () => unavailable('manifest-unavailable');
  }
  return (binaryHostSelected = false) => {
    if (binaryHostSelected) return unavailable('binary-host-selected');
    try {
      const current = readManifest(manifestPath);
      if (current.identity !== captured.identity || current.sha256 !== captured.sha256) return unavailable('manifest-changed');
      return {
        ...COMMON,
        status: 'selected',
        sdkPackageRoot: cachedRoot,
        sdkVersion: captured.version,
        manifestPath,
        manifestSha256: captured.sha256,
      };
    } catch {
      return unavailable('manifest-unavailable');
    }
  };
}
