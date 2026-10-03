---
name: astar
description: >-
  Diagnose and repair Astar on macOS: damaged-app or signing errors, Intel versus
  Apple Silicon builds, privileged helper problems, failed Los Angeles or other
  node connections, missing UTUN settings, CLI proxy conflicts,
  and copying a working Astar installation between Macs. Use whenever the user
  mentions Astar, Astar.app, com.astar.helper, or UTUN startup problems in Astar.
  Do not use for unrelated VPN products.
---

# Astar on macOS

## Safety and Scope

- Identify the target Mac before changing anything. For remote Macs, load the installed `ssh` skill and verify the hostname and login account.
- Start with read-only checks. Ask before changing app signatures, quarantine, shell exports, DNS, routes, or proxy settings.
- Preserve account settings and unrelated preferences. Copy only the requested app or network fields; derive network addresses separately on each Mac.
- Back up files before replacement. Require Astar to be closed before replacing its app or editing its settings: it caches settings in memory and can overwrite external edits.
- Ask the user to close, reopen, and test Astar. Do not attach to their existing window, launch the native app through shell commands, send Apple Events, or take over their input. Follow the extended-display guard if isolated GUI verification is permitted.
- Keep Gatekeeper and antivirus enabled. Treat ad-hoc signing as a local repair, not proof of vendor authenticity; get approval, preserve entitlements, and use a trusted installer or known-good copy.
- Query only the helper's read-only version command by default. Get approval for tunnel creation tests, avoid changing routes or DNS during such tests, and always clean up the temporary tunnel. Do not use its generic privileged execution interface.

## Read-Only Diagnosis

1. Record the exact error and selected proxy mode; distinguish app startup, local core startup, tunnel startup, and remote-node connection failures.
2. Verify the app version, CPU architecture, signature, and actual running executable. Expect Apple Silicon Macs to use an `arm64` build; do not confuse Electron renderer helpers with the privileged network helper.
3. Inspect the helper service, socket, local listener, physical default route, and IPv4 tunnel interface. Treat “Installed” or a listening port as partial evidence, not proof of connectivity.
4. Parse the saved settings with a real JSON parser and inspect only network fields. Avoid printing account identifiers, secrets, or subscription configuration. Do not interpret a parser failure as missing settings: macOS `plutil` rejected Astar's JSON during the verified repair.

Use these commands on the chosen Mac:

```bash
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' /Applications/Astar.app/Contents/Info.plist
/usr/bin/file /Applications/Astar.app/Contents/MacOS/Astar
/usr/bin/codesign --verify --deep --strict /Applications/Astar.app
/bin/launchctl print system/com.astar.helper
/usr/bin/codesign --verify --strict /Library/PrivilegedHelperTools/com.astar.helper
ls -l /var/run/astar-helper.sock
printf '{"id":"astar-read-only","cmd":"version"}\n' | /usr/bin/nc -w 3 -U /var/run/astar-helper.sock
/usr/sbin/lsof -nP -iTCP:58309 -sTCP:LISTEN
/sbin/route -n get default
/sbin/ifconfig -a
```

Use macOS's built-in Perl parser when Node is unavailable, including over SSH:

```bash
/usr/bin/perl -MJSON::PP -e '
local $/;
open my $fh, "<", $ARGV[0] or die $!;
my $s = decode_json(<$fh>);
for my $key (qw(proxyModel sysProxyModel gateway defaultIp winTunAddr winTunGw winTunMask)) {
  print "$key: ", exists($s->{$key}) ? encode_json($s->{$key}) : "[missing]", "\n";
}
' "$HOME/Library/Application Support/astar/settings.json"
```

## Repair Missing UTUN Settings

Use this branch only after confirming Astar's UTUN mode and missing or invalid fields. Apply the following verified Astar 1.3.7 behavior cautiously to other versions; inspect their code or settings before assuming the same schema.

- Interpret `proxyModel: 1` as System Proxy and `proxyModel: 3` as UTUN. Preserve `sysProxyModel` and other preferences unless the user requests a change.
- Check `defaultIp` first: Astar 1.3.7 dereferences it during macOS UTUN startup before starting the core/helper. Its automatic initialization of this object and the tunnel addresses runs only on Windows. Reproduce the resulting `startFail` without blaming the remote server or shell exports.
- Fill only the identified network fields after approval:

| Field | Value |
| ----- | ----- |
| `defaultIp.interfaces` | Derive the current physical default-route interface, such as `en0`. |
| `defaultIp.ip` | Derive that interface's current IPv4 address; never copy another Mac's LAN address. |
| `gateway` | Derive the physical default gateway. |
| `winTunAddr` | Use the approved working tunnel address; the verified default was `20.0.0.2`. |
| `winTunGw` | Use the paired tunnel gateway; the verified default was `20.0.0.1`. |
| `winTunMask` | Use the approved subnet mask; the saved default was `255.255.255.0`. |

1. Confirm Astar is closed and resolve the physical interface, IPv4 address, and gateway again. Stop if the default interface is a tunnel or the addresses cannot be determined safely. Check for subnet conflicts before reusing tunnel defaults.
2. Back up the latest settings under `$HOME/Library/Application Support/Astar Repair Backups/` with private permissions. Re-read the live file and stop if it changed since the snapshot.
3. Validate IPv4 inputs, preserve every unrelated key, and atomically replace the settings file while preserving its permissions. Verify the saved network values and unchanged account preferences against the backup.
4. Ask the user to reopen Astar and retry their chosen node. Verify the listener and an IPv4 `utun` interface matching Astar's configured tunnel address, then obtain a real connectivity result. Do not report success from a helper version response or another VPN's interface.

If quitting Astar would disconnect the chat, offer an explicitly approved, bounded one-time local repair that waits for the app/core to exit and logs its result. Derive addresses when the repair executes, include a deadline, and verify that the repair process exits. Do not run a persistent watcher or quit/relaunch the app automatically.

## Explain CLI Proxy Behavior

- Explain System Proxy as application-level proxy preferences; expect some CLI tools to require environment variables because they ignore macOS proxy preferences.
- Explain UTUN as interception of routed IP traffic according to Astar's routing rules; avoid promising that every destination uses the remote node.
- Check the active port and protocol rather than assuming `58309` always accepts HTTP. In the verified 1.3.7 build, expect HTTP on the base port and SOCKS on base-plus-one in System Proxy mode, but SOCKS on the base port in UTUN mode. Allow for port fallback when the preferred ports are busy.
- Recommend removing explicit HTTP proxy exports when staying in UTUN mode, with approval before editing `.zshrc`. Explain that an explicit local proxy skips UTUN's interception step, not Astar itself; an HTTP export pointing to a SOCKS listener can fail.
- Explain `no_proxy` as a bypass of explicit application proxies, not a bypass of UTUN routing. Do not invoke an `astar-proxy` system-proxy toggle as part of a UTUN repair.
- Tell the user to clear inherited variables in their terminal after removing exports; sourcing `.zshrc` does not unset old values or update already-running programs:

```bash
unset http_proxy https_proxy no_proxy
```

## Copy Between Macs and Clean Up

1. Verify both hosts and architectures. Stage the trusted app on the destination using `rsync -a --extended-attributes`; do not overwrite the installed bundle during transfer.
2. Verify the staged copy's deep signature and file checksums before replacement. If Apple's rsync fails to checksum synthetic `._` entries during an extended-attribute dry run, compare actual files with `rsync -a --checksum --dry-run --itemize-changes` without the extended-attribute flag; retain signature verification.
3. Require the destination app to remain closed. Back up its original app, swap in the verified copy, verify again, and preserve its live settings. Leave the local source untouched.
4. Check the destination's privileged helper separately. Do not assume copying the app installs the root helper or transfers working network settings; have the user install the helper through Astar when needed.
5. When asked to copy network settings, transfer only the requested fields and derive the destination's own physical address/interface. Do not copy the whole settings file or the source Mac's account identity.
6. Clean backups only when requested. Confirm no repair job or open file uses them, then move the identified stale copies to Trash; leave the installed app and live settings untouched. Explain that space is recovered only after Trash is emptied.

## Verify the Skill and Report the Result

Run `node scripts/check-settings-reader.cjs` from this skill directory when changing the documented JSON reader; use its synthetic missing/repaired/invalid fixtures without touching live settings.

State the target Mac, evidenced cause, changes, and verification status briefly. Distinguish a completed file repair from user-confirmed connectivity. Share any retained backup or report using its full absolute path in a standalone code block.
