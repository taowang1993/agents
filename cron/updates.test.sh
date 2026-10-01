#!/bin/bash
set -euo pipefail

DIR=$(cd "$(dirname "$0")" && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
PYTHON_BIN=$(command -v python3)
export HOME="$TMP/home" TEST_TRACE="$TMP/commands"
mkdir -p "$HOME/Library/pnpm/bin" "$HOME/.agents" "$HOME/.nvm"

# Reproduce an M2-style environment without Node on PATH.
printf '%s\n' 'export CRON_NVM_READY=1' 'node() { echo test-nvm-node; }' >"$HOME/.nvm/nvm.sh"
/bin/bash -eu -c '
    command() {
        if [ "$*" = "-v node" ] && [ "${CRON_NVM_READY:-0}" = 0 ]; then return 1; fi
        builtin command "$@"
    }
    . "$1/env.sh"
    [ "$(node)" = test-nvm-node ]
' _ "$DIR"

cat >"$HOME/Library/pnpm/bin/pi" <<'SH'
#!/bin/bash
printf 'pi %s\n' "$*" >>"$TEST_TRACE"
if [ "$*" = 'update --extensions' ]; then exit "${FAIL_EXTENSIONS:-0}"; fi
if [ "$*" = --version ]; then echo test-pi; fi
SH
cat >"$HOME/Library/pnpm/bin/brew" <<'SH'
#!/bin/bash
case "$1" in
    upgrade) exit "${FAIL_BREW:-0}" ;;
    info) echo '{"formulae":[]}' ;;
    leaves) : ;;
esac
SH
cat >"$HOME/Library/pnpm/bin/pnpm" <<'SH'
#!/bin/bash
case "$1" in
    update) exit "${FAIL_PNPM:-0}" ;;
    list) echo '[{"dependencies":{}}]' ;;
esac
SH
chmod +x "$HOME/Library/pnpm/bin/"*
printf '## CLI Tools\n| `pi` | Pi |\n## Launch Agents\n' >"$HOME/.agents/AGENTS.md"

PATH=/usr/bin:/bin /bin/bash "$DIR/update-pi/update-pi.sh"
grep -qx 'pi update' "$TEST_TRACE"
grep -qx 'pi update --extensions' "$TEST_TRACE"
grep -q 'Done.' "$HOME/Library/Logs/update-pi.log"
if FAIL_EXTENSIONS=1 PATH=/usr/bin:/bin /bin/bash "$DIR/update-pi/update-pi.sh"; then
    echo 'Extension update failures must produce a nonzero exit.' >&2
    exit 1
fi

# Self-update can create pnpm/bin/pi while the old pnpm/pi path is cached.
rm "$HOME/Library/pnpm/bin/pi"
cat >"$HOME/Library/pnpm/pi" <<'SH'
#!/bin/bash
if [ "$*" = update ]; then
    cp "$0" "$HOME/Library/pnpm/bin/pi"
elif [ "$0" != "$HOME/Library/pnpm/bin/pi" ]; then
    echo 'The obsolete Pi executable was reused.' >&2
    exit 1
fi
echo test-pi
SH
chmod +x "$HOME/Library/pnpm/pi"
PATH=/usr/bin:/bin /bin/bash "$DIR/update-pi/update-pi.sh"

PATH=/usr/bin:/bin /bin/bash "$DIR/update-packages/update-packages.sh"
if FAIL_PNPM=1 PATH=/usr/bin:/bin /bin/bash "$DIR/update-packages/update-packages.sh"; then
    echo 'pnpm update failures must produce a nonzero exit.' >&2
    exit 1
fi
if FAIL_BREW=1 PATH=/usr/bin:/bin /bin/bash "$DIR/update-packages/update-packages.sh"; then
    echo 'Homebrew update failures must produce a nonzero exit.' >&2
    exit 1
fi

cat >"$HOME/Library/pnpm/bin/launchctl" <<'SH'
#!/bin/bash
case "$1" in
    list) : ;; # The caller may be outside the GUI bootstrap context.
    print)
        case "$2" in
            gui/*/com.max.update-packages)
                printf '%s = {\n\tstate = not running\n\tlast exit code = 7\n}\n' "$2" ;;
            *) exit 1 ;;
        esac ;;
    print-disabled)
        printf '"com.max.update-packages" => enabled\n"com.max.cleanup-processes" => disabled\n' ;;
esac
SH
chmod +x "$HOME/Library/pnpm/bin/launchctl"
PATH="$HOME/Library/pnpm/bin:/usr/bin:/bin" "$PYTHON_BIN" "$DIR/manage.sh" list >"$TMP/jobs"
grep -Eq '^update-packages[[:space:]]+loaded[[:space:]].*[[:space:]]7[[:space:]]' "$TMP/jobs"
grep -Eq '^cleanup-processes[[:space:]]+disabled[[:space:]]' "$TMP/jobs"

echo 'cron update tests passed'
