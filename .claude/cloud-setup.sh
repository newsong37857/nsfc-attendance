#!/usr/bin/env bash
# Installs dependencies when this repo is opened in a Claude Code cloud session
# (claude.ai/code). Does nothing on Mike's Mac, where everything is already installed.
set -euo pipefail
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
cd "$CLAUDE_PROJECT_DIR"
npm ci --no-audit --no-fund
echo "attendance-app ready: npm run lint, npx tsc --noEmit. npm run build needs the Supabase variables set in the cloud environment."
