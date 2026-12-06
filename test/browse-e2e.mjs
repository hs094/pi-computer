#!/usr/bin/env node
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn, execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import {mkdir, readFile} from 'node:fs/promises';
import {findBrowseBinary, makeBrowseCode, RecordingSession} from '../src/core.mjs';

class BrowseMcp {
  constructor(command) {
    this.child = spawn(command, ['mcp'], {stdio: ['pipe', 'pipe', 'pipe']});
    this.pending = new Map();
    this.nextId = 0;
    this.closed = false;
    this.stderr = '';
    this.child.stderr.on('data', chunk => { this.stderr = (this.stderr + chunk).slice(-4000); });
    this.lines = createInterface({input: this.child.stdout});
    this.lines.on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (message.id === undefined) return;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || JSON.stringify(message.error)));
      else pending.resolve(message.result);
    });
    this.child.on('exit', code => {
      for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(new Error('Browse MCP exited (' + code + '): ' + this.stderr)); }
      this.pending.clear();
    });
  }
  send(message) { this.child.stdin.write(JSON.stringify(message) + '\n'); }
  request(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('Browse MCP ' + method + ' timed out')); }, 30000);
      this.pending.set(id, {resolve, reject, timer});
      this.send({jsonrpc: '2.0', id, method, params});
    });
  }
  async connect() {
    await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: {name: 'pi', version: 'e2e'},
    });
    this.send({jsonrpc: '2.0', method: 'notifications/initialized'});
    const tools = await this.request('tools/list');
    assert(tools.tools.some(tool => tool.name === 'execute'), 'Browse must expose execute to Pi clients');
    assert(tools.tools.some(tool => tool.name === 'status'), 'Browse must expose status');
    return tools.tools;
  }
  async call(name, args = {}) {
    const result = await this.request('tools/call', {name, arguments: args});
    if (result.isError) throw new Error(result.content?.map(part => part.text || '').join('\\n') || name + ' failed');
    return result;
  }
  async execute(code, options = {}) { return this.call('execute', {code, ...options}); }
  async invokeBrowse(tool, args) { return this.execute(makeBrowseCode(tool, args)); }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.child.stdin.end();
    setTimeout(() => { if (this.child.exitCode === null) this.child.kill('SIGTERM'); }, 2000).unref();
  }
}

const browseBinary = await findBrowseBinary();
if (!browseBinary) throw new Error('Browse is not installed. Run the install steps in README.md.');
const root = join(process.cwd(), '.pi', 'proof');
await mkdir(root, {recursive: true, mode: 0o700});

const page = `<!doctype html><meta charset="utf-8"><title>Pi computer E2E</title>
<h1>Feature check</h1><button id="generate">Generate</button><output id="result">Ready</output>
<script>document.querySelector('#generate').addEventListener('click',()=>{document.querySelector('#result').textContent='Feature passed';});</script>`;
const server = createServer((_req, res) => {
  res.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
  res.end(page);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
const browse = new BrowseMcp(browseBinary);
let recording;
let tabId;
let error;
try {
  const tools = await browse.connect();
  const status = await browse.call('status');
  if (!JSON.stringify(status).includes('"connected":true')) {
    throw new Error('No paired Browse browser. Install/pair the Browse browser extension, then retry: ' + JSON.stringify(status).slice(0, 1000));
  }

  const opened = await browse.call('tabs', {action: 'new', url: 'about:blank'});
  tabId = opened.structuredContent?.tab;
  assert(tabId !== undefined, 'Browse must return a tab id');
  recording = new RecordingSession(root, (tool, args) => browse.invokeBrowse(tool, args));
  await recording.start(tabId);

  await browse.invokeBrowse('navigate', {tab: tabId, url});
  const before = await browse.invokeBrowse('snapshot', {tab: tabId});
  assert(JSON.stringify(before).includes('Generate'), 'semantic snapshot should expose the feature button');
  const ref = JSON.stringify(before).match(/\[ref=(e[0-9]+)\]/)?.[1];
  assert(ref, 'snapshot should give the Generate button an actionable ref');
  await browse.invokeBrowse('click', {tab: tabId, ref});
  const after = await browse.execute('return await page.locator("#result").textContent();', {tab: tabId});
  assert(JSON.stringify(after).includes('Feature passed'), 'feature assertion should read the updated DOM: ' + JSON.stringify(after).slice(0, 1500));
  const artifact = await recording.stop();
  assert(artifact.bytes > 100, 'Recording should contain browser frames');
  const manifest = JSON.parse(await readFile(artifact.manifestPath, 'utf8'));
  assert.equal(manifest.sha256, artifact.sha256);
  assert.equal(manifest.bytes, artifact.bytes);
  const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', artifact.outputPath], {encoding: 'utf8'}).trim());
  assert(duration > 0, 'MP4 should have a readable non-zero duration');
  console.log(JSON.stringify({status: 'passed', browserTools: tools.length, assertion: 'Feature passed', video: artifact.outputPath, manifest: artifact.manifestPath, bytes: artifact.bytes}));
} catch (caught) {
  error = caught;
  if (recording?.state === 'recording') {
    try { await recording.stop(); } catch {}
  }
} finally {
  if (tabId !== undefined) { try { await browse.invokeBrowse('tabs', {action: 'close', tab: tabId}); } catch {} }
  browse.close();
  await new Promise(resolve => server.close(resolve));
}
if (error) throw error;
