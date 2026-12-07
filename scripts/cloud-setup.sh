#!/usr/bin/env bash
# Antigravity Remote Cloud Environment Setup Script
# Core setup + modular per-project environment profiles (scripts/profiles/*.sh)
# Replicates antigravity-docker tooling, skills, rules, and MCP servers
# inside Google Antigravity Cloud without requiring root/sudo privileges.

set -euo pipefail

AVAILABLE_PROFILES=("web" "expo" "python" "flutter" "java" "rust" "unity" "admob")
DEFAULT_PROFILES="web,expo,python"

REQUESTED_PROFILES=""
AUTO_DETECT=false
RUN_ALL=false

usage() {
  cat <<'EOF'
Usage: cloud-setup.sh [OPTIONS]

Options:
  -p, --profiles <list>   Comma-separated profiles to install (e.g. web,flutter)
      --auto              Auto-detect profiles from files in the current directory
      --all               Install all available profiles
      --list              List available profiles and exit
  -h, --help              Show this help message

Available profiles:
  web       bun, pnpm, yarn, vercel, wrangler (Cloudflare Pages), dokploy
  expo      eas-cli for Expo / React Native mobile builds
  python    uv, poetry, pipenv, virtualenv
  flutter   Flutter SDK & Dart (rootless in ~/.local/share/flutter)
  java      SDKMAN + JDK 21 (Temurin), Maven, Gradle
  rust      rustup, cargo, clippy, rustfmt
  unity     Unity CLI standalone binary (~/.local/bin/unity)
  admob     Google AdMob MCP server (jerry2247/admob-mcp, Full Read/Write)

Environment variables:
  CLOUD_PROFILES          Comma-separated default profiles (e.g. CLOUD_PROFILES=web,rust)
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -p|--profiles)
      REQUESTED_PROFILES="${2:-}"
      shift 2
      ;;
    --profiles=*)
      REQUESTED_PROFILES="${1#*=}"
      shift
      ;;
    --auto)
      AUTO_DETECT=true
      shift
      ;;
    --all)
      RUN_ALL=true
      shift
      ;;
    --list)
      printf '%s\n' "${AVAILABLE_PROFILES[@]}"
      exit 0
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

echo "==> [1/6] Configuring user PATH, env file, and npm prefix (~/.local)..."
mkdir -p "$HOME/.local/bin" "$HOME/.gemini/config/skills" "$HOME/.gemini/config/rules"
export PATH="$HOME/.local/bin:$PATH"

# Auto-load uploaded env file if present in Antigravity Remote Cloud (/home/antigravity/upload)
CLOUD_ENV_FILE=""
for candidate in "/home/antigravity/upload/cloud.env" "/home/antigravity/upload/.env" "./cloud.env" "./.env"; do
  if [ -f "$candidate" ]; then
    CLOUD_ENV_FILE="$candidate"
    break
  fi
done

if [ -n "$CLOUD_ENV_FILE" ]; then
  echo "    Loading environment variables from $CLOUD_ENV_FILE..."
  set -a
  # shellcheck disable=SC1090
  source "$CLOUD_ENV_FILE"
  set +a
fi

for rc in "$HOME/.bashrc" "$HOME/.profile"; do
  touch "$rc"
  if ! grep -q '\.local/bin' "$rc"; then
    echo 'export PATH="$HOME/.local/bin:$PATH"' >> "$rc"
  fi
  if [ -n "$CLOUD_ENV_FILE" ] && ! grep -q "$CLOUD_ENV_FILE" "$rc"; then
    echo "[ -f \"$CLOUD_ENV_FILE\" ] && set -a && source \"$CLOUD_ENV_FILE\" && set +a" >> "$rc"
  fi
done

npm config set prefix "$HOME/.local"

detect_profiles() {
  local detected=()
  [ -f "pubspec.yaml" ] && detected+=("flutter")
  if [ -f "app.json" ] || { [ -f "package.json" ] && grep -q '"expo"' package.json 2>/dev/null; }; then
    detected+=("expo")
  fi
  [ -f "package.json" ] && detected+=("web")
  if [ -f "pyproject.toml" ] || [ -f "requirements.txt" ] || [ -f "setup.py" ]; then
    detected+=("python")
  fi
  if [ -f "pom.xml" ] || [ -f "build.gradle" ] || [ -f "build.gradle.kts" ]; then
    detected+=("java")
  fi
  [ -f "Cargo.toml" ] && detected+=("rust")
  [ -f "ProjectSettings/ProjectVersion.txt" ] && detected+=("unity")

  if [ ${#detected[@]} -eq 0 ]; then
    echo "$DEFAULT_PROFILES"
  else
    local IFS=,
    echo "${detected[*]}"
  fi
}

# Resolve target profiles: CLI flags > CLOUD_PROFILES env > default
if [ "$RUN_ALL" = true ]; then
  TARGET_PROFILES_STR="$(IFS=,; echo "${AVAILABLE_PROFILES[*]}")"
elif [ -n "$REQUESTED_PROFILES" ]; then
  TARGET_PROFILES_STR="$REQUESTED_PROFILES"
elif [ "$AUTO_DETECT" = true ]; then
  TARGET_PROFILES_STR="$(detect_profiles)"
elif [ -n "${CLOUD_PROFILES:-}" ]; then
  TARGET_PROFILES_STR="$CLOUD_PROFILES"
else
  TARGET_PROFILES_STR="$DEFAULT_PROFILES"
fi

IFS=',' read -ra SELECTED_PROFILES <<< "$TARGET_PROFILES_STR"
echo "    Active profiles: ${SELECTED_PROFILES[*]}"

echo "==> [2/6] Installing core AI & MCP CLI tools..."
npm install -g \
  rea-agents \
  @anthropic-ai/claude-code \
  mcp-remote \
  skills \
  add-mcp

echo "==> [3/6] Installing craft-anything-cli & MCP wrapper scripts..."
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64) CA_ARCH="x86_64" ;;
  aarch64|arm64) CA_ARCH="aarch64" ;;
  *) CA_ARCH="" ;;
esac

if [ -n "$CA_ARCH" ]; then
  CA_TAG="$(curl -fsSL "https://api.github.com/repos/storytold/craft-anything/releases/latest" 2>/dev/null | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1 || true)"
  CA_TAG="${CA_TAG:-v0.6.1}"
  CA_VER="${CA_TAG#v}"
  TMP_CA="$(mktemp -d)"
  if curl -fsSL "https://github.com/storytold/craft-anything/releases/download/${CA_TAG}/craft-anything-${CA_VER}-linux-${CA_ARCH}.tar.gz" -o "${TMP_CA}/ca.tar.gz"; then
    tar -xzf "${TMP_CA}/ca.tar.gz" -C "${TMP_CA}" --wildcards "*/bin/craft-anything-cli"
    mv "${TMP_CA}"/*/bin/craft-anything-cli "$HOME/.local/bin/craft-anything-cli"
    chmod +x "$HOME/.local/bin/craft-anything-cli"
    echo "    Installed craft-anything-cli (${CA_TAG}) from storytold/craft-anything"
  else
    echo "    Warning: Failed to download craft-anything-cli (${CA_TAG}), skipping."
  fi
  rm -rf "${TMP_CA}"
else
  echo "    Skipping craft-anything-cli: unsupported architecture ($ARCH)"
fi

cat <<'EOF' > "$HOME/.local/bin/browserless-mcp"
#!/usr/bin/env bash
set -e
DEFAULT_URL="https://mcp.browserless.io/mcp"
TOKEN="${BROWSERLESS_TOKEN:-${BROWSERLESS_API_KEY:-}}"
API_URL="${BROWSERLESS_API_URL:-}"
TARGET_URL=""
ARGS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    http://*|https://*) TARGET_URL="$1"; shift ;;
    *) ARGS+=("$1"); shift ;;
  esac
done
[ -z "$TARGET_URL" ] && TARGET_URL="$DEFAULT_URL"
EXTRA_HEADERS=()
[ -n "$TOKEN" ] && EXTRA_HEADERS+=(--header "Authorization: Bearer ${TOKEN}")
[ -n "$API_URL" ] && EXTRA_HEADERS+=(--header "x-browserless-api-url: ${API_URL}")
exec mcp-remote "$TARGET_URL" "${EXTRA_HEADERS[@]}" "${ARGS[@]}"
EOF
chmod +x "$HOME/.local/bin/browserless-mcp"

cat <<'EOF' > "$HOME/.local/bin/cloudflare-mcp"
#!/usr/bin/env bash
set -e
DEFAULT_URL="https://mcp.cloudflare.com/mcp"
TOKEN="${CLOUDFLARE_API_TOKEN:-}"
TARGET_URL=""
ARGS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    http://*|https://*) TARGET_URL="$1"; shift ;;
    *) ARGS+=("$1"); shift ;;
  esac
done
[ -z "$TARGET_URL" ] && TARGET_URL="$DEFAULT_URL"
EXTRA_HEADERS=()
[ -n "$TOKEN" ] && EXTRA_HEADERS+=(--header "Authorization: Bearer ${TOKEN}")
exec mcp-remote "$TARGET_URL" "${EXTRA_HEADERS[@]}" "${ARGS[@]}"
EOF
chmod +x "$HOME/.local/bin/cloudflare-mcp"

echo "==> [4/6] Syncing Skills, Rules, MCP config & Profile scripts from antigravity-docker..."
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
CUSTOM_SRC=""
PROFILES_DIR=""
TMP_REPO=""

if [ -d "./customizations" ] && [ -d "./scripts/profiles" ]; then
  CUSTOM_SRC="./customizations"
  PROFILES_DIR="./scripts/profiles"
elif [ -n "$SCRIPT_DIR" ] && [ -d "$SCRIPT_DIR/profiles" ] && [ -d "$SCRIPT_DIR/../customizations" ]; then
  CUSTOM_SRC="$SCRIPT_DIR/../customizations"
  PROFILES_DIR="$SCRIPT_DIR/profiles"
else
  TMP_REPO="$(mktemp -d)"
  trap 'rm -rf "$TMP_REPO"' EXIT
  REPO_URL="https://github.com/tamdinh/antigravity-docker.git"
  if [ -n "${GH_TOKEN:-${GITHUB_TOKEN:-}}" ]; then
    REPO_URL="https://x-access-token:${GH_TOKEN:-${GITHUB_TOKEN}}@github.com/tamdinh/antigravity-docker.git"
  fi
  git clone --depth=1 --filter=blob:none --sparse "$REPO_URL" "$TMP_REPO" >/dev/null 2>&1
  git -C "$TMP_REPO" sparse-checkout set customizations scripts/profiles >/dev/null 2>&1
  CUSTOM_SRC="$TMP_REPO/customizations"
  PROFILES_DIR="$TMP_REPO/scripts/profiles"
fi

if [ -d "$CUSTOM_SRC/skills" ]; then
  for s in "$CUSTOM_SRC/skills"/*; do
    if [ -d "$s" ]; then
      sname="$(basename "$s")"
      [ ! -d "$HOME/.gemini/config/skills/$sname" ] && cp -r "$s" "$HOME/.gemini/config/skills/"
    fi
  done
fi

if [ -d "$CUSTOM_SRC/rules" ]; then
  for r in "$CUSTOM_SRC/rules"/*; do
    if [ -f "$r" ]; then
      rname="$(basename "$r")"
      [ ! -f "$HOME/.gemini/config/rules/$rname" ] && cp "$r" "$HOME/.gemini/config/rules/"
    fi
  done
fi

# Merge MCP servers (vercel, expo, dokploy, browserless, cloudflare, rea, craft-anything) without overwriting existing ones
if [ -f "$CUSTOM_SRC/mcp_config.json" ]; then
  node -e '
const fs = require("fs");
const srcPath = process.argv[1];
const dstPath = process.argv[2];
const src = JSON.parse(fs.readFileSync(srcPath, "utf8"));
let dst = { mcpServers: {} };
if (fs.existsSync(dstPath)) {
  try { dst = JSON.parse(fs.readFileSync(dstPath, "utf8")); } catch {}
}
dst.mcpServers = { ...(src.mcpServers || {}), ...(dst.mcpServers || {}) };
fs.writeFileSync(dstPath, JSON.stringify(dst, null, 2));
' "$CUSTOM_SRC/mcp_config.json" "$HOME/.gemini/config/mcp_config.json"
fi

echo "==> [5/6] Running selected environment profiles (${SELECTED_PROFILES[*]})..."
for profile in "${SELECTED_PROFILES[@]}"; do
  profile="$(echo "$profile" | xargs)"
  [ -z "$profile" ] && continue
  profile_script="$PROFILES_DIR/${profile}.sh"
  if [ -f "$profile_script" ]; then
    bash "$profile_script"
  else
    echo "    Warning: Unknown profile '$profile' (not found at $profile_script), skipping." >&2
  fi
done

echo "==> [6/6] Configuring Git & CLI auth (if env vars are provided)..."
[ -n "${GIT_USER_NAME:-}" ] && git config --global user.name "$GIT_USER_NAME"
[ -n "${GIT_USER_EMAIL:-}" ] && git config --global user.email "$GIT_USER_EMAIL"

if [ -n "${DOKPLOY_URL:-}" ] && [ -n "${DOKPLOY_API_KEY:-}" ] && command -v dokploy >/dev/null 2>&1; then
  dokploy auth -u "$DOKPLOY_URL" -t "$DOKPLOY_API_KEY" >/dev/null 2>&1 || true
fi

if [ -n "${VERCEL_TOKEN:-}" ]; then
  mkdir -p "$HOME/.vercel"
  printf '{"token":"%s"}\n' "$VERCEL_TOKEN" > "$HOME/.vercel/auth.json"
fi

if [ -n "${CLOUDFLARE_API_TOKEN:-}" ]; then
  echo "    Cloudflare API token detected (wrangler & cloudflare-mcp ready)."
fi

echo "==> Setup complete!"
