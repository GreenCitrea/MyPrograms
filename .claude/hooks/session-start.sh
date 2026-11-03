#!/bin/bash
# Make Node.js v26.13.0 (LTS "Lithium") the session's Node in Claude Code cloud sessions.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

NODE_VERSION="26.13.0"
export NVM_DIR="${NVM_DIR:-/opt/nvm}"
node_bin="$NVM_DIR/versions/node/v$NODE_VERSION/bin"

# Install only if this version is missing
if [ ! -x "$node_bin/node" ]; then
  # nvm.sh isn't safe under `set -eu` (it returns non-zero when no default is set)
  set +eu
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh" --no-use
  nvm install "$NODE_VERSION" >&2 && nvm alias default "$NODE_VERSION" >&2
  status=$?
  set -eu
  if [ "$status" -ne 0 ] || [ ! -x "$node_bin/node" ]; then
    echo "session-start: failed to install Node $NODE_VERSION" >&2
    exit 1
  fi
fi

# Put Node 26 ahead of the preinstalled Node 22 for the whole session
if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  echo "export PATH=\"$node_bin:\$PATH\"" >> "$CLAUDE_ENV_FILE"
fi
