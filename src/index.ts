import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { Key, matchesKey, truncateToWidth } from '@earendil-works/pi-tui';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { BROWSE_EXECUTE_TOOL, BROWSE_MCP_SERVER, RecordingSession, findBrowseBinary, makeBrowseCode } from './core.mjs';

const execFileAsync = promisify(execFile);
const text = (value: string) => ({content: [{type: 'text' as const, text: value}], details: {}});
const failureText = (result: any) => result?.content?.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('\n') || 'Browse tool call failed';
// Keep this serializer in the extension entry module: Pi hot reload can retain imported .mjs helpers.
const makeSecretFillCode = (fields: Array<{selector: string; value: string}>) => {
  const fills = fields.map(({selector, value}) => `await page.locator(${JSON.stringify(selector)}).fill(${JSON.stringify(value)});`).join(' ');
  return `${fills} return 'Credential fields filled; not submitted.';`;
};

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
    name: 'computer_secret_fill',
    label: 'Enter browser credentials',
    description: 'Show the user a masked, one-field-at-a-time form, then fill the specified Browse tab fields. Values stay out of model-visible tool arguments/results and are never submitted automatically. Requires interactive Pi TUI; do not use while recording.',
    parameters: Type.Object({
      tab: Type.Union([Type.String(), Type.Integer()]),
      fields: Type.Array(Type.Object({
        label: Type.String({description: 'Human-readable field name shown in Pi, e.g. API key or Password.'}),
        selector: Type.String({description: 'Specific CSS or Playwright locator for this browser input field.'}),
      }), {minItems: 1, maxItems: 12}),
    }),
    async execute(_id, args, signal, _onUpdate, ctx) {
      return exclusive(async () => {
        if (!ctx.hasUI || ctx.mode !== 'tui') throw new Error('Credential entry requires interactive Pi TUI.');
        if (recording) throw new Error('Credential entry is disabled while browser recording is active.');
        if (!ctx.tools.some(tool => tool.name === BROWSE_EXECUTE_TOOL)) throw new Error('Browse MCP is unavailable.');
        if (signal?.aborted) return text('Credential entry cancelled.');

        const values = await ctx.ui.custom<string[] | undefined>((tui, theme, _keybindings, done) => {
          let index = 0;
          let value = '';
          const entered: string[] = [];
          let cachedWidth: number | undefined;
          let cachedLines: string[] | undefined;
          let settled = false;
          const clear = () => { value = ''; entered.fill(''); cachedLines = undefined; };
          const finish = (result: string[] | undefined) => {
            if (settled) return;
            settled = true;
            signal?.removeEventListener('abort', cancel);
            if (result === undefined) clear();
            done(result);
          };
          const cancel = () => finish(undefined);
          signal?.addEventListener('abort', cancel, {once: true});
          if (signal?.aborted) queueMicrotask(cancel);
          return {
            render(width: number): string[] {
              if (cachedLines && cachedWidth === width) return cachedLines;
              cachedWidth = width;
              const field = args.fields[index];
              const heading = ` Browser credentials · ${index + 1}/${args.fields.length} `;
              const barWidth = Math.max(8, Math.min(width - 4, 56));
              const visibleLength = Math.min([...value].length, barWidth - 2);
              const mask = '•'.repeat(visibleLength);
              const fieldText = ` ${field.label.replace(/[\x00-\x1f\x7f]/g, ' ')}`;
              const add = (line: string) => truncateToWidth(line, width);
              cachedLines = [
                add(theme.fg('accent', `─${heading}${'─'.repeat(Math.max(0, width - heading.length - 1))}`)),
                add(theme.fg('text', theme.bold(fieldText))),
                add(theme.fg('muted', 'Enter the value for this field. It will be masked here.')),
                '',
                add(theme.fg('accent', `┌${'─'.repeat(barWidth - 2)}┐`)),
                add(theme.fg('accent', '│') + mask + ' '.repeat(Math.max(0, barWidth - 2 - visibleLength)) + theme.fg('accent', '│')),
                add(theme.fg('accent', `└${'─'.repeat(barWidth - 2)}┘`)),
                '',
                add(theme.fg('dim', index + 1 === args.fields.length ? 'Enter to fill · Esc to cancel' : 'Enter next field · Esc to cancel')),
                add(theme.fg('accent', '─'.repeat(width))),
              ];
              return cachedLines;
            },
            handleInput(data: string): void {
              if (matchesKey(data, Key.escape)) { finish(undefined); return; }
              if (matchesKey(data, Key.enter)) {
                entered.push(value);
                value = '';
                if (++index >= args.fields.length) { finish(entered.slice()); return; }
              } else if (data === '\x7f' || data === '\x08') {
                value = [...value].slice(0, -1).join('');
              } else if (data && !/[\x00-\x1f\x7f]/.test(data)) {
                value += data;
              } else {
                return;
              }
              cachedLines = undefined;
              tui.requestRender();
            },
            invalidate() { cachedLines = undefined; },
            dispose() { signal?.removeEventListener('abort', cancel); clear(); },
          };
        }, {blocked: {kind: 'auth', message: 'Enter browser credentials'}});
        if (values === undefined) return text('Credential entry cancelled.');

        let code = '';
        try {
          code = makeSecretFillCode(args.fields.map((field, index) => ({selector: field.selector, value: values[index]})));
          const result = await ctx.executeTool(BROWSE_EXECUTE_TOOL, {tab: args.tab, code}, {signal});
          if (result.isError) throw new Error();
          return text(`Filled ${args.fields.length} browser field${args.fields.length === 1 ? '' : 's'}. Nothing was submitted.`);
        } catch {
          throw new Error('Could not fill the selected browser fields. Credential values were not returned.');
        } finally {
          code = '';
          values.fill('');
        }
      });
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
