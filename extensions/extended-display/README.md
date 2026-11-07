# Extended-Display Guard

Global Pi extension for macOS, installed through `~/.pi/agent/extensions` → `~/.agents/extensions`. Takes effect in **new sessions or after `/reload`**. Existing running sessions/children are not retroactively modified.

## Enforcement

- Every agent `bash` command runs inside a macOS Seatbelt profile denying WindowServer, LaunchServices, and Apple Event connections. This applies to indirect Node/shell subprocesses too; it is not command-text matching.
- Unknown execution tools, MCP execution/authentication, and known external agent runners are blocked. Read/search metadata, normal file tools, and native Pi coordination remain available. The installed external CLI agent profiles are disabled because they do not inherit Pi hooks.
- A session-scoped pi-subagents capability ceiling excludes raw `bash`, external runners, and unknown execution tools from children. Native worker/scout/delegate/oracle profiles use **`guarded_bash`**, whose own executor applies the sandbox even without a tool hook. If the guard cannot load, the required tool is unavailable and delegation fails rather than using raw bash. Profiles explicitly load this extension through `subagentOnlyExtensions` in `~/.pi/agent/settings.json`. Children without `extended_display` ask the parent to start the instance, then use its owned CDP endpoint.
- `extended_display` launches a **generic Electron runtime** with our bootstrap as its first main module. It supports the installed Obsidian archives through an explicit adapter, but still refuses direct application executables, including Obsidian's native executable. It creates an isolated app-data/profile root, preserves HOME, and uses mock Keychain storage.
- Before target app code loads, CJS and ESM Electron imports receive guarded BrowserWindow/BaseWindow constructors. Windows are constructed hidden and nonfocusable on a non-main, non-overlapping display. Main verification windows fill its entire work area before visibility and stay that size. Fixed, non-resizable utility panels retain their requested size, centered on the extended display; owned child dialogs retain their requested size within that work area. None can move to the main display or grow beyond their guarded size. Filling the main verification window is not macOS full-screen Spaces. Bounds are checked before `showInactive()`. Later moves/resizes are constrained; main-display IDs and mirror-only layouts are rejected. Display removal/primary reassignment hides and destroys owned windows and terminates the app.
- Native dialogs, external app opens, notifications, native menu popups, DevTools windows, renderer popups and permission prompts are unsupported and blocked. Target code cannot replace session permission denials. Native relaunches, protocol-client registration, recent-document changes, and unmanaged Electron utility processes are disabled. Main-process and Obsidian-renderer Node subprocesses inherit the no-GUI sandbox; shell/fork shortcuts are refused.
- Only recorded owned process identities are stopped. A ten-minute deadline and session-shutdown cleanup prevent forgotten instances. Evidence stays in the returned temporary artifact directory; no user app or profile is moved, closed, or edited.

This is a guard against accidental **local** GUI launches through the supported Pi paths, not a hostile-code containment boundary. It does not police already-running sessions, user `!` commands, remote machines, arbitrary external daemons, or third-party extensions executing outside tool hooks. Do not advertise it as an OS-wide security sandbox. New agent profiles/tools need review and explicit guard loading before use; never bypass the guard with another launcher.

## Use

Call `extended_display` with:

```json
{"action":"launch","executable":"/absolute/path/to/Electron.app/Contents/MacOS/Electron","url":"http://127.0.0.1:3000"}
```

For an Electron application, replace `url` with its absolute main-module `entry`. This is a verification adapter, not a way to open a user's existing app. Use an isolated fixture, never their current vault. An application incompatible with this bootstrap remains blocked; do not use its native executable as a fallback.

### Obsidian

Keep `executable` pointing to generic Electron and set `entry` to the installed Obsidian archive:

```json
{"action":"launch","executable":"/absolute/path/to/Electron.app/Contents/MacOS/Electron","entry":"/Applications/Obsidian.app/Contents/Resources/app.asar","vault":"/absolute/path/to/disposable-fixture"}
```

Omit `vault` for an empty vault. A supplied fixture is **copied**, never opened in place. Its `.obsidian` settings, credentials, workspace state, and plugins are excluded. Symbolic links, special files, an enclosing source directory, and copies exceeding 100 MiB, 10000 entries, or 32 levels are rejected. The owned copy starts in built-in dark mode with community plugins and updates disabled. No installed application archive or user profile is edited or copied. Readiness requires an actual guarded window to be shown; `status` and, after reload, the launch result include the archive version, owned vault, and isolated CLI socket path.

Obsidian's own CLI socket normally lives in the user's home folder, even with its CLI disabled. The adapter redirects its main-process `os.homedir()` and app home/documents/desktop paths to the owned root while leaving the process `HOME` unchanged. Protocol-client registration, recent-document changes, and relaunch are disabled by the shared guard. Obsidian's renderer Node access receives a guard preload before app code; renderer shell operations, Node workers, and Node integration in web workers/subframes are disabled. Unknown renderer/preload configurations and preload failures stop the run. Normal browser-only web workers remain available.

This loads the **installed Obsidian application code under generic Electron**, not WebObsidian, a replacement UI, or the native Obsidian executable. Installer/runtime compatibility is bounded: Obsidian 1.13.7 with Electron 42.3.0 was verified on this Mac, including its Potala Palace image viewer, dark mode, 1512 × 949 CSS pixels at DPR 2, non-focused Sidecar placement, renderer subprocess protection, unchanged user registry/socket fingerprints, and complete owned-process cleanup. Other versions must be verified rather than assumed compatible.

If the application needs a standard custom protocol before Electron is ready, place a JSON array of names (for example `["app"]`) at `<entry>.protocols.json`. The bootstrap registers these before readiness without running any target code early. When the target main module later repeats that exact declaration, the guard treats it as already registered; changed names, privileges, and duplicate entries are rejected. At most eight unique custom names are accepted; built-in schemes and arbitrary privilege overrides are rejected. Registered schemes use fixed standard/secure/fetch/stream/code-cache/CORS support, never CSP bypass. Target app loading still follows display validation and window-guard installation.

`inspect` needs the same executable and reads display facts without opening a window. Optional `displayId` pins a non-primary display; without it, the lowest eligible ID is selected deterministically. `status` and `stop` require the returned launch `id`. All physical window bounds fit the selected work area; larger screenshot viewports must use CDP emulation, not a window straddling the main display.

After a normal reload or in a fresh guarded Pi child, `status` also returns `processSnapshot`: version `1`, `observedAt`, the **loaded** `runnerRevision`, `rootPid`, `rootBirth`, and live owned-only `processes` with `{pid, parent, group, birth}`. This calls the guard's existing native identity tracker at request time; it is not a cached window report or Chromium process list. Stopping, missing/reused roots, changed root groups and mismatched/unready placement reports fail rather than supply positive proof. Unknown/foreign launch IDs remain unavailable. Command/environment data is not included. Verify the loaded revision against the approved source and the current inert worker's PID, birth, actual parent and group before authorizing checks; a worker marker alone is not native proof. The snapshot covers observed, recorded actors only and retains the identity/observation limitations below. The current parent retains its old tool until reloaded; editing these files does not activate that parent retroactively.

## Restricted System Checks

macOS rejects nested Seatbelt sandboxes and prevents some system utilities (including `/bin/ps`) from launching inside the shell sandbox. Removing the GUI guard is not the fix.

Shell calls now receive `PI_GUARDED_SYSTEM`, the path to a private, per-session capability file. Opt-in Host/test helpers can read it and make authenticated requests over its Unix socket. The capability is created lazily outside the shell sandbox and revoked on session shutdown/reload. It is never an unrestricted shell endpoint:

- `{action: 'processes'}` executes only `/bin/ps -Aeww -o pid=,ppid=,pgid=,command=`. No caller-selected executable, arguments, or environment.
- `{action: 'sandbox', policy, executable, args, cwd, env, timeoutMs, maxBuffer}` starts one Seatbelt sandbox with the requested restrictions **plus the unconditional GUI/Apple Event denials**. The policy must begin with `(version 1)(deny default)` and use the small declarative preview grammar; imports, Scheme code, arbitrary operations/filters, and `allow default` are rejected. Unsupported policies fail rather than run without confinement.
- Caller environment is applied through `/usr/bin/env` only **after** Seatbelt is active, preventing loader variables from injecting code into the unsandboxed launcher. The capability is not forwarded to the target.
- Private directory/socket permissions, a random bearer token, strict request validation, four concurrent jobs, 1 MiB requests, at most 8 MiB output, and a five-minute command ceiling bound the endpoint. Disconnect, timeout, failure and shutdown trigger identity-owned process-tree cleanup; unsuccessful cleanup is an error, not proof of success.

TockTeam's `plugins/shared/guarded-system.ts` is an explicit client. It preserves native execution in normal Terminal runs; once a capability is advertised, connection/authentication/validation failures never cause a native fallback. No commands are intercepted or silently skipped. Other programs must explicitly integrate; arbitrary nested sandbox commands still fail as intended.

The broker grants additional **bounded system operations**, not application/window authority. Existing GUI placement, input/focus protection, tool ceilings, and shell restrictions remain unchanged. Its process snapshot includes command/environment data needed by existing cleanup checks; do not publish raw snapshots or the capability token.

### External Test-Owner Evidence

The private capability now includes `contract.version: 2`, a per-broker ID, the actual owner PID, loaded `system.cjs`/`runner.cjs` revision digests, a five-minute request ceiling, and `lifetimeReceipts`. An injected fake executor sets that last flag to `false`; passing fake-boundary tests is not native acceptance. Reload each participating Pi session before using the new contract. An old live broker cannot become current merely because files changed.

A native `sandbox` success **or error** returns `lifetime`: owner ID/PID, operation ID, detached root PID/group, a budget charged monotonically from before spawn, wall-clock start/deadline/finish evidence, and terminal cleanup. Cleanup includes recorded PID/birth identities and the independently re-read remaining set. Command text is never an ownership identity: it changes on exec. A reused root or recorded parent cannot confer ownership on unrelated processes. Process observations have a one-second command timeout and a bounded buffer. Unverified cleanup returns `stopped: false, remaining: null`, closes further execution admission, and makes broker shutdown fail; authenticated fixed read-only process inspection remains available. Disconnect/shutdown still cancel and clean jobs, but a disconnected caller cannot receive a terminal HTTP receipt and must supply independent closure evidence.

This is an external owner relative to the caller/worker, **not** a hostile-code or kernel-enforced lifetime guarantee. Its cutoff runs in the broker; it does not survive the broker itself being killed, suspend-proof the OS, or atomically observe arbitrarily fast detached descendants. Birth observations have second precision, and PID reuse between observation and signal is not eliminated by an OS process handle. Native checks cover the named non-hostile exit paths and deliberately recorded descendants only. A lane needing stronger guarantees remains blocked; receipts, source hashes and observed closure alone do not authorize that lane. Resource approval, compiler-input closure, fresh source fences and the lane's separate execution release remain required.

## Owned Headless Jobs

`guarded_job` adds a separate **non-GUI** route. It does not use an Electron placement report, borrow a GUI launch ID, or authorize a build. Existing `processes` and synchronous `sandbox` requests remain compatible. The broker advertises `contract.ownedJobsVersion: 1` and loaded `revision.jobs` / `revision.bootstrap` digests in addition to its existing revision fields; a substituted executor advertises `false` and cannot enter this route.

1. **Prepare:** Supply the same reviewed `policy`, absolute `executable`, `args`, absolute `cwd`, explicit `env`, `timeoutMs`, and `maxBuffer` as a sandbox request. Only a fixed Node driver and inert worker start. The requested executable, arguments, and environment are frozen and hashed, not executed. The driver requires Node `process.execve`; there is no alternate-launcher fallback. Its loaded bootstrap digest is checked before launch and against its readiness message.
2. **Verify:** Preparation returns an owned job `id`, `commandDigest`, original `startedAt` / `deadlineAt`, a `snapshotId`, loaded revisions, and a fresh `processSnapshot`. The snapshot observes the live native owner, root, and worker in one read, including actual births, parents, and groups, without command/environment data. Verify them against the lane's fresh approved inputs and manifest. A later prepared `status` issues a new snapshot ID; background monitoring does not invalidate it.
3. **Run:** Pass only `action: 'run'`, `id`, and the latest `snapshotId`. The owner re-observes the native identities and checks the original monotonic budget both before and after that potentially blocking read. The one-shot release cannot change inputs or renew the clock. The already-recorded worker replaces itself with the approved executable using `execve`, retaining its native birth/PID rather than introducing an unobserved initial target. Running snapshots list live recorded actors; they do not assert that a departed worker remains live while its exit reply is in transit.
4. **Status / Stop:** Pass only the owned `id`. These controls remain available at the four-execution limit and after a cleanup failure. Completion, cancellation, output overflow, timeout, owner shutdown, and explicit stop use the existing identity-owned cleanup. Terminal output includes the **observed target** exit code/signal, not the driver's cleanup signal or an errno. Driver stream closure is checked before returning final output; overflow during cleanup is still failure. Terminal receipts remain retrievable by the same owner and never include a positive live snapshot. Concurrent stops are idempotent; a failed receipt is not silently retried or replaced.

### Sealed Preparation

After loading this revision in a **new or separately authorized reloaded owner**, `guarded_job` can consume approved settings directly from a file. Use only these four fields:

```json
{"action":"prepare","packetPath":"/canonical/private/root/prepare.json","packetSha256":"<independently approved file SHA-256>","expectedCommandDigest":"<independently approved complete command fingerprint>"}
```

The file contains exactly the original eight inline prepare fields (`action: "prepare"`, policy, executable, args, cwd, env, timeoutMs, maxBuffer). Its parent must be an owned 0700 directory; the leaf must be a canonical, owned, singleton 0600 regular file. A bounded 1 MiB no-follow held-FD read checks all nine leaf identity fields, the parent identity, exact SHA-256, strict UTF-8/JSON and the existing request/policy grammar. Packet-field **presence** selects sealed mode, even if a field is invalid; inline overrides and packet fields on run/status/stop are rejected. Invalid input or a changed command fingerprint is rejected before broker creation or driver spawn. The local broker independently checks the same fingerprint again before dispatch. No raw policy, environment, or capability is returned in `packetAdmission`; it contains the admitted file/identity/hash and compiled-policy/command fingerprints.

Approval calculation uses the **same** `jobs.cjs` `commandDigest(plan, plan.target)` function as the native controller, where `plan = planRequest({...packet, action: "job-prepare"})`. Do not remove `kind` or `target` from `plan`: the controller hashes the complete plan plus target, loaded jobs/bootstrap revisions, and its Node executable. Calculate approval in the independently qualified matching source/host context; a different runtime or stale owner is not interchangeable. Never replace independent approval by rehashing changed caller settings. The hash checks prevent accidental transcription/tampering; they are not a hostile-code approval registry, and legacy inline preparation remains available for already reviewed workflows.

Sealed preparation does not grant any new execution, filesystem, GUI, build, or publication authority. All appended GUI/Apple Event denials, native owner checks, original budgets, prepared-snapshot review and one-shot release remain unchanged. Editing source does not update a live owner, reopen a consumed attempt, or authorize a reload/capture.

Unexpected driver closure before release also retains private `driverStartupExit: { phase, code, signal }` details. These describe the helper's startup exit, never the target's exit or a cleanup signal. Spawn errnos are not converted into exit observations. Failed startup helper IPC sends write their error to inherited stderr before the existing exit `1`; the existing combined output limit still applies. Post-release output and exit behavior are unchanged. These diagnostics remain in the same owner's private terminal receipt.

The corresponding authenticated Unix-socket actions are `job-prepare` (the eight sandbox fields above), `job-run` (`id`, `snapshotId`), `job-status` (`id`), and `job-stop` (`id`). `guarded_job` uses its own session's broker directly. Existing TockTeam `requestGuardedSystem` accepts only its original request/result types; do not send these new actions through that client or assume an existing agent profile has adopted the new route.

All GUI/Apple Event denials and the deny-default policy grammar stay mandatory. The inert driver receives only fixed bootstrap inputs and a private IPC channel; target loader variables are applied only after release inside Seatbelt. All `PI_*` capability variables and Node IPC environment overrides are removed from the requested target. Nothing grants user-profile, source-tree, network, install, publication, or GUI access beyond the separately reviewed policy and lane authority.

One original budget covers preparation and execution (maximum 300000 ms). Each job captures at most 8 MiB of raw stdout/stderr combined. At most four executions and sixteen HTTP requests are admitted; status/stop do not consume an execution slot. Eight job records/receipts are retained per broker without eviction or reset. Native observation history records first/last observed parent/group and birth for up to 4096 actors; truncation fails the job instead of supplying complete-history proof. Receipts and output are private and session-bound: lost HTTP responses can be recovered while the owner remains alive, not after owner loss or shutdown. Persist authorized evidence separately when required.

**Source-only release:** The new controller, bootstrap and hook checks use simulated OS boundaries. No native headless-job demonstration, compiler, mirror, app, or Graph capture was run. Reload is required to load these controls; it does not authorize using them. Existing GUI-only verification profiles are unchanged and require a separately reviewed headless-route adoption before a lane depending on that profile can run. Compiler-input closure/offline availability and the lane's exact native execution/cleanup release remain separate gates. Existing frozen/consumed diagnostics are not reopened by this patch; the native commands below are not a new retry grant. Startup-reporting regressions also use fake OS/IPC boundaries only: they do not recover missing facts from an earlier receipt or diagnose its actual startup cause. On-disk reporting changes do not update an existing owner; activating them requires separate runtime authority, not an automatic reload or another preparation.

The existing non-hostile/recorded-actor limitations still apply: sampled observations can miss rapid descendants, births have second precision, PID-signal races are not eliminated, and the broker is not a crash-surviving or kernel lifetime controller. These source checks do not establish native ownership, cleanup, ABI compatibility, hard resource limits, or product acceptance.

## Checks

Unit, protocol and hook checks work inside Pi:

```sh
node --test ~/.agents/extensions/extended-display/{guard,obsidian,subprocess,runner,system,system-lifetime,system-jobs,job-bootstrap,job-tool,hooks}.test.cjs
```

After `/reload`, first run the focused runner-only native check (no GUI, compiler or Raycast imports). It fails before launch if the loaded owner/revisions are stale, verifies the actual kernel parent/group, and checks success, nonzero exit, surviving original-group children, deliberately recorded detached/reparented children, busy-worker/output cutoff and client-disconnect closure:

```sh
node --test ~/.agents/extensions/extended-display/runner-native.test.cjs
```

The broader real broker checks (filesystem/network/WindowServer denial and the existing compiler fixture) remain separate:

```sh
node --test ~/.agents/extensions/extended-display/system-native.test.cjs
```

The native broker test also runs from normal Terminal, where it creates its own private broker. The older integration tests intentionally launch shell sandboxes themselves and require normal Terminal rather than nesting that launch inside Pi's shell guard. From Terminal, the complete suite is:

```sh
node --test ~/.agents/extensions/extended-display/*.test.cjs
```

The TypeScript entry refreshes its private CommonJS helper cache on reload. No extension process is started merely by loading the factory. Existing running sessions/children retain their old runtime until independently reloaded or restarted.

Runtime proof on this Mac: main display ID 1; Sidecar ID 10, work area `(1512, 30, 1366, 994)`. A verification window was shown at `(1512, 30, 1366, 949)` with `focused: false`; root and all recorded descendants stopped. Direct WindowServer Mach lookup returned `0`; sandboxed direct and nested Node lookups returned denial `1100`. These are placement/OS-boundary checks, not a claim that every target application is compatible.
