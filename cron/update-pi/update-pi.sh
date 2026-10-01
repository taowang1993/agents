#!/bin/bash
set -euo pipefail

LOG="$HOME/Library/Logs/update-pi.log"
mkdir -p "$(dirname "$LOG")"
exec >>"$LOG" 2>&1
echo "=== $(date) ==="

. "$(dirname "${BASH_SOURCE[0]}")/../env.sh"
cd "$HOME"

pi update
hash -r # A pnpm self-update can move the executable into its bin directory.
pi update --extensions

echo "Done. Pi $(pi --version) and its extensions updated."
echo ""
