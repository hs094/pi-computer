import {createHash, randomUUID} from 'node:crypto';
import {access, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

export const BROWSE_MCP_SERVER = 'pi-computer-browse';
export const BROWSE_EXECUTE_TOOL = 'mcp__pi_computer_browse__execute';

// Keep secret values out of model-visible tool arguments and results. This code is
// sent only by the extension to Browse after the local user prompt completes.
export function makeSecretFillCode(fields) {
  const fills = fields.map(({selector, value}) => `await page.locator(${JSON.stringify(selector)}).fill(${JSON.stringify(value)});`).join(' ');
  return `${fills} return 'Credential fields filled; not submitted.';`;
}
const SAFE_TOOL = new Set(['recording', 'status', 'tabs', 'navigate', 'snapshot', 'click', 'fill', 'type', 'press', 'select', 'hover', 'drag', 'scroll', 'wait_for', 'screenshot', 'screenshot_diff', 'network', 'console', 'handoff', 'demonstrate']);

export async function findBrowseBinary(env = process.env, home = homedir()) {
  const configured = env.PI_COMPUTER_BROWSE_BIN || env.BROWSE_BIN;
  const candidates = configured ? [configured] : [join(home, '.local', 'bin', 'browse'), '/opt/homebrew/bin/browse', '/usr/local/bin/browse'];
  for (const candidate of candidates) {
    try { await access(candidate, constants.X_OK); return resolve(candidate); } catch {}
  }
  if (!configured && env.PATH) {
    for (const directory of env.PATH.split(':')) {
      const candidate = join(directory, 'browse');
      try { await access(candidate, constants.X_OK); return candidate; } catch {}
    }
  }
  return undefined;
}

export function makeBrowseCode(tool, args) {
  if (!SAFE_TOOL.has(tool)) throw new Error('Unsupported Browse operation');
  return `return await browse.${tool}(${JSON.stringify(args)});`;
}

export class RecordingSession {
  constructor(root, invoke, {id = 'pic-' + randomUUID(), now = () => new Date()} = {}) {
    this.id = id;
    this.dir = join(root, id);
    this.outputPath = join(this.dir, 'demo.mp4');
    this.tempDir = join(tmpdir(), 'pi-computer-' + this.id);
    this.invoke = invoke;
    this.now = now;
    this.startedAt = undefined;
    this.state = 'idle';
  }

  async start(tab) {
    if (!(typeof tab === 'string' && tab.trim()) && !Number.isSafeInteger(tab)) throw new Error('Browse tab id is required');
    if (this.state !== 'idle') throw new Error('Recording already started');
    try {
      await mkdir(this.dir, {recursive: true, mode: 0o700});
      await mkdir(this.tempDir, {recursive: true, mode: 0o700});
      await this.invoke('recording', {action: 'start', tab, path: join(this.tempDir, 'demo.mp4'), frameRate: 30, maxDurationMs: 300000});
      this.tab = tab;
      this.startedAt = this.now().toISOString();
      this.state = 'recording';
      return {session: this.id, outputPath: this.outputPath, startedAt: this.startedAt};
    } catch (error) {
      await Promise.all([rm(this.dir, {recursive: true, force: true}), rm(this.tempDir, {recursive: true, force: true})]);
      throw error;
    }
  }

  async status() {
    if (this.state !== 'recording') throw new Error('No active recording');
    return this.invoke('recording', {action: 'status', tab: this.tab});
  }

  async stop() {
    if (this.state !== 'recording') throw new Error('No active recording');
    await this.invoke('recording', {action: 'stop', tab: this.tab});
    const video = await readFile(join(this.tempDir, 'demo.mp4'));
    if (video.length < 12 || video.subarray(4, 8).toString() !== 'ftyp') {
      throw new Error('Browse did not produce a valid MP4 at ' + this.outputPath);
    }
    const endedAt = this.now().toISOString();
    await writeFile(this.outputPath, video, {mode: 0o600});
    const manifestPath = join(this.dir, 'manifest.json');
    const manifest = {
      session: this.id,
      startedAt: this.startedAt,
      endedAt,
      video: 'demo.mp4',
      bytes: video.length,
      sha256: createHash('sha256').update(video).digest('hex'),
      verification: 'MP4 container signature and file hash verified; review the recording to assess feature behavior.',
    };
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), {mode: 0o600});
    await rm(this.tempDir, {recursive: true, force: true});
    this.state = 'stopped';
    return {session: this.id, outputPath: this.outputPath, manifestPath, bytes: video.length, sha256: manifest.sha256};
  }
}
