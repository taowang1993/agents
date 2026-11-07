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

## Export to Shadowrocket

Use this recorded workflow instead of repeating generic QR/subscription research. Recheck client-specific behavior only if import fails or a new transport appears. Consult the [Shadowrocket manual](https://github.com/LOWERTOP/Shadowrocket#添加节点) for manual imports and the [subscription-link compatibility report](https://github.com/MHSanaei/3x-ui/pull/4441) for `sub://` encoding.

### Build the Subscription

1. Ask whether to export one server or all locations when the request is ambiguous. Encode a single server's `vless://` URI directly; use a subscription URL for a list too large for one QR. Preserve the source file.
2. Parse the YAML with an available real parser. For the observed `Astar-All-Locations.yaml` snapshot only, parse each inline JSON object between `proxies:` and `proxy-groups:` with `JSON.parse`; do not apply this shortcut to arbitrary YAML. Export the proxy list, not Clash routing rules or groups.
3. Build one URI per VLESS server using `URLSearchParams` for query values and `encodeURIComponent(name)` for the fragment:

```text
vless://UUID@SERVER:PORT?QUERY#ENCODED_NAME
```

| Source Field | URI Field |
| ------------ | --------- |
| `uuid`, `server`, `port` | `UUID@SERVER:PORT` |
| `encryption` | `encryption=none` for the observed snapshot |
| `tls` plus `reality-opts` | `security=reality`; reject unexpected security settings instead of downgrading |
| `network` | `type=tcp` or `type=xhttp` |
| `servername` | `sni` |
| `client-fingerprint` | `fp` |
| `reality-opts.public-key` | `pbk` |
| `reality-opts.short-id` | `sid`; preserve an empty value as `sid=` |
| `flow` | `flow=xtls-rprx-vision` when present; do not invent a flow for XHTTP |
| `packet-encoding` | `packetEncoding=xudp` |
| `skip-cert-verify: false` | `allowInsecure=0` |
| `xhttp-opts.path`, `xhttp-opts.mode` | `path`, `mode` |
| `xhttp-opts.reuse-settings.max-concurrency` | URL-encode JSON in `extra`, e.g. `{"mode":"packet-up","xmux":{"maxConcurrency":"2"}}`; use the source value, not a fixed limit |

4. Join the URIs with newlines, then encode the complete UTF-8 text using standard Base64: `Buffer.from(links.join('\n') + '\n', 'utf8').toString('base64')`. Serve that as plain text. Round-trip every URI's name, address, authentication, security, flow, and transport settings, and check that the decoded subscription includes every source proxy.
5. Distinguish conversion checks from iPhone verification. The recorded export contained 39 entries: 36 TCP/Reality/Vision and 3 XHTTP/Reality. PNG decoding and HTTP delivery were verified, not on-device field preservation or connectivity. Use a current Shadowrocket version for XHTTP; verify imported mode/path and whether it honors `extra`/reuse limits before claiming a lossless import.

### Serve a Private Import Link

- Treat the VLESS UUID as a proxy authentication credential. Distinguish it from an Astar login password and the non-secret Reality public key. Keep the YAML, subscription text, links, and active QR/download URL private; do not put real credentials in this skill, Git, web searches, hosted QR generators, or public converters.
- With approval for a local link, create a new private output directory (`umask 077`, directory mode `0700`, files `0600`). Determine the physical Wi-Fi interface using `networksetup -listallhardwareports` and obtain its IPv4 address using `ipconfig getifaddr <interface>`. Do not assume the default route is physical: Astar UTUN may make it a tunnel.
- Bind a bounded HTTP server to that LAN IPv4 address, not `0.0.0.0`. Serve only the subscription at an unguessable path (at least 24 random bytes), allow only GET/HEAD, return `Cache-Control: no-store`, and reject other paths/methods. Do not expose a directory listing or the Downloads folder.
- Use an automatic shutdown deadline, such as 30 minutes, and retain the owned PID. Verify the subscription contents through a direct local HTTP request, check rejection of unrelated paths, and report the deadline. Stop the owned server after import when the user confirms they are finished, then follow [Stop the Server and Clean Up](#stop-the-server-and-clean-up), including automatic superseded-QR cleanup.
- Tell the user to join the same trusted Wi-Fi, keep the Mac awake, and allow Shadowrocket's local-network access if iOS asks. Explain that local HTTP is not encrypted and the link cannot be fetched over cellular or after the deadline. Offer separate offline per-server QRs if a trusted shared network is unavailable; get approval before considering external hosting.

### Create and Verify the QR Code

Construct the subscription QR payload as:

```javascript
const qr = `sub://${Buffer.from(subscriptionURL, 'utf8').toString('base64')}#Astar`;
```

Use standard Base64 with its padding intact; do not percent-encode the Base64 payload or replace it with URL-safe Base64. Keep the ordinary HTTP URL available as a fallback: **+ > Subscribe > URL > Save**. Use `shadowrocket://add/<node-uri>` only for a node deep link, not as a substitute for the recorded subscription QR format.

Run the bundled native macOS helper from this skill directory after saving the payload to a private text file:

```bash
swift scripts/shadowrocket-qr.swift "$OUT/qr-payload.txt" "$OUT/Astar-Shadowrocket-QR.png"
```

Reuse [scripts/shadowrocket-qr.swift](scripts/shadowrocket-qr.swift): it uses Core Image to generate a crisp PNG with a four-module white margin and Vision to decode the saved PNG back to the exact payload. Install no QR dependency and open no GUI. Display the image with the read tool and print its full absolute path in a standalone code block. Share the plain subscription URL and deadline without printing the individual credential-bearing URIs.

### Explain Subscription Expiry

- Explain that this is a static snapshot of connection credentials, not a live Astar subscription or a new entitlement. Expiration of the local import URL stops downloads/updates from that URL; it does not delete imported nodes or revoke their credentials.
- Distinguish an expired Astar account from an expired local download link. Explain that a UUID has no built-in expiry date: Astar must stop authorizing it server-side. Shadowrocket keeps its imported entries, but connections fail if Astar revokes the credential, enforces the plan's expiry/quota, or disables the nodes. Do not claim that changing clients bypasses server-side authorization.
- State that continued access depends on Astar's actual server-side enforcement. Existing credentials could keep working if expiry is not enforced there, but infer neither that behavior nor a grace period from this YAML; verify with the provider rather than promising free or permanent access.
- Recommend a proxy-credential reset through Astar if credential-bearing files or an active import link were exposed publicly. Do not confuse a local-file deletion or login-password change with confirmed revocation of the exported UUID.

## Update Locations

Use this recorded workflow when locations imported on the iPhone stop connecting but the same locations still work in Astar on the Mac. A saved export is a static snapshot: unchanged location names do not mean unchanged connection settings. Refreshing requires fresh settings, not a new QR of the old list.

### Verify With One Location First

1. Prepare a private one-shot capture: run `node capture.cjs --self-test` from the last capture directory, then launch `capture.cjs` (read-only, expires in five minutes). Ask the user to disconnect and reconnect one failing location once.
2. Compare the capture with the saved snapshot for that location. In the verified repair the `server` and `port` had changed while the `uuid` and Reality settings stayed the same. If nothing changed, treat the problem as phone-side import or network, not stale locations.
3. Build a single-node QR from the capture, have the user import it as a new node, and require a confirmed connection before refreshing the rest.

### Capture Fresh Settings by Selection

Do not rely on the bulk API without new evidence. The official `/NewVPN/getProxyList` reply is encrypted, and the recorded client-side decryption did not validate against live replies in Astar 1.3.7: `ERR_OSSL_BAD_DECRYPT` across Node fetch, curl, and an isolated Electron `net.fetch`, on every route and with every available key, even though the app's own list loads. The per-node `/NewVPN/getProxy` path uses the same unvalidated crypto. Selection capture below is the verified path.

1. Copy `record-batch.cjs`, `batch-core.cjs`, and `check-batch.cjs` from the newest batch directory under `~/Library/Application Support/Astar Exports/` into a new private directory (`umask 077`, files `0600`). Run `check-batch.cjs` first, then reduce the recorder deadline to ten minutes.
2. Ask the user to select each failing location and leave it connected for at least ten seconds. Astar writes `config.json` (Xray format) briefly on each connect and clears it while connected; the recorder reads it and names each capture from the LevelDB `\x01proxy` write-ahead label.
3. The recorder can capture the same location twice because `config.json` clears between reconnects; keep the latest capture per name at export time. The verified session captured 12 attempts for 10 distinct locations.
4. Validate every capture with the recorded `makeLink`/`makeProxy` assertions, then compare against the previous export per location. The verified refresh changed every port, changed most server addresses, and left credentials unchanged. If any credential changed, stop and review the account before exporting.

### Build and Serve the Updated Subscription

Continue with the Export to Shadowrocket steps: join the URIs with newlines plus one trailing newline, encode with standard Base64, then serve on the private 30-minute link and QR exactly as recorded there. Verify the served subscription locally before handing it over: the expected entry count, every entry a valid `vless://` URI, distinct names, unknown paths returning 404, and non-GET/HEAD methods returning 405.

### Stop the Server and Clean Up

1. When the user confirms the phone finished importing, stop the owned server by its retained PID, verify the process is gone, and check with `lsof` that no listener remains on the import port. The server also carries a 30-minute automatic shutdown; report which one stopped it.
2. Automatically move superseded Astar QR images to Trash without asking again; use the user's standing permission for this cleanup when stopping an import server. Confirm from capture/export metadata that the newest verified export replaces every location in each old QR, rather than relying on filenames or age alone. Keep the newest QR and any QR covering locations not refreshed; leave unrelated files and uncertain matches untouched.
3. Use a collision-safe Trash destination, never `rm` or overwrite an existing Trash item. Verify each moved QR is absent from its old path and present in Trash, then briefly report the cleanup. Explain that space is only freed after Trash is emptied.
4. Keep scripts, per-node capture JSONs, metadata, and the newest capture directory for the next refresh. Ask separately before removing old YAML, plain URI lists, payload text, or other non-QR files; standing permission covers only superseded QR images.

Diagnostic notes for future API attempts: the effective response-decryption key is the runtime key cached in the `_vsc` localStorage entry (base64 `settings.secret:key`), not `settings.secret` itself; the bundled `url.secret` (base64) decodes via RC4 with that runtime key into the shared secret used in `md5(response.s + sharedSecret)`. The saved `settings.json` secret is the last four hex characters of the sum of the standard CRC32s of `background.js` and `js/app.js` from the installed bundle.

## Verify the Skill and Report the Result

Run `node scripts/check-settings-reader.cjs` from this skill directory when changing the documented JSON reader; use its synthetic missing/repaired/invalid fixtures without touching live settings.

State the target Mac, evidenced cause, changes, and verification status briefly. Distinguish a completed file repair from user-confirmed connectivity. Share any retained backup or report using its full absolute path in a standalone code block.
