#!/usr/bin/env bash
# Profile: web — Node/JS package managers and Web deployment CLIs (Vercel, Cloudflare Pages, Dokploy)
set -euo pipefail

echo "==> [profile:web] Installing Web & Deployment CLI tools..."
npm install -g \
  bun \
  pnpm \
  yarn \
  vercel \
  wrangler \
  @dokploy/cli \
  @dokploy/mcp
