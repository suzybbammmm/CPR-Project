#!/bin/bash
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE/../../frontend" && npx vite --host 127.0.0.1 --port 5199 2>&1 | tee "$HERE/dev.log"
