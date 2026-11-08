#!/bin/bash
# 재도전/음성 코치 변경 검증용 스크립트 (결과는 이 폴더의 *.log 로 저장됨)
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
rm -f "$HERE"/*.log "$HERE/done.flag"
cd "$ROOT/frontend" || exit 1
{ echo "== vitest"; npx vitest run 2>&1; echo "exit=$?"; } > "$HERE/vitest.log"
{ echo "== lint"; npm run lint 2>&1; echo "exit=$?"; } > "$HERE/lint.log"
{ echo "== build"; npm run build 2>&1; echo "exit=$?"; } > "$HERE/build.log"
cd "$ROOT/backend" || exit 1
{
  echo "== backend"
  for PY in ./venv/bin/python python3 python; do
    if command -v "$PY" >/dev/null 2>&1 && "$PY" -c "import aiosqlite" >/dev/null 2>&1; then
      echo "using $PY"; "$PY" -B -m unittest discover -s . -p 'test_*.py' -v 2>&1; echo "exit=$?"; break
    fi
  done
} > "$HERE/backend.log"
echo done > "$HERE/done.flag"
