import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { appendAsyncSdkSelection, createAsyncSdkSelection } from './async-sdk-selection.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-selection-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const manifest = path.join(root, 'package.json');
  const bytes = Buffer.from(JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '1.3.0' }));
  fs.writeFileSync(manifest, bytes);
  return { root, manifest, bytes };
}

test('reports the SDK root captured for normal async launches without importing it', (t) => {
  const { root, manifest, bytes } = fixture(t);
  const selection = createAsyncSdkSelection(root)();
  assert.deepEqual(selection, {
    projectionVersion: 1,
    scope: 'normal-async-launch-sdk-selection',
    status: 'selected',
    sdkPackageRoot: root,
    sdkVersion: '1.3.0',
    manifestPath: manifest,
    manifestSha256: createHash('sha256').update(bytes).digest('hex'),
    loadedSdkBytesVerified: false,
  });
});

test('keeps the captured root and returns independent metadata objects', (t) => {
  const first = fixture(t);
  const second = fixture(t);
  const read = createAsyncSdkSelection(first.root);
  createAsyncSdkSelection(second.root);
  const altered = read();
  altered.sdkPackageRoot = second.root;
  assert.equal(read().sdkPackageRoot, first.root);
});

test('marks a changed or replaced manifest unavailable instead of reporting a new version', (t) => {
  const { root, manifest, bytes } = fixture(t);
  const read = createAsyncSdkSelection(root);
  fs.writeFileSync(manifest, JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '9.0.0' }));
  const changed = read();
  assert.equal(changed.status, 'unavailable');
  assert.equal(changed.reason, 'manifest-changed');
  assert.equal(changed.sdkVersion, undefined);
  fs.unlinkSync(manifest);
  fs.writeFileSync(manifest, bytes);
  assert.equal(read().status, 'unavailable', 'same bytes at a different file identity are not the captured manifest');
});

test('does not report a selected SDK when its captured manifest disappears', (t) => {
  const { root, manifest } = fixture(t);
  const read = createAsyncSdkSelection(root);
  fs.unlinkSync(manifest);
  const selection = read();
  assert.equal(selection.status, 'unavailable');
  assert.equal(selection.reason, 'manifest-unavailable');
  assert.equal(selection.sdkVersion, undefined);
});

test('does not claim an npm SDK selection when the binary-host launch route is selected', (t) => {
  const { root } = fixture(t);
  const read = createAsyncSdkSelection(root);
  assert.equal(read(true).status, 'unavailable');
  assert.equal(read(true).reason, 'binary-host-selected');
  assert.equal(read(false).status, 'selected');
});

test('does not fall back or become verified when the initial selection is unavailable', (t) => {
  const { root, manifest } = fixture(t);
  fs.unlinkSync(manifest);
  const read = createAsyncSdkSelection(root);
  fs.writeFileSync(manifest, JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '1.3.0' }));
  assert.equal(read().status, 'unavailable');
  assert.equal(read().loadedSdkBytesVerified, false);
});

for (const invalid of [undefined, '', 'relative-sdk']) {
  test(`rejects an absent or relative cached SDK root: ${String(invalid)}`, () => {
    const selection = createAsyncSdkSelection(invalid)();
    assert.equal(selection.status, 'unavailable');
    assert.equal(selection.reason, 'invalid-cached-root');
  });
}

for (const [label, manifest] of [
  ['another package', { name: 'not-the-pi-sdk', version: '1.3.0' }],
  ['a missing version', { name: '@earendil-works/pi-coding-agent' }],
  ['a non-string version', { name: '@earendil-works/pi-coding-agent', version: 3 }],
  ['a blank version', { name: '@earendil-works/pi-coding-agent', version: ' ' }],
  ['an oversized version', { name: '@earendil-works/pi-coding-agent', version: 'x'.repeat(129) }],
  ['an array', []],
  ['null', null],
]) {
  test(`does not identify ${label} as the Pi SDK`, (t) => {
    const item = fixture(t);
    fs.writeFileSync(item.manifest, JSON.stringify(manifest));
    assert.equal(createAsyncSdkSelection(item.root)().status, 'unavailable');
  });
}

for (const kind of ['malformed', 'oversized', 'symlink', 'directory']) {
  test(`fails closed for a ${kind} manifest`, (t) => {
    const { root, manifest } = fixture(t);
    if (kind === 'malformed') fs.writeFileSync(manifest, '{');
    if (kind === 'oversized') fs.writeFileSync(manifest, JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '1.3.0', padding: 'x'.repeat(65536) }));
    if (kind === 'symlink') {
      fs.renameSync(manifest, `${manifest}.real`);
      fs.symlinkSync(`${manifest}.real`, manifest);
    }
    if (kind === 'directory') {
      fs.unlinkSync(manifest);
      fs.mkdirSync(manifest);
    }
    assert.equal(createAsyncSdkSelection(root)().status, 'unavailable');
  });
}

test('never imports or executes the selected package', (t) => {
  const { root } = fixture(t);
  const marker = path.join(root, 'sdk-executed');
  fs.writeFileSync(path.join(root, 'index.js'), `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'bad'); throw Error('SDK must not execute');`);
  assert.equal(createAsyncSdkSelection(root)().status, 'selected');
  assert.equal(fs.existsSync(marker), false);
});

test('normal GET exposes the SDK report in the first text block used by the management renderer', (t) => {
  const { root } = fixture(t);
  const read = createAsyncSdkSelection(root);
  const original = { content: [{ type: 'text', text: 'Agent Definition' }], details: { mode: 'management', results: [] } };
  const output = appendAsyncSdkSelection('get', original, read);
  assert.deepEqual(output.details.asyncSdkSelection, read());
  assert.equal(output.content[0].text, `Agent Definition\n\nAsync SDK Selection (Not Loaded-Byte Verification)\n${JSON.stringify(output.details.asyncSdkSelection)}`);
  assert.equal(output.content.length, 1);
  assert.deepEqual(original, { content: [{ type: 'text', text: 'Agent Definition' }], details: { mode: 'management', results: [] } });
});

test('normal GET preserves frozen text fields, later content and existing details', () => {
  const first = Object.freeze({ type: 'text', text: 'Original Definition', annotations: { audience: ['user'] } });
  const later = Object.freeze({ type: 'text', text: 'Additional Content' });
  const original = Object.freeze({ content: Object.freeze([first, later]), details: Object.freeze({ mode: 'management', results: [], retained: 'yes' }) });
  const output = appendAsyncSdkSelection('get', original, createAsyncSdkSelection(undefined));
  assert.ok(output.content[0].text.startsWith('Original Definition\n\nAsync SDK Selection'));
  assert.deepEqual(output.content[0].annotations, first.annotations);
  assert.equal(output.content[1], later);
  assert.equal(output.content.length, original.content.length);
  assert.equal(output.details.retained, 'yes');
  assert.equal(first.text, 'Original Definition');
  assert.equal(original.details.asyncSdkSelection, undefined);
});

test('normal GET prepends a visible report when its first content block is not text', () => {
  const content = Object.freeze([{ type: 'image', data: 'fixture-only', mimeType: 'image/png' }, { type: 'text', text: 'Retained Content' }]);
  const output = appendAsyncSdkSelection('get', { content, details: { mode: 'management', results: [] } }, createAsyncSdkSelection(undefined));
  assert.equal(output.content[0].type, 'text');
  assert.equal(output.content[0].text, `Async SDK Selection (Not Loaded-Byte Verification)\n${JSON.stringify(output.details.asyncSdkSelection)}`);
  assert.deepEqual(output.content.slice(1), content);
});

test('normal GET reports unavailable metadata without presenting a successful binding', () => {
  const output = appendAsyncSdkSelection('get', { content: [], details: { mode: 'management', results: [] } }, createAsyncSdkSelection(undefined));
  assert.equal(output.details.asyncSdkSelection.status, 'unavailable');
  assert.equal(output.details.asyncSdkSelection.sdkVersion, undefined);
  assert.equal(output.details.asyncSdkSelection.loadedSdkBytesVerified, false);
  assert.equal(output.content[0].text, `Async SDK Selection (Not Loaded-Byte Verification)\n${JSON.stringify(output.details.asyncSdkSelection)}`);
});

test('accepts exactly 64 KiB and refuses one extra byte', (t) => {
  const { root, manifest, bytes } = fixture(t);
  const atLimit = Buffer.concat([bytes, Buffer.alloc(65536 - bytes.length, 0x20)]);
  fs.writeFileSync(manifest, atLimit);
  assert.equal(createAsyncSdkSelection(root)().status, 'selected');
  fs.appendFileSync(manifest, ' ');
  assert.equal(createAsyncSdkSelection(root)().status, 'unavailable');
});

test('handles partial filesystem reads without executing package code', (t) => {
  const { root } = fixture(t);
  const originalRead = fs.readSync;
  t.mock.method(fs, 'readSync', (fd, buffer, offset, length, position) => originalRead(fd, buffer, offset, Math.min(length, 7), position));
  assert.equal(createAsyncSdkSelection(root)().status, 'selected');
});

test('rejects a path swapped during a descriptor read and closes that descriptor', (t) => {
  const { root, manifest, bytes } = fixture(t);
  const originalRead = fs.readSync;
  let descriptor;
  let replaced = false;
  t.mock.method(fs, 'readSync', (fd, ...args) => {
    descriptor = fd;
    const count = originalRead(fd, ...args);
    if (!replaced) {
      replaced = true;
      fs.renameSync(manifest, `${manifest}.old`);
      fs.writeFileSync(manifest, bytes);
    }
    return count;
  });
  assert.equal(createAsyncSdkSelection(root)().status, 'unavailable');
  assert.throws(() => fs.fstatSync(descriptor), { code: 'EBADF' });
});

for (const [action, isError] of [['list', false], ['get', true]]) {
  test(`does not read or change SDK metadata for ${action} with isError=${isError}`, () => {
    const result = { content: [], details: { mode: 'management', results: [] }, isError };
    assert.equal(appendAsyncSdkSelection(action, result, () => { throw Error('must not read'); }), result);
  });
}
