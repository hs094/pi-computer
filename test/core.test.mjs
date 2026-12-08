import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, access, chmod, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BROWSE_EXECUTE_TOOL, findBrowseBinary, makeBrowseCode, makeSecretFillCode, RecordingSession} from '../src/core.mjs';

test('resolves Browse binary from explicit plugin setting', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pic-browse-bin-'));
  try {
    const bin = join(root, 'browse');
    await import('node:fs/promises').then(fs => fs.writeFile(bin, '#!/bin/sh\n'));
    await chmod(bin, 0o755);
    assert.equal(await findBrowseBinary({PI_COMPUTER_BROWSE_BIN: bin}, root), bin);
    assert.equal(await findBrowseBinary({}, root), undefined);
  } finally { await rm(root, {recursive: true, force: true}); }
});

test('Browse execution code only allows documented tool names and safely serializes arguments', () => {
  assert.equal(BROWSE_EXECUTE_TOOL, 'mcp__pi_computer_browse__execute');
  assert.equal(makeBrowseCode('navigate', {url: 'https://example.test/a"; throw 1;//'}), 'return await browse.navigate({"url":"https://example.test/a\\"; throw 1;//"});');
  assert.throws(() => makeBrowseCode('arbitrary', {}), /Unsupported Browse operation/);
});

test('secret fill code serializes a sequence of field selectors and values as string literals', () => {
  const fields = [
    {selector: 'input[name="username"]', value: 'user\"name'},
    {selector: 'input[type="password"]', value: 's3cr"et\\value; throw 1;//'},
  ];
  const code = makeSecretFillCode(fields);
  assert.equal(code, fields.map(({selector, value}) => `await page.locator(${JSON.stringify(selector)}).fill(${JSON.stringify(value)});`).join(' ') + ` return 'Credential fields filled; not submitted.';`);
});

test('recording delegates to Browse and writes verified MP4 manifest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pic-recording-'));
  const actions = [];
  const times = [new Date('2026-01-01T00:00:00.000Z'), new Date('2026-01-01T00:00:12.000Z')];
  const session = new RecordingSession(root, async (tool, args) => {
    actions.push({tool, args});
    if (args.action === 'stop') {
      const {writeFile} = await import('node:fs/promises');
      await writeFile(join(session.tempDir, 'demo.mp4'), Buffer.from('0000ftypmock-video'));
    }
    return {content: [{type: 'text', text: 'ok'}]};
  }, {id: 'pic-e2e', now: () => times.shift()});
  try {
    const started = await session.start('tab-e2e');
    assert.equal(started.startedAt, '2026-01-01T00:00:00.000Z');
    assert.equal(actions[0].tool, 'recording');
    assert.equal(actions[0].args.action, 'start');
    assert.equal(actions[0].args.tab, 'tab-e2e');
    assert.match(actions[0].args.path, /pi-computer-pic-e2e\/demo\.mp4$/);
    assert.equal(actions[0].args.maxDurationMs, 300000);
    const stopped = await session.stop();
    assert.equal(actions[1].args.action, 'stop');
    assert.equal(actions[1].args.tab, 'tab-e2e');
    const manifest = JSON.parse(await readFile(stopped.manifestPath, 'utf8'));
    assert.equal(manifest.session, 'pic-e2e');
    assert.equal(manifest.endedAt, '2026-01-01T00:00:12.000Z');
    assert.equal(manifest.bytes, 18);
    assert.equal(manifest.sha256.length, 64);
    assert.equal((await readFile(stopped.outputPath)).subarray(4, 8).toString(), 'ftyp');
    await assert.rejects(session.stop(), /No active recording/);
  } finally { await rm(root, {recursive: true, force: true}); }
});

test('failed Browse start removes empty proof directory and retains cause', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pic-failed-recording-'));
  const session = new RecordingSession(root, async () => { throw new Error('no browser tab'); }, {id: 'pic-fail'});
  try {
    await assert.rejects(session.start('tab-fail'), /no browser tab/);
    await assert.rejects(access(session.dir));
  } finally { await Promise.all([rm(root, {recursive: true, force: true}), rm(session.tempDir, {recursive: true, force: true})]); }
});

test('rejects non-MP4 output instead of creating a misleading evidence manifest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pic-invalid-recording-'));
  let session;
  session = new RecordingSession(root, async (_tool, args) => {
    if (args.action === 'stop') {
      const {writeFile} = await import('node:fs/promises');
      await writeFile(join(session.tempDir, 'demo.mp4'), 'not a video');
    }
    return {content: []};
  }, {id: 'pic-invalid'});
  try {
    await session.start('tab-e2e');
    await assert.rejects(session.stop(), /valid MP4/);
    await assert.rejects(access(join(session.dir, 'manifest.json')));
  } finally { await Promise.all([rm(root, {recursive: true, force: true}), rm(session.tempDir, {recursive: true, force: true})]); }
});
