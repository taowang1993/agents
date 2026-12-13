---
name: cleanmac
description: >-
  Find and safely clean large macOS developer/tooling junk: /private/var/folders code_sign_clone folders, pnpm store versions, Xcode/iOS simulator runtimes/devices/MobileAsset orphans, Android SDKs, sleepimage, and app caches. Make sure to use this skill whenever the user asks to free disk space on macOS, asks whether a large macOS folder is useful, cleans developer caches, removes simulator/runtime/device data, or asks “what is this big folder?”.
---

# Cleanmac

Use this skill to find and safely remove disk hogs on Max's Mac. Prefer tool-managed cleanup over `rm -rf`, and explain what each item is before deleting it.

## Safety Ladder

1. Print size and purpose first: use `du -sh`, `ls -ldO@`, and `plutil -p` when useful.
2. Check active use before deleting app temp clones: `lsof +D "$path"`.
3. Quit the owning app before deleting its temp files; do not force-kill unless the user asks.
4. Never delete these parent directories wholesale: `/private/var/folders`, `/System/Library/AssetsV2`, `~/Library/Developer/CoreSimulator/Devices`.
5. Use Apple tools for simulators: `xcrun simctl ...` and Xcode Settings → Platforms.
6. Treat SIP-protected assets as Recovery-only cleanup; do not promise that `sudo rm` will work.

## Quick Audit

Run the smallest useful set for the user's question:

Include [OrbStack and Nix storage](references/orbstack.md) in every full Mac audit when present.

```bash
user_var_root="$(dirname "$(getconf DARWIN_USER_TEMP_DIR)")"
du -sh "$user_var_root"/{T,C,X} 2>/dev/null
find "$user_var_root/X" -maxdepth 1 -mindepth 1 -type d -print 2>/dev/null | while read -r d; do du -sh "$d"; done

du -sh ~/Library/pnpm/store ~/Library/Android ~/Library/Developer/CoreSimulator/Devices 2>/dev/null
# pnpm store prune can remove package-manager binaries auto-installed by pnpm/Corepack.
# On Max's machine it broke the pinned pnpm 11.1.2 path used by npm/Codex updates on 2026-06-26.
corepack --version 2>/dev/null && echo "⚠️  Corepack active — skip pnpm store prune unless you will rehydrate and verify pnpm/npm afterward" || true
command -v pnpm npm 2>/dev/null
pnpm store path 2>/dev/null
du -sh /System/Library/AssetsV2/com_apple_MobileAsset_iOSSimulatorRuntime 2>/dev/null
xcrun simctl runtime list 2>/dev/null
xcrun simctl list devices --json 2>/dev/null
```

## Home Dotfolder Audit

Use this before deleting hidden folders directly under `$HOME`. Default to audit and classify first; only delete caches, empty leftovers, or directories the user confirms are stale.

```bash
find "$HOME" -maxdepth 1 -mindepth 1 -type d -name '.*' -print0 |
  xargs -0 du -sh 2>/dev/null |
  sort -hr

python3 - <<'PY'
from pathlib import Path
import shutil, subprocess, time
home = Path.home()
keep = {
    '.ssh', '.aws', '.config', '.local', '.nvm', '.npm', '.bun', '.gradle',
    '.expo', '.android', '.codex', '.pi', '.agents', '.orbstack', '.vscode',
    '.wakatime', '.maestro', '.gem', '.Trash', '.beads', '.swiftpm'
}
cache = {'.cache', '.degit', '.vite-plus'}
app_roots = [Path('/Applications'), home / 'Applications']
for p in sorted(d for d in home.iterdir() if d.name.startswith('.') and d.is_dir()):
    name = p.name[1:]
    try:
        size = subprocess.check_output(['du', '-sh', str(p)], stderr=subprocess.DEVNULL, text=True).split()[0]
    except Exception:
        size = '?'
    has_file = subprocess.run(['find', str(p), '-type', 'f', '-print', '-quit'], capture_output=True, text=True).stdout.strip()
    age = int((time.time() - p.stat().st_mtime) / 86400)
    cmd = shutil.which(name)
    app = any(
        child.suffix == '.app' and name.lower() in child.name.lower()
        for root in app_roots if root.exists()
        for child in root.iterdir()
    )
    bucket = 'keep' if p.name in keep else 'cache' if p.name in cache else 'empty?' if not has_file else 'active?' if (cmd or app) else 'review'
    print(f'{bucket:8} {size:>8} {age:4}d {p}')
PY
```

Deletion rules:

- Never delete credential/state roots wholesale: `.ssh`, `.aws`, `.config`, `.local`, `.nvm`, `.npm`, `.bun`, `.gradle`, `.expo`, `.android`, `.codex`, `.pi`, `.agents`.
- For candidates, inspect contents with `find "$dir" -maxdepth 2 -print`; do not print token files such as `authtoken`, `credentials`, or config JSON.
- Confirm no open files with `lsof +D "$dir"` before deleting.
- Empty dotfolders are safe to delete; active apps may recreate them.
- App/tool caches such as `.cache`, `.degit`, and `.vite-plus` are safe to delete; tools recreate or redownload them.
- If a directory contains credentials or user state, keep it unless the user explicitly confirms the app/account is gone.

On 2026-07-07 this workflow removed empty leftovers (`.agentskills`, `.app-store`, `.biome`, `.hawtjni`, `.hypa`, `.iflow`, `.mcpjam`, `.sogouinput`) plus cache leftovers (`.degit`, `.vite-plus`, `.cache` children), leaving 56 hidden directories.

## Known Cleanup Targets

| Path or Pattern | What It Is | Safe Cleanup |
|---|---|---|
| `~/Library/Application Support/* Repair Backups` (e.g., `Astar Repair Backups`) | Original app copies, pre-repair settings, and one-off repair scripts/logs. Astar's original app copy was 264MB on 2026-10-03. | Once the app works, retain one fresh backup of its working settings. Confirm repair jobs have exited and `lsof +D` is empty, then move only the identified stale artifacts to Trash. Do not touch the installed app or live settings. Disk space is recovered only after Trash is emptied. |
| `/private/var/folders/.../X/com.openai.codex.code_sign_clone` | Codex Desktop code-signing/app bundle clones. Removed 14GB on 2026-06-21. | Quit Codex, confirm `lsof +D` is empty, then `rm -rf` only this folder. |
| `~/.cache/codex-runtimes` | Codex CLI/runtime cache. Removed 1.5GB on 2026-07-07. | Confirm `lsof +D ~/.cache/codex-runtimes` is empty, then delete the cache directory; Codex recreates or redownloads it. |
| `~/.cache/*` | XDG-style per-user CLI/tool caches such as opencode, corepack, giget, GitHub CLI, and MCP caches. Removed the remaining 473MB on 2026-07-07 after confirming no open files. | Confirm `lsof +D ~/.cache` is empty, then delete children of `~/.cache`, not the parent; tools recreate caches and may redownload package-manager shims. |
| `/private/var/folders/.../X/com.microsoft.edgemac.code_sign_clone` | Edge signing clones. Removing stale copies recovered 8.9GB on 2026-07-08. | Confirm Edge is closed and `lsof +D` is empty, then remove this exact directory. |
| `/private/var/folders/.../X/com.brave.Browser.code_sign_clone` | Brave Browser code-signing/app bundle clones. Removed empty leftover on 2026-07-08 after Brave was uninstalled. | Quit Brave with AppleScript, confirm `lsof +D` is empty, then `rm -rf` only this folder. |
| `~/Library/Application Support/{Caches/*-updater,web/{Cache,Code Cache,logs},Tockbot Dev/{Cache,Code Cache,logs},app_shell_cache_*}` plus old Edge updater versions/caches | Electron/Chromium caches, stale updater zips, app package caches, and old Edge updater app copies. Removed 3.4GB on 2026-06-21 from `/Users/max/Library/Application Support`. | Quit or verify no owning app has open files with `lsof`; delete only cache/log/update-version directories. Do not delete the Application Support parent, app profiles, settings, models, or current app runtimes. |
| `~/Library/Application Support/{Electron,TockTeam-Desktop-Dev}/{Cache,Code Cache,GPUCache,DawnWebGPUCache,DawnGraphiteCache}` | Chromium caches. About 1.9GB on Tao's Mac on 2026-11-27. | Confirm the app is closed and `lsof +D` is empty. Remove only the listed generated caches. |
| `~/Library/Application Support/Open Design` | Open Design app support, launcher/runtime channels, and namespaces. Removed 1.4GB on 2026-07-07 after user confirmed removal. | Delete only when Open Design is not running and the user no longer needs its local state/runtime. |
| `{/private/var/tmp,/private/var/folders/.../T}/SpeechModelCache` | macOS speech model cache/temp files. Removed 933MB on 2026-06-21. | Confirm `lsof +D` is empty; delete only the `SpeechModelCache` directories. Speech services may recreate them. |
| `/private/var/folders/.../T/node-compile-cache` | Node/Bun/Vitest compile cache under the user temp directory. Removed 457MB on 2026-06-30 while unblocking a push. | Delete only this cache directory; tools recreate it. |
| `$(getconf DARWIN_USER_CACHE_DIR)/clang/ModuleCache`, `$(getconf DARWIN_USER_TEMP_DIR)/jiti`, and `~/Library/Caches/org.swift.swiftpm/repositories` | Compiler and SwiftPM caches. About 0.78GB on Tao's Mac on 2026-11-27. | Check the owning tools and `lsof +D` before removing the exact cache. |
| `/private/var/folders/.../T/_MEI*` | PyInstaller one-file extraction directories, often containing temporary Python/MLX runtime bundles. Observed `_MEI0eituj` at 1.3GB on 2026-08-03. | Confirm `lsof +D` is empty and no process references the directory, then delete only the stale `_MEI*` directory; the executable recreates it when needed. |
| `/private/var/folders/.../T/{tockslider-electron-e2e-*,tockcoder-electron-e2e-*,tockspeaker-whisper-*,metro-cache,jest_dx,esbuild-*,pi-clipboard-*.png,pi-bash-*.log}` | Test bundles, Metro/Jest/esbuild caches, Pi clipboard images, and Pi bash logs in the user temp directory. Removed about 2GB on 2026-07-07. | Confirm no matching test/dev process is running, then delete only these temp patterns. |
| `/private/var/folders/.../T/tockspeaker-runtime-*` | TockSpeaker runtime smoke-test temp bundles/helpers. Removed 3.8GB on 2026-07-07 while unblocking an iOS smoke build. | Confirm no `tockspeaker`/`parakeet` processes are running; delete only these per-run temp directories. |
| `/private/var/tmp/com.apple.CoreSimulator.SimDevice.*` | Simulator temp logs left under `/private/var/tmp`. Removed 36MB on 2026-06-21. | Confirm `lsof +D` is empty; delete only stale per-device temp directories. |
| `/opt/homebrew` | Homebrew downloads and superseded versions. Homebrew 7.0.16 also autoremoved two formulae on 2026-11-27. Both original versions were restored. | Set `HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_AUTOREMOVE=1` for `brew cleanup --prune=all --dry-run` and its actual run. Preview `brew autoremove --dry-run` separately if removing installed formulae. |
| `~/Library/pnpm/store` | pnpm content-addressable storage. June 2026 pruning removed the pnpm 11.1.2 executable from `v11/links/@/pnpm` and broke npm updates. | Keep the store reported by `pnpm store path`. Older format directories can be removed after checking for pinned executable paths and open files. Use `pnpm store prune` only on explicit request. Warn first and verify `pnpm -v`, the pinned pnpm executable, and `npm -v` from a pinned project afterward. |
| `~/.bun/install/cache`, `~/.npm/_npx`, `~/.npm/_cacache`, `~/.cache/uv`, `~/Library/Caches/{CocoaPods,electron,@multicadesktop-updater,go-build,copilot,tockspeaker,node-gyp,pnpm,Homebrew,ms-playwright}` | Package manager, build, updater, and browser-test caches/temp installs. Removed about 5.3GB on 2026-06-26; removed `~/.npm/_npx` 1.4GB and `~/.cache/uv` 10.7MiB on 2026-07-07; removed another 2.3GB of `~/Library/Caches` children on 2026-07-07. | Prefer tool cleanup where available: `/Users/max/.nvm/versions/node/v22.22.0/bin/npm cache clean --force`, `uv cache clean`; then delete only cache/temp dirs such as Bun install cache, `~/.npm/_npx`, pnpm cache, and Playwright browser cache. Do **not** confuse `~/Library/Caches/pnpm` with `~/Library/pnpm/store`. |
| `~/Library/Caches/dotslash` | Dotslash app/tool cache. On 2026-07-07, `React Native DevTools.app` leftovers with `com.apple.macl` blocked `rm -rf`, leaving 258MB. | Try normal `rm -rf` first. If macOS denies deletion despite ownership, leave it or remove via Finder/Full Disk Access rather than fighting SIP/TCC from the agent. |
| `~/.bun/install/global/node_modules` | Bun global package install tree. Removed 1.2GB on 2026-07-07 after confirming no global Bun bins were present. | Remove only when the user accepts reinstalling Bun global packages; keep `~/.bun` itself. |
| `~/.expo/{ios-simulator-app-cache,expo-go,*-cache}` | Expo simulator app, Expo Go, template, schema, and native module caches. Removed 706MB on 2026-07-07. | Safe for Expo users; Expo recreates/redownloads these caches. Do not delete auth/state files unless intentionally resetting Expo. |
| `~/.codex/.tmp` | Codex temporary plugin and marketplace sync cache. Removed 303MB on 2026-07-07. | Confirm no Codex plugin sync is active; then delete `.tmp`. Codex recreates it. |
| `~/Library/Android` | Android SDK, emulator, build tools, NDK, and system images. Removed 4.3GB on 2026-06-21. | If the user does not build or test Android apps, `rm -rf ~/Library/Android`. |
| `~/.gradle/{wrapper/dists,daemon,caches}` | Gradle wrapper downloads, daemons, and caches used by Android/Expo local builds. Removed stale wrapper dists (`gradle-8.8-all`, `gradle-8.9-bin`, `gradle-8.13-bin`) plus daemon logs, shrinking `~/.gradle` from 940MB to 147MB on 2026-07-07; removed `~/.gradle/caches` (6.1GB, including the 4.4GB Gradle 9.3.1 cache) on 2026-08-03 after confirming no Gradle process or open handles. | Expo Android builds may need Gradle, so do not delete the whole `~/.gradle` directory unless the user accepts redownloading. Confirm no Gradle/Java build is running, then delete stale wrapper dists or caches; projects redownload the requested Gradle version. |
| `/System/Library/AssetsV2/com_apple_MobileAsset_iOSSimulatorRuntime` | Downloaded iOS Simulator runtime MobileAssets. Active runtime assets are useful; orphan assets can be huge. | Prefer Xcode Settings → Platforms or `xcrun simctl runtime delete`. Do not delete the whole folder. SIP-protected orphans may require Recovery. Current known orphan: `c0d3fd05106683ba0b3680d4d1afec65f098d700.asset`, iOS 18.5, about 8.3GB, protected by SIP. |
| `~/Library/Developer/CoreSimulator/Devices` | Simulator devices and their app data. Two unused iOS 26.5 devices took 3.8GB on 2026-08-03. | Use `xcrun simctl delete unavailable`. Measure individual device directories and use `xcrun simctl delete <UUID>` for devices confirmed obsolete. |
| `/Library/Developer/CoreSimulator/Caches` | System-wide CoreSimulator caches, especially dyld shared caches for installed simulator runtimes. Removed 6.6GB on 2026-06-21, including a stale iOS 18.5 cache and active iOS 26.5 cache; removed 3.0GB on 2026-06-26. | Prefer `xcrun simctl runtime dyld_shared_cache remove --all`; the cache may be regenerated next time a simulator runs. |
| `~/Library/Developer/Xcode/DerivedData` | Xcode build intermediates and indexes. | Safe to remove when Xcode is not building; Xcode recreates it. |
| Xcode Documentation Cache | Downloaded/generated Xcode documentation cache. | Safe to remove; Xcode recreates or redownloads it. |
| `~/.pi/agent/sessions`, `~/.pi/agent/sessions-night` | Pi session transcripts and logs. Removed old `~/.pi/agent/sessions` files older than 30 days, shrinking 4.2GB to 1.5GB on 2026-06-26. | Delete only old files, not the session root: `find ~/.pi/agent/sessions ~/.pi/agent/sessions-night -type f -mtime +30 -delete`; then remove empty dirs. Keep recent sessions for continuity/debugging. |
| `~/projects/tockbot/node_modules/.old_modules-*` | Stale package-manager backup folders under Tockbot `node_modules`. Removed 2.0GB on 2026-06-26. | Confirm `lsof +D` is empty, then delete only `.old_modules-*`. Do not delete active `node_modules` unless explicitly reinstalling dependencies. |
| `raycast-installed-proof.noindex-*` and private Mac builds | TockLauncher test apps and backups. The December 13, 2026 inventory found 80 copies. | [Verify ownership and preserve pending checks](references/tocklauncher.md) before removing individual bundles. |
| `~/projects/tockteam/.cache/raycast-private-mac-package.noindex-*/{stage,app-input/node_modules,deploy-source/node_modules}` | Re-creatable runtime and dependency copies from private TockTeam packaging. The 2026-11-26 cleanup retired copies from seven old builds and recovered about 23.8GB. | Match each root to its original verified build receipt and a completed retirement record for its private app. Check for open files, compare timestamps with the receipt, and exclude all paths reserved by the current handoff or held failure records. Remove only the verified staging directories and retain the build receipts, logs, and active resume artifacts. |
| `/private/var/tmp/tockteam-*-suite-*/source/{node_modules,.stage/node-runtime,.stage/dsh-runtime}` | Generated dependency and runtime copies in archived TockTeam test runs. 21.5GB of verified duplicate payload was removed on Tao's Mac on 2026-11-27. | Match the original preparation, source revision, and terminal receipt. Protect any archive referenced by the current handoff or execution state. Check that files are idle and compare copied contents, link targets, and modes against the retained seed. Remove only verified duplicate payloads. Record each seed path and keep the source, logs, and evidence. |
| OrbStack disk and `tockteam-nix-store{,-amd64,-arm64}` volumes | Sparse guest storage, Docker caches, and Nix build data. | [Inspect OrbStack and preview focused Nix cleanup](references/orbstack.md). |
| `/private/var/vm/sleepimage` | macOS safe-sleep/hibernation image. Observed 2GB on 2026-06-21. | Usually skip. It may be recreated; disabling hibernation is not worth the reliability tradeoff unless the user explicitly insists. |

## Simulator Size Helper

Use this when simulator devices look suspiciously large:

```bash
python3 - <<'PY'
import json, os, subprocess
raw = subprocess.check_output(['xcrun', 'simctl', 'list', 'devices', '--json'])
data = json.loads(raw)
for runtime, devices in data.get('devices', {}).items():
    if 'iOS' not in runtime:
        continue
    for d in devices:
        path = os.path.expanduser(f'~/Library/Developer/CoreSimulator/Devices/{d["udid"]}')
        try:
            size = subprocess.check_output(['du', '-sh', path], stderr=subprocess.DEVNULL).decode().split()[0]
        except Exception:
            size = '?'
        print(f'{size}\t{d.get("name")}\t{runtime.rsplit(".", 1)[-1]}\t{d["udid"]}\t{d.get("state")}')
PY
```

## Auto-Update This Skill

When you remove a new cleanup target in a future session, update this `SKILL.md` in the same turn unless the user says not to.

Add one row to **Known Cleanup Targets** with:

- the exact path or a safe pattern,
- what the item is,
- the safe cleanup method,
- the observed size and date,
- any caveat such as “quit app first”, “recreated automatically”, or “Recovery/SIP required”.

If the item is user-specific, include the general pattern and the exact example. After editing, run:

```bash
skill-validator check /Users/max/.agents/skills/cleanmac
```
