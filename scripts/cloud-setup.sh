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

cat <<'EOF' > "$HOME/.local/bin/load-gcp-secrets"
#!/usr/bin/env node
'use strict';
const fs = require('fs');
const crypto = require('crypto');

function parseServiceAccount(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (fs.existsSync(trimmed)) {
    return JSON.parse(fs.readFileSync(trimmed, 'utf8'));
  }
  if (trimmed.startsWith('{')) {
    return JSON.parse(trimmed);
  }
  return JSON.parse(Buffer.from(trimmed, 'base64').toString('utf8'));
}

function base64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claim}`;
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(unsigned);
  const signature = sign.sign(sa.private_key, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const assertion = `${unsigned}.${signature}`;

  const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) {
    throw new Error(`OAuth token exchange failed (${res.status})`);
  }
  const data = await res.json();
  return data.access_token;
}

function parsePayloadToEnv(secretShortName, payloadText, out) {
  const trimmed = payloadText.trim();
  if (!trimmed) return;

  // 1. JSON object bundle: flat {"KEY": "VAL"} or structured {"github": {"token": "..."}, ...}
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const nestedMap = {
          github: { token: 'GH_TOKEN' },
          vercel: { token: 'VERCEL_TOKEN', org_id: 'VERCEL_ORG_ID', project_id: 'VERCEL_PROJECT_ID' },
          cloudflare: { token: 'CLOUDFLARE_API_TOKEN', api_token: 'CLOUDFLARE_API_TOKEN', account_id: 'CLOUDFLARE_ACCOUNT_ID' },
          expo: { token: 'EXPO_TOKEN' },
          unity: {
            id: 'UNITY_SERVICE_ACCOUNT_ID',
            service_account_id: 'UNITY_SERVICE_ACCOUNT_ID',
            secret: 'UNITY_SERVICE_ACCOUNT_SECRET',
            service_account_secret: 'UNITY_SERVICE_ACCOUNT_SECRET',
            email: 'UNITY_EMAIL',
            password: 'UNITY_PASSWORD',
            license: 'UNITY_LICENSE',
            license_base64: 'UNITY_LICENSE',
          },
          admob: { client_id: 'GOOGLE_CLIENT_ID', client_secret: 'GOOGLE_CLIENT_SECRET', refresh_token: 'ADMOB_REFRESH_TOKEN', publisher_id: 'ADMOB_PUBLISHER_ID' },
          dokploy: { url: 'DOKPLOY_URL', api_key: 'DOKPLOY_API_KEY' },
          browserless: { token: 'BROWSERLESS_TOKEN', api_url: 'BROWSERLESS_API_URL' },
          anthropic: { api_key: 'ANTHROPIC_API_KEY' },
        };
        for (const [k, v] of Object.entries(obj)) {
          if (v === null || v === undefined || v === '') continue;
          if (typeof v === 'object' && !Array.isArray(v)) {
            const groupMap = nestedMap[k.toLowerCase()];
            for (const [subK, subV] of Object.entries(v)) {
              if (subV === null || subV === undefined || subV === '') continue;
              const mapped = groupMap && groupMap[subK.toLowerCase()];
              const envKey = mapped || `${k}_${subK}`.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();
              if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(envKey)) {
                let val = String(subV);
                if (envKey === 'UNITY_LICENSE' && !val.trimStart().startsWith('<')) {
                  try {
                    const decoded = Buffer.from(val.trim(), 'base64').toString('utf8');
                    if (decoded.trimStart().startsWith('<')) val = decoded;
                  } catch {}
                }
                out[envKey] = val;
              }
            }
          } else {
            const envKey = /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && k === k.toUpperCase()
              ? k
              : k.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();
            if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(envKey)) out[envKey] = String(v);
          }
        }
        return;
      }
    } catch {}
  }

  // 2. .env multi-line or KEY=VALUE format
  const lines = trimmed.split(/\r?\n/);
  const envEntries = [];
  let looksLikeEnv = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const cleaned = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIdx = cleaned.indexOf('=');
    if (eqIdx > 0) {
      const key = cleaned.slice(0, eqIdx).trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
        looksLikeEnv = true;
        let val = cleaned.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        envEntries.push([key, val]);
      }
    }
  }
  if (looksLikeEnv && envEntries.length > 0 && (lines.length > 1 || secretShortName.toLowerCase().includes('env'))) {
    for (const [k, v] of envEntries) out[k] = v;
    return;
  }

  // 3. Single secret value -> export as normalized secret name
  const envKey = secretShortName.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(envKey)) {
    out[envKey] = trimmed;
  }
}

async function accessSecret(token, resourceVersionPath) {
  const url = `https://secretmanager.googleapis.com/v1/${resourceVersionPath}:access`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data.payload || !data.payload.data) return null;
  return Buffer.from(data.payload.data, 'base64').toString('utf8');
}

async function listAllSecrets(token, projectId) {
  const secrets = [];
  let pageToken = '';
  do {
    const qs = pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : '';
    const url = `https://secretmanager.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/secrets${qs}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      throw new Error(`Failed to list secrets (${res.status})`);
    }
    const data = await res.json();
    if (Array.isArray(data.secrets)) secrets.push(...data.secrets);
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return secrets;
}

function shellEscape(val) {
  return `'${String(val).replace(/'/g, "'\\''")}'`;
}

async function main() {
  const rawSa = process.env.GCP_SA_KEY;
  if (!rawSa) process.exit(0);

  const sa = parseServiceAccount(rawSa);
  if (!sa || !sa.client_email || !sa.private_key) {
    throw new Error('Invalid GCP_SA_KEY service account JSON');
  }
  const projectId = process.env.GCP_PROJECT_ID || sa.project_id;
  if (!projectId) {
    throw new Error('Missing GCP_PROJECT_ID and project_id in GCP_SA_KEY');
  }

  const token = await getAccessToken(sa);
  const envMap = {};
  const explicit = process.env.GCP_SECRET_NAME || process.env.GCP_SECRET_NAMES || '';

  if (explicit.trim()) {
    for (const entry of explicit.split(',').map((s) => s.trim()).filter(Boolean)) {
      const resource = entry.includes('/versions/')
        ? entry
        : entry.startsWith('projects/')
          ? `${entry}/versions/latest`
          : `projects/${projectId}/secrets/${entry}/versions/latest`;
      const shortName = resource.split('/secrets/')[1].split('/')[0];
      const payload = await accessSecret(token, resource);
      if (payload !== null) parsePayloadToEnv(shortName, payload, envMap);
    }
  } else {
    const prefix = process.env.GCP_SECRET_PREFIX || '';
    const secrets = await listAllSecrets(token, projectId);
    for (const s of secrets) {
      const shortName = s.name.split('/secrets/')[1];
      if (prefix && !shortName.startsWith(prefix)) continue;
      const payload = await accessSecret(token, `${s.name}/versions/latest`);
      if (payload !== null) parsePayloadToEnv(shortName, payload, envMap);
    }
  }

  const keys = Object.keys(envMap);
  for (const k of keys) {
    process.stdout.write(`export ${k}=${shellEscape(envMap[k])}\n`);
  }
  console.error(`    Loaded ${keys.length} variable(s) from Google Cloud Secret Manager (project: ${projectId}).`);
}

main().catch((err) => {
  console.error(`    Warning: Failed to load secrets from Google Cloud Secret Manager: ${err.message}`);
  process.exit(0);
});
EOF
chmod +x "$HOME/.local/bin/load-gcp-secrets"

if [ -n "${GCP_SA_KEY:-}" ]; then
  echo "    GCP_SA_KEY detected, fetching secrets from Google Cloud Secret Manager..."
  eval "$("$HOME/.local/bin/load-gcp-secrets")"
fi

for rc in "$HOME/.bashrc" "$HOME/.profile"; do
  touch "$rc"
  if ! grep -q '\.local/bin' "$rc"; then
    echo 'export PATH="$HOME/.local/bin:$PATH"' >> "$rc"
  fi
  if [ -n "$CLOUD_ENV_FILE" ] && ! grep -q "$CLOUD_ENV_FILE" "$rc"; then
    echo "[ -f \"$CLOUD_ENV_FILE\" ] && set -a && source \"$CLOUD_ENV_FILE\" && set +a" >> "$rc"
  fi
  if ! grep -q 'load-gcp-secrets' "$rc"; then
    echo '[ -n "${GCP_SA_KEY:-}" ] && command -v load-gcp-secrets >/dev/null 2>&1 && eval "$(load-gcp-secrets 2>/dev/null)" || true' >> "$rc"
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

case "$ARCH" in
  x86_64) ZW_TARGET="x86_64-unknown-linux-gnu" ;;
  aarch64|arm64) ZW_TARGET="aarch64-unknown-linux-gnu" ;;
  *) ZW_TARGET="" ;;
esac

if [ -n "$ZW_TARGET" ]; then
  ZW_TAG="$(curl -fsSL "https://api.github.com/repos/sai2fast/zword/releases/latest" 2>/dev/null | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1 || true)"
  ZW_TAG="${ZW_TAG:-v0.2.2}"
  ZW_ARCHIVE="zword-${ZW_TAG}-${ZW_TARGET}.tar.gz"
  TMP_ZW="$(mktemp -d)"
  if curl -fsSL "https://github.com/sai2fast/zword/releases/download/${ZW_TAG}/${ZW_ARCHIVE}" -o "${TMP_ZW}/${ZW_ARCHIVE}" && \
     curl -fsSL "https://github.com/sai2fast/zword/releases/download/${ZW_TAG}/SHA256SUMS" -o "${TMP_ZW}/SHA256SUMS" && \
     (cd "${TMP_ZW}" && grep "${ZW_ARCHIVE}" SHA256SUMS | sha256sum -c - >/dev/null 2>&1); then
    tar -xzf "${TMP_ZW}/${ZW_ARCHIVE}" -C "${TMP_ZW}"
    find "${TMP_ZW}" -type f \( -name "zword" -o -name "zword-mcp" \) -exec cp {} "$HOME/.local/bin/" \;
    chmod +x "$HOME/.local/bin/zword" "$HOME/.local/bin/zword-mcp"
    echo "    Installed zword & zword-mcp (${ZW_TAG}) from sai2fast/zword"
  else
    echo "    Warning: Failed to download or verify zword (${ZW_TAG}), skipping."
  fi
  rm -rf "${TMP_ZW}"
else
  echo "    Skipping zword: unsupported architecture ($ARCH)"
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

# Merge MCP servers (vercel, expo, dokploy, browserless, cloudflare, rea, craft-anything, zword) without overwriting existing ones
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

if command -v claude >/dev/null 2>&1 && [ -x "$HOME/.local/bin/zword-mcp" ]; then
  mkdir -p "$HOME/zword/store" "$HOME/zword/samples"
  claude mcp add --scope user zword -- \
    "$HOME/.local/bin/zword-mcp" \
    --store "$HOME/zword/store" \
    --import-root "$HOME/zword/samples" \
    --tools compact >/dev/null 2>&1 || true
fi

echo "==> Setup complete!"
