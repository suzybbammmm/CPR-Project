#!/bin/bash
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
echo "node: $(node -v 2>&1)  npm: $(npm -v 2>&1)"
bash "$(dirname "$0")/run_all.sh"
echo "검증 완료 — 이 창은 닫아도 됩니다."
