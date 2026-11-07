const fs = require('node:fs');
const { dirname, isAbsolute, resolve } = require('node:path');
const { createHash } = require('node:crypto');
const { planRequest } = require('./system.cjs');
const { commandDigest } = require('./jobs.cjs');
const packetKeys = ['packetPath', 'packetSha256', 'expectedCommandDigest'];
const tuple = stat => Object.fromEntries(['dev', 'ino', 'uid', 'gid', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'].map(key => [key, String(stat[key])]));
const rootTuple = stat => Object.fromEntries(['dev', 'ino', 'uid', 'gid', 'mode'].map(key => [key, String(stat[key])]));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (condition, message) => { if (!condition) throw new Error(message); };

function readPacket(input) {
  check(input.action === 'prepare' && Object.keys(input).sort().join(',') === ['action', ...packetKeys].sort().join(','), 'Sealed preparation forbids inline overrides and non-prepare actions');
  const path = input.packetPath;
  check(typeof path === 'string' && path.length <= 4096 && isAbsolute(path) && resolve(path) === path, 'Invalid canonical packet path');
  for (const key of ['packetSha256', 'expectedCommandDigest']) check(typeof input[key] === 'string' && /^[a-f0-9]{64}$/.test(input[key]), 'Invalid approved packet/command fingerprint');
  check(fs.realpathSync.native(path) === path, 'Packet aliases are not allowed');
  const parent = dirname(path), directory = fs.lstatSync(parent, { bigint: true });
  check(directory.isDirectory() && directory.uid === BigInt(process.getuid()) && (directory.mode & 0o777n) === 0o700n, 'Packet requires an owned private 0700 directory');
  const before = fs.lstatSync(path, { bigint: true });
  check(before.isFile() && before.uid === BigInt(process.getuid()) && before.nlink === 1n && (before.mode & 0o777n) === 0o600n, 'Packet requires an owned singleton 0600 regular file');
  check(before.size > 0n && before.size <= 1048576n, 'Packet byte limit exceeded or empty packet');
  const identity = tuple(before), same = stat => check(JSON.stringify(tuple(stat)) === JSON.stringify(identity), 'Packet identity changed');
  const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  let bytes;
  try {
    same(fs.fstatSync(fd, { bigint: true }));
    bytes = Buffer.alloc(Number(before.size));
    let offset = 0;
    while (offset < bytes.length) {
      const count = fs.readSync(fd, bytes, offset, bytes.length - offset, null);
      check(count > 0, 'Incomplete packet'); offset += count;
    }
    same(fs.fstatSync(fd, { bigint: true })); same(fs.lstatSync(path, { bigint: true }));
    check(fs.realpathSync.native(path) === path && JSON.stringify(rootTuple(fs.lstatSync(parent, { bigint: true }))) === JSON.stringify(rootTuple(directory)), 'Packet directory changed');
  } finally { fs.closeSync(fd); }
  check(sha(bytes) === input.packetSha256, 'Approved packet fingerprint mismatch');
  const packet = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  check(packet !== null && typeof packet === 'object' && !Array.isArray(packet) && packet.action === 'prepare', 'Packet must contain one exact prepare request');
  const request = { ...packet, action: 'job-prepare' }, plan = planRequest(request), digest = commandDigest(plan, plan.target);
  check(digest === input.expectedCommandDigest, 'Approved command fingerprint mismatch');
  return { request, admission: { packetPath: path, packetSha256: input.packetSha256, identity, commandDigest: digest, compiledPolicySha256: sha(plan.args[1]) } };
}

async function executeJob(input, getSystem, signal) {
  // Presence, not truthiness: an invalid sealed request must never fall back inline.
  const sealed = packetKeys.some(key => Object.hasOwn(input, key));
  const { request, admission } = sealed ? readPacket(input) : { request: { ...input, action: `job-${input.action}` } };
  signal ??= new AbortController().signal;
  signal.throwIfAborted();
  const raw = await (await getSystem()).request(request, signal, admission?.commandDigest);
  const result = admission ? { ...raw, packetAdmission: admission } : raw;
  return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result,
    isError: result.cleanupFailed === true || (input.action !== 'stop'
      && (Boolean(result.error) || (result.phase === 'finished' && result.code !== 0))) };
}
module.exports = { executeJob };
