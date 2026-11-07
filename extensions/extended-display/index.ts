import { createBashTool, type ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
// Pi reloads this TS entry; native createRequire helpers otherwise stay cached.
for (const file of ['./guard.cjs', './runner.cjs', './jobs.cjs', './system.cjs', './job-tool.cjs', './obsidian.cjs']) delete require.cache[require.resolve(file)];
const { shellCommand, toolBlockReason } = require('./guard.cjs');
const { startRun, stopRun, statusRun } = require('./runner.cjs');
const { startSystemBroker } = require('./system.cjs');
const { executeJob } = require('./job-tool.cjs');

export default async function extendedDisplay(pi: ExtensionAPI) {
  const runs = new Map<string, any>();
  let ceilingReady = false;
  let ceiling: { dispose(): void } | undefined;
  let system: Promise<{ configPath: string; request(input: unknown, signal: AbortSignal, expectedCommandDigest?: string): Promise<any>; close(): Promise<void> }> | undefined;
  const getSystem = () => system ??= startSystemBroker();
  // Children may execute only this intrinsically sandboxed shell, never a raw
  // builtin bash from a profile that accidentally omitted extension loading.
  pi.registerTool({
    ...createBashTool(process.cwd()),
    name: 'guarded_bash',
    label: 'Guarded Bash',
    async execute(id, params, signal, onUpdate) {
      if (process.platform !== 'darwin') throw new Error('No unguarded shell fallback outside macOS.');
      const broker = await getSystem();
      return createBashTool(process.cwd(), { spawnHook: context => ({
        ...context, command: shellCommand(context.command, broker.configPath),
      }) }).execute(id, params, signal, onUpdate);
    },
  });
  pi.on('tool_call', async (event) => {
    const input = event.input as Record<string, unknown>;
    if (event.toolName === 'subagent' && !input.action && !ceilingReady) return { block: true, reason: 'Extended-display child capability gate is unavailable; refusing unguarded delegation.' };
    const reason = toolBlockReason(event.toolName, input);
    if (reason) return { block: true, reason };
    if (event.toolName.split('.').at(-1) === 'bash') {
      if (process.platform !== 'darwin') return { block: true, reason: 'Extended-display shell guard is macOS-only; no unguarded fallback.' };
      if (typeof input.command !== 'string') return { block: true, reason: 'Missing shell command.' };
      const marked = input as Record<symbol, unknown>;
      const key = Symbol.for('pi.extended-display.shell-wrapped');
      if (!marked[key]) {
        const broker = await getSystem();
        input.command = shellCommand(input.command, broker.configPath); marked[key] = true;
      }
    }
  });
  pi.on('before_agent_start', event => ({ systemPrompt: event.systemPrompt + '\n\nExtended-display-only verification is enforced. Shell subprocesses cannot open local GUI windows or send Apple Events. Use extended_display for supported app/browser launches; windows are placed on a non-main display before showing without focus. If the tool is unavailable in a child, ask the supervisor to launch it. No main-screen fallback, raw app launch, external agent runner, native dialog, or user-app attachment. Use app-scoped CDP only against a returned owned endpoint. Stop owned runs explicitly. Do not disable or bypass this guard.' }));
  pi.registerTool({
    name: 'extended_display',
    label: 'Extended Display',
    description: 'Inspect, launch, inspect status, or stop an isolated macOS Electron/Chromium or installed Obsidian verification instance on an extended display only. Requires a generic Electron.app executable, never a native app executable. For Obsidian, set entry to Obsidian.app/Contents/Resources/app.asar; optional vault is a fixture copied into an isolated vault without its settings/plugins. Otherwise entry is an Electron main module; omit it for a browser window at url. Never uses a user profile. Returns owned loopback CDP endpoint and placement evidence. Status includes a fresh native owned-process birth, parent and group snapshot with the loaded runner revision. Stops after 10 minutes or session shutdown. Unsupported apps must not be launched through another path.',
    parameters: Type.Object({
      action: Type.Union([Type.Literal('inspect'), Type.Literal('launch'), Type.Literal('status'), Type.Literal('stop')]),
      executable: Type.Optional(Type.String({ description: 'Absolute generic Electron.app/Contents/MacOS/Electron path.' })),
      entry: Type.Optional(Type.String({ description: 'Absolute Electron main module or installed Obsidian.app/Contents/Resources/app.asar, loaded after the guard.' })),
      vault: Type.Optional(Type.String({ description: 'Obsidian-only absolute fixture directory; copied into the owned vault, never opened in place. Settings/plugins and symbolic links are not imported.' })),
      url: Type.Optional(Type.String()),
      displayId: Type.Optional(Type.Integer()),
      id: Type.Optional(Type.String()),
    }),
    async execute(_id, input, signal) {
      if (input.action === 'stop' || input.action === 'status') {
        const run = runs.get(input.id ?? '');
        if (!run) throw new Error('Unknown owned launch ID; cannot control another session or user app.');
        const result = input.action === 'stop' ? await stopRun(run) : statusRun(run);
        if (input.action === 'stop') runs.delete(run.id);
        return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result };
      }
      if (!input.executable) throw new Error('A generic Electron runtime path is required.');
      const { run, state } = await startRun({ ...input, inspect: input.action === 'inspect' }, signal);
      runs.set(run.id, run);
      if (input.action === 'inspect') {
        const cleanup = await stopRun(run); runs.delete(run.id);
        return { content: [{ type: 'text', text: JSON.stringify({ ...state, cleanup }) }], details: { ...state, cleanup } };
      }
      const result = { id: run.id, rootPid: run.child.pid, display: state.display,
        ...(state.adapter ? { adapter: state.adapter } : {}),
        cdp: `http://127.0.0.1:${state.port}`, artifacts: run.root, expiresInSeconds: 600 };
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result };
    },
  });
  pi.registerTool({
    name: 'guarded_job',
    label: 'Guarded Job',
    description: 'Prepare, release, inspect, or stop an explicitly approved non-GUI job owned by this session. For sealed prepare, supply only action, packetPath, packetSha256 and expectedCommandDigest from the independent approval; the tool reads the file without policy transcription and rejects mismatches before any driver starts. Prepare starts only a fixed waiting Node driver and worker, never the requested command. Verify the returned native owner/root/worker identities and pinned command digest before run; run requires the latest prepared snapshot ID and rechecks native identities. One original five-minute-or-shorter budget covers preparation and execution. Status and stop retain terminal output, actual target exit status, and observed cleanup evidence. No GUI, app, build, profile change, or publication authority is implied. Requires Node execve; no alternate launcher fallback.',
    parameters: Type.Object({
      action: Type.Union([Type.Literal('prepare'), Type.Literal('run'), Type.Literal('status'), Type.Literal('stop')]),
      packetPath: Type.Optional(Type.String({ maxLength: 4096, description: 'Sealed prepare only. Canonical owned 0600 singleton JSON file in an owned 0700 directory, containing the eight original prepare fields. Never mix with inline fields.' })),
      packetSha256: Type.Optional(Type.String({ pattern: '^[a-f0-9]{64}$', description: 'Sealed prepare only. Exact file SHA-256 from independent approval, never recomputed to admit changed settings.' })),
      expectedCommandDigest: Type.Optional(Type.String({ pattern: '^[a-f0-9]{64}$', description: 'Sealed prepare only. Approved complete controller-plan fingerprint from jobs.cjs commandDigest(planRequest({...packet, action: "job-prepare"}), plan.target) under this owner runtime and loaded revisions.' })),
      policy: Type.Optional(Type.String({ maxLength: 65536, description: 'Required for legacy inline prepare; forbidden with packetPath. Reviewed deny-default Seatbelt policy; GUI and Apple Event denials are always appended.' })),
      executable: Type.Optional(Type.String({ description: 'Required for prepare. Approved absolute target executable; not started during preparation.' })),
      args: Type.Optional(Type.Array(Type.String({ maxLength: 65536 }), { maxItems: 256 })),
      cwd: Type.Optional(Type.String({ description: 'Required for prepare. Approved absolute isolated working directory.' })),
      env: Type.Optional(Type.Record(Type.String(), Type.String({ maxLength: 65536 }))),
      timeoutMs: Type.Optional(Type.Integer({ minimum: 1, maximum: 300000 })),
      maxBuffer: Type.Optional(Type.Integer({ minimum: 1, maximum: 8388608 })),
      id: Type.Optional(Type.String({ description: 'Required for run, status and stop. This session\'s owned job ID.' })),
      snapshotId: Type.Optional(Type.String({ description: 'Required only for run. Latest approved prepared snapshot ID.' })),
    }, { additionalProperties: false }),
    async execute(_id, input, signal) {
      return executeJob(input, getSystem, signal);
    },
  });
  // Public pi-subagents integration; failure leaves delegation blocked, not
  // silently downgraded to prompt-only instructions.
  try {
    const peer = createRequire(join(homedir(), '.pi/agent/npm/node_modules/pi-subagents/package.json'));
    const { createJiti } = peer('jiti');
    const api = await createJiti(import.meta.url).import(peer.resolve('pi-subagents/capability-ceiling'));
    pi.on('session_start', (_event, ctx) => {
      ceiling = api.registerSubagentCapabilityCeiling({
        sessionId: ctx.sessionManager.getSessionId(), source: 'extended-display',
        ceiling: {
          allowedAgents: ['delegate', 'scout', 'worker', 'reviewer', 'oracle', 'researcher', 'evidence-auditor', 'exa-pro'],
          allowedTools: ['read', 'write', 'edit', 'grep', 'find', 'ls', 'guarded_bash', 'guarded_job', 'extended_display', 'contact_supervisor',
            'web_search', 'fetch_content', 'get_search_content', 'source_check'],
        },
      });
      ceilingReady = true;
    });
  } catch { /* shell/file tools remain guarded; delegation fails closed */ }
  pi.on('session_shutdown', async () => {
    ceilingReady = false;
    ceiling?.dispose();
    await Promise.all([
      ...[...runs.values()].map(run => stopRun(run)),
      ...(system ? [system.then(broker => broker.close())] : []),
    ]);
    runs.clear();
    system = undefined;
  });
}
