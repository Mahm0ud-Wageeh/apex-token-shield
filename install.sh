#!/usr/bin/env sh
# Apex Token Shield — macOS & Linux One-Command Bootstrapper
set -eu

REPO_URL="https://github.com/Mahm0ud-Wageeh/apex-token-shield.git"
INSTALL_HOME="$HOME/.apex-token-shield"
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" 2>/dev/null && pwd || pwd)"

if [ -f "$SCRIPT_DIR/install.mjs" ]; then
  node "$SCRIPT_DIR/install.mjs" "$@"
else
  TMP_DIR="$(mktemp -d 2>/dev/null || mktemp -d -t 'apex-shield')"
  trap 'rm -rf "$TMP_DIR"' EXIT
  git clone --depth 1 "$REPO_URL" "$TMP_DIR" >/dev/null 2>&1
  node "$TMP_DIR/install.mjs" "$@"
fi

BIN_DIR="$INSTALL_HOME/bin"
for RC_FILE in "$HOME/.zshrc" "$HOME/.bashrc"; do
  if [ -f "$RC_FILE" ] && ! grep -q ".apex-token-shield/bin" "$RC_FILE"; then
    printf '\n# Apex Token Shield\nexport PATH="$HOME/.apex-token-shield/bin:$PATH"\n' >> "$RC_FILE"
  fi
done

echo "[Apex Token Shield] Ready. Run 'ats audit' or 'ats gain' anytime."
