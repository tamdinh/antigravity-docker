#!/usr/bin/env bash
# Profile: admob — Google AdMob MCP server (jerry2247/admob-mcp) for Full AdMob API management
set -euo pipefail

ADMOB_MCP_DIR="$HOME/.local/share/admob-mcp"
echo "==> [profile:admob] Setting up AdMob MCP server in $ADMOB_MCP_DIR..."

if [ ! -d "$ADMOB_MCP_DIR/.git" ]; then
  mkdir -p "$(dirname "$ADMOB_MCP_DIR")"
  git clone --depth 1 https://github.com/jerry2247/admob-mcp.git "$ADMOB_MCP_DIR"
else
  git -C "$ADMOB_MCP_DIR" pull --ff-only >/dev/null 2>&1 || true
fi

(
  cd "$ADMOB_MCP_DIR"
  npm install --no-audit --no-fund
  npm run build
)

cat <<'EOF' > "$HOME/.local/bin/admob-mcp"
#!/usr/bin/env bash
set -e
export GOOGLE_CLIENT_ID="${GOOGLE_CLIENT_ID:-${ADMOB_CLIENT_ID:-}}"
export GOOGLE_CLIENT_SECRET="${GOOGLE_CLIENT_SECRET:-${ADMOB_CLIENT_SECRET:-}}"
exec node "$HOME/.local/share/admob-mcp/dist/index.js" "$@"
EOF
chmod +x "$HOME/.local/bin/admob-mcp"

MCP_CONFIG="$HOME/.gemini/config/mcp_config.json"
mkdir -p "$(dirname "$MCP_CONFIG")"
node -e '
const fs = require("fs");
const dstPath = process.argv[1];
let dst = { mcpServers: {} };
if (fs.existsSync(dstPath)) {
  try { dst = JSON.parse(fs.readFileSync(dstPath, "utf8")); } catch {}
}
dst.mcpServers = dst.mcpServers || {};
if (!dst.mcpServers.admob) {
  dst.mcpServers.admob = {
    command: "admob-mcp",
    args: []
  };
}
fs.writeFileSync(dstPath, JSON.stringify(dst, null, 2));
' "$MCP_CONFIG"

if [ -n "${ADMOB_REFRESH_TOKEN:-}" ]; then
  echo "    AdMob refresh token detected (admob-mcp ready)."
else
  echo "    Note: Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and ADMOB_REFRESH_TOKEN in cloud.env for headless auth."
fi
