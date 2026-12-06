import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { BROWSE_EXECUTE_TOOL, BROWSE_MCP_SERVER, RecordingSession, findBrowseBinary, makeBrowseCode } from './core.mjs';

const execFileAsync = promisify(execFile);
const text = (value: string) => ({content: [{type: 'text' as const, text: value}], details: {}});
const failureText = (result: any) => result?.content?.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n') || 'Browse tool call failed';

export default function(pi: ExtensionAPI) {
  let browseBinary: string | undefined;
  let recording: RecordingSession | undefined;
  let busy = false;

  const exclusive = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (busy) throw new Error('A computer operation is already running');
    busy = true;
    try { return await fn(); } finally { busy = false; }
  };

  pi.on('session_start', async () => {
    browseBinary = await findBrowseBinary();
    if (browseBinary) {
      pi.registerMcpServer(BROWSE_MCP_SERVER, {
        command: browseBinary,
        args: ['mcp'],
        cwd: process.cwd(),
        exposure: 'direct',
        timeout: 30000,
        description: 'OpenCode Browse browser control and tab recording',
      });
    }
  });

  pi.registerCommand('computer', {
    description: 'check Browse browser connection',
    handler: async (args, ctx) => {
      const command = args.trim().toLowerCase();
      if (command && command !== 'status') {
        ctx.ui.notify('Use Browse MCP tools for browser control and computer_record to create PR evidence.', 'info');
        return;
      }
      browseBinary ??= await findBrowseBinary();
      if (!browseBinary) {
        ctx.ui.notify('OpenCode Browse is not installed. Install it with: curl -fsSL https://opencode.ai/browse/install | bash', 'error');
        return;
      }
      try {
        const {stdout} = await execFileAsync(browseBinary, ['status', '--json'], {timeout: 10000, maxBuffer: 1024 * 1024});
        const status = JSON.parse(stdout);
        const connected = status.connected === true;
        ctx.ui.notify(connected ? 'Browse connected; browser tools are available.' : String(status.nextStep || 'Browse is installed but no browser is connected.'), connected ? 'info' : 'warning');
      } catch (error) {
        ctx.ui.notify('Browse status failed: ' + String(error), 'error');
      }
    },
  });

  pi.registerTool({
    name: 'computer_record',
    label: 'Record browser evidence',
    description: 'Record a selected Browse tab to MP4 evidence under .pi/proof. Pass the tab id from Browse navigate/tabs. Use start before feature testing, then stop after verifying behavior. Recording captures the browser tab; never record sensitive content without user approval.',
    parameters: Type.Object({
      operation: Type.Union([Type.Literal('start'), Type.Literal('stop'), Type.Literal('status')]),
      tab: Type.Optional(Type.Union([Type.String(), Type.Integer()])),
    }),
    async execute(_id, args, signal, _onUpdate, ctx) {
      return exclusive(async () => {
        if (!ctx.tools.some(tool => tool.name === BROWSE_EXECUTE_TOOL)) {
          throw new Error('Browse MCP is unavailable. Install Browse and reload Pi; see /computer status.');
        }
        const invoke = async (tool: string, input: Record<string, unknown>) => {
          const result = await ctx.executeTool(BROWSE_EXECUTE_TOOL, {code: makeBrowseCode(tool, input)}, {signal});
          if (result.isError) throw new Error(failureText(result));
          return result;
        };
        switch (args.operation) {
          case 'start': {
            if (recording) throw new Error('A recording is already active in this Pi session');
            if (ctx.hasUI && !await ctx.ui.confirm('Record this browser tab?', 'The active Browse tab will be recorded to a local MP4. Verify that it contains no sensitive information.')) {
              return text('Recording cancelled.');
            }
            const candidate = new RecordingSession(join(ctx.cwd, '.pi', 'proof'), invoke);
            if (args.tab === undefined) throw new Error('Pass the Browse tab id returned by browse.navigate or browse.tabs.');
            const result = await candidate.start(args.tab);
            recording = candidate;
            return text(JSON.stringify(result));
          }
          case 'status':
            if (!recording) throw new Error('No recording is active in this Pi session');
            return text(JSON.stringify(await recording.status()));
          case 'stop': {
            if (!recording) throw new Error('No recording is active in this Pi session');
            const result = await recording.stop();
            recording = undefined;
            return text(JSON.stringify(result));
          }
        }
      });
    },
  });

  pi.on('session_shutdown', async () => {
    // Browse owns the recorder process; do not silently finalize a user-requested evidence recording.
    if (recording) console.warn('Pi computer: Browse recording still active; stop it before closing the session.');
  });
}
