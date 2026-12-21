# Headless Antigravity Docker Agent with Remote Control, Sidecars & IDE

Run Google Antigravity in **headless Remote Control mode** on your server.
Connect to your agent from any browser via your reverse proxy or local network
with built-in password protection, an integrated **Sidecar Manager** for
scheduled agent prompts and autonomous workers, a **VS Code Web IDE** for
inspecting project files, a **Host Web Terminal** for running commands on
the host machine, and **External Model Providers** for using Anthropic,
OpenAI, or local Ollama directly in Antigravity. The web gateway is
powered by **Bun** and **Hono** for ultra-fast startup and low memory usage.

---

## 🚀 Docker Compose

This repository is an independent project and builds its own image from the maintained `Dockerfile`. Start the complete application with:

```sh
docker compose up --build -d
```

The root `Dockerfile` and `docker-compose.yml` are the canonical build and local deployment configuration. Custom startup behavior and helper scripts are kept under `scripts/fork/`, with packaged agent rules and skills under `customizations/`. Keep credentials in `.env` or your deployment platform's secret store; never commit them.

To test the running image:

```sh
bash scripts/fork/test-host-docker.sh
```

---

## 🚀 Deploying with Dokploy

Use `docker-compose.dokploy.yml` when deploying this project as a Compose service in Dokploy. It builds the repository's root `Dockerfile`, maps host port `4400` to container port `4400`, and attaches the service to Dokploy's `dokploy-network` for domain routing. The port mapping also permits direct host access; restrict it with your host firewall if you want access only through Dokploy's HTTPS proxy.

1. Push this repository and the desired branch to GitHub.
2. In Dokploy, create a **Compose** service from the Git repository, select the branch, and set the Compose file path to `docker-compose.dokploy.yml`.
3. Add the environment variables in Dokploy before deploying. Set a strong, unique `AUTH_PASSWORD`. Optionally provide `GCP_ADC_FILE` as described below for the Google Cloud Developer MCP; when left unset, ADC is skipped. Add API tokens only for integrations you intend to use; do not put credential contents in the Compose file or commit them to Git.
4. Deploy the service and wait for the image build and container startup to complete.
5. In the service's **Domains** settings, add your hostname and route it to service `antigravity`, container port `4400`, using HTTP between Dokploy's proxy and the container. Enable HTTPS/TLS in Dokploy. Dokploy should manage its generated Traefik labels for the domain; avoid committing labels tied to a specific Dokploy project or hostname. The Compose file also publishes port `4400` on the host, so use your firewall to restrict direct access if needed.
6. Open the deployed domain and enter `AUTH_PASSWORD` on the login screen. Click **Continue**; only after the password is verified does the Google sign-in step appear. Click **Continue with Google**, sign in in the opened tab, then paste the authorization code or full callback URL. The workspace opens after Google sign-in completes; credentials persist in the Gemini volume. Restart the service after first sign-in if the agent does not reconnect automatically.

### Google Cloud ADC for the Developer Knowledge MCP

The Google Cloud Developer MCP needs Application Default Credentials (ADC), separately from Antigravity's Google sign-in and the `GCP_SA_KEY` option used by `cloud-setup.sh`. This integration is optional: when `GCP_ADC_FILE` is set, the Dokploy Compose file mounts that host ADC JSON file read-only at `/run/secrets/gcp-adc.json` and sets `GOOGLE_APPLICATION_CREDENTIALS` to that container path. When `GCP_ADC_FILE` is unset, the service still deploys and `GOOGLE_APPLICATION_CREDENTIALS` is left unset.

1. Place an ADC-compatible JSON credential file on the VPS outside the repository. For the default container UID/GID, one example is:
   ```bash
   sudo install -d -o 1000 -g 1000 -m 0750 /etc/dokploy/secrets
   sudo install -o 1000 -g 1000 -m 0440 /path/to/adc-credentials.json /etc/dokploy/secrets/gcp-adc.json
   ```
   If `PUID` or `PGID` differs from `1000`, use those values for ownership so the container can read the file. Use an ADC-compatible credential/configuration for an identity authorized to call the required APIs; prefer workload identity federation where available, otherwise use a restricted service-account credential. Treat the file as a secret and never commit it.
2. (Optional) In Dokploy's environment variables for this Compose service, set `GCP_ADC_FILE` to the file's **absolute path on the VPS**, for example `/etc/dokploy/secrets/gcp-adc.json`. This is the host path; inside the container the fixed path is `/run/secrets/gcp-adc.json`. If you leave `GCP_ADC_FILE` unset, the mount is skipped and the Google Cloud Developer MCP simply runs without ADC.
3. Redeploy/recreate the service. If ADC is configured, verify the path without printing credential contents:
   ```bash
   printf 'ADC path: %s\n' "$GOOGLE_APPLICATION_CREDENTIALS"
   test -r "$GOOGLE_APPLICATION_CREDENTIALS" && echo "ADC file is readable"
   ```
4. Once the file is readable, restart `google-cloud-developer_developer-knowledge` from the **Plugins** tab. If it still fails, check that the credential identity has access to the Google APIs the MCP uses.

The named volumes `antigravity-workspace`, `antigravity-gemini`, and `antigravity-ssh` survive redeployments. Back up the Gemini volume regularly; it contains OAuth credentials and agent configuration. Deleting those volumes will remove the corresponding persistent data.

`DOKPLOY_URL` and `DOKPLOY_API_KEY` are optional credentials for using the Dokploy CLI/MCP tools *from inside the agent*. They are not required to deploy this service in Dokploy. Store them as Dokploy environment variables only if you want to enable that capability.

---

## ⚙️ Configuration

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PUID` | `1000` | User ID for the internal developer user. Set to your host user's UID to prevent file permission mismatches. |
| `PGID` | `1000` | Group ID for the internal developer user. Set to your host group's GID to prevent file permission mismatches. |
| `RC_NAME` | `server-agent` | Identifier name for this server instance. |
| `AGY_PORT` | `4400` | Port exposed by the built-in web gateway. |
| `AGY_HUB_PORT` | `4402` | Internal upstream port passed to `agy --hub-port`. |
| `AUTH_PASSWORD` | *(empty)* | Optional password to protect web access. When set, prompts for login and remembers session for 30 days. |
| `BLOCK_TELEMETRY` | `true` | When `true` (default), blocks Google usage telemetry, analytics, crash reporting, and diagnostic tracking domains via in-container DNS sinkholing (`0.0.0.0`) and disables OpenTelemetry exporters, while keeping Gemini model APIs and authentication working seamlessly. |
| `ENABLE_IDE` | `true` | Set to `false` to disable the VS Code Web IDE service and hide its UI button. |
| `ENABLE_TERMINAL` | `true` | Set to `false` to disable the Web Terminal service and hide its UI button. |
| `TERMINAL_MODE` | `auto` | Terminal operational mode. Options: `auto`, `choice`, `container` (or `local`), `host`. <br>• `auto`: Displays an interactive 3-second selection menu defaulting to container shell when `HOST_SSH_USER` is empty; connects to host when set. <br>• `choice`: Always displays the interactive selection menu. <br>• `container`: Bypasses SSH completely and directly launches an internal Bash shell in `/workspace` with pre-installed developer tools (`agy`, `git`, `gh`, `vercel`, `eas`, `dokploy`, `claude`, `node`, `python3`, `uv`, etc.). <br>• `host`: Strictly initiates an interactive SSH connection to the host machine. |
| `HOST_SSH_USER` | *(empty)* | Host username used by the Web Terminal when connecting to the host machine via SSH. When left empty and `TERMINAL_MODE=auto`, defaults to the container shell. |
| `HOST_SSH_HOST` | `host.docker.internal` | Hostname/IP used by Web Terminal to reach the host machine. |
| `HOST_SSH_PORT` | `22` | SSH port on the host machine. |
| `HOST_SSH_DIR` | *(host user home)* | *(Optional)* Absolute directory on the host machine to automatically `cd` into when opening the Web Terminal. |
| `SSH_PRIVATE_KEY` | *(empty)* | *(Optional)* Raw or base64-encoded private key string automatically imported into `/home/developer/.ssh/id_ed25519` at runtime. |
| `GIT_USER_NAME` | *(empty)* | Optional Git user.name configured globally for developer commits. |
| `GIT_USER_EMAIL` | *(empty)* | Optional Git user.email configured globally for developer commits. |
| `GH_TOKEN` / `GITHUB_TOKEN` | *(empty)* | Optional GitHub Personal Access Token for GitHub CLI (`gh`). Automatically authenticates `gh` commands without manual login. |
| `VERCEL_TOKEN` | *(empty)* | Optional Vercel API Token for Vercel CLI deployments. |
| `VERCEL_ORG_ID` | *(empty)* | *(Optional)* Vercel Team/Organization ID for team-scoped deployments. |
| `VERCEL_PROJECT_ID` | *(empty)* | *(Optional)* Vercel Project ID to link deployments to a specific project. |
| `CLOUDFLARE_API_TOKEN` | *(empty)* | *(Optional)* Cloudflare API Token (with **Cloudflare Pages: Edit**) for `wrangler` deployments and `cloudflare-mcp` (`https://mcp.cloudflare.com/mcp`). |
| `CLOUDFLARE_ACCOUNT_ID` | *(empty)* | *(Optional)* Cloudflare Account ID used by `wrangler` in non-interactive container/CI deployments. |
| `EXPO_TOKEN` | *(empty)* | *(Optional)* Expo Access Token for EAS Cloud builds, submissions, and OTA updates without interactive login. |
| `UNITY_SERVICE_ACCOUNT_ID` | *(empty)* | *(Optional)* Unity Service Account Key ID for unattended Unity CLI (`unity`) authentication. |
| `UNITY_SERVICE_ACCOUNT_SECRET` | *(empty)* | *(Optional)* Unity Service Account Secret Key for unattended Unity CLI (`unity`) authentication. |
| `UNITY_EMAIL` | *(empty)* | *(Optional)* Unity account email for headless Unity Editor / GameCI license activation. |
| `UNITY_PASSWORD` | *(empty)* | *(Optional)* Unity account password for headless Unity Editor / GameCI license activation. |
| `UNITY_LICENSE` | *(empty)* | *(Optional)* Contents of the Unity `.ulf` license file for headless Unity Editor (`-batchmode`) / GameCI builds. |
| `GOOGLE_CLIENT_ID` / `ADMOB_CLIENT_ID` | *(empty)* | *(Optional)* Google OAuth 2.0 Desktop Client ID for `admob-mcp`. |
| `GOOGLE_CLIENT_SECRET` / `ADMOB_CLIENT_SECRET` | *(empty)* | *(Optional)* Google OAuth 2.0 Desktop Client Secret for `admob-mcp`. |
| `ADMOB_REFRESH_TOKEN` | *(empty)* | *(Optional)* Google OAuth Refresh Token for headless `admob-mcp` authentication. |
| `ADMOB_PUBLISHER_ID` | *(empty)* | *(Optional)* Default AdMob Publisher ID (e.g. `pub-1234567890123456`). |
| `ADMOB_READONLY` | *(empty)* | *(Optional)* Set to `1` to disable all AdMob write tools and run `admob-mcp` in read-only mode. |
| `GCP_ADC_FILE` | *(empty — ADC skipped)* | *(Optional)* Absolute VPS host path to an ADC-compatible JSON credential file, mounted read-only as `/run/secrets/gcp-adc.json`. When unset, no ADC file is mounted and `GOOGLE_APPLICATION_CREDENTIALS` stays unset. Do not commit the file. |
| `GCP_SA_KEY` | *(empty)* | *(Optional)* Google Cloud Service Account JSON (file path, raw JSON, or base64) used by `scripts/cloud-setup.sh` (`load-gcp-secrets`) to pull all tokens/keys from Google Cloud Secret Manager. |
| `GCP_PROJECT_ID` | *(from `GCP_SA_KEY`)* | *(Optional)* Override GCP Project ID when fetching secrets from Secret Manager. |
| `GCP_SECRET_NAME` | *(empty — fetch all)* | *(Optional)* Specific secret name(s) or version path(s) (comma-separated) to fetch instead of listing all secrets in the project. |
| `GCP_SECRET_PREFIX` | *(empty)* | *(Optional)* Filter secret names by prefix when auto-listing all secrets in Secret Manager. |
| `CLOUD_PROFILES` | `web,expo,python` | *(Optional)* Comma-separated list of environment profiles for `scripts/cloud-setup.sh` (e.g. `web,flutter,unity,admob`). |
| `DOKPLOY_URL` | *(empty)* | *(Optional)* Dokploy server URL (e.g. `https://panel.dokploy.com` or `http://<ip>:3000`) for remote server management. |
| `DOKPLOY_API_KEY` | *(empty)* | *(Optional)* Dokploy API Key for non-interactive Dokploy CLI and Dokploy MCP authentication. |
| `BROWSERLESS_TOKEN` | *(empty)* | *(Optional)* Browserless API Token for Browserless hosted MCP server (`https://mcp.browserless.io/mcp`). Enables passwordless browser automation without OAuth. |
| `BROWSERLESS_API_URL` | *(empty)* | *(Optional)* Custom or regional Browserless endpoint (e.g. `https://production-lon.browserless.io` or self-hosted). Defaults to US West (`https://production-sfo.browserless.io`). |
| `ANTHROPIC_API_KEY` | *(empty)* | *(Optional)* Anthropic API Key for external Anthropic models in Antigravity and headless Claude Code CLI (`claude`). |
| `TRUST_PROXY` | `false` | When `true`, trusts `X-Forwarded-For` from reverse proxies for rate limiting. |
| `ALLOWED_ORIGINS` | *(empty)* | Optional comma-separated list of allowed CORS origins. |
| `CUSTOM_MODEL_TIMEOUT_SECONDS` | `600` | Optional global timeout in seconds for external model completion requests (default: 10 minutes). |
| `CUSTOM_MODEL_TIMEOUT_MS` | *(empty)* | Optional global timeout in milliseconds (overrides `CUSTOM_MODEL_TIMEOUT_SECONDS`). |

### Volumes

| Volume | Container Path | Description |
| :--- | :--- | :--- |
| `<location-of-projects>` | `/workspace` | Host directory where your Git repositories and codebases live. |
| `<location-of-config>` | `/home/developer/.gemini` | Host directory where Antigravity OAuth tokens, project configs, and sidecar definitions persist. |
| `<location-of-ssh>` | `/home/developer/.ssh` | *(Recommended)* Host directory persisting container-dedicated SSH keys and configs. |
| `<location-of-gitconfig>` | `/home/developer/.gitconfig` | *(Optional)* Host file persisting container Git configuration. |

---

## 🔑 Setup & Authentication

### Step 1: One-Time Google Authentication from the Web UI
Start the service in daemon mode:

```bash
docker compose up -d
```

Open `http://<your-server-ip>:4400`. Enter the gateway `AUTH_PASSWORD` and click **Continue**. The Google sign-in step appears only after the password is verified.

1. Click **Continue with Google**.
2. Open the Google sign-in link in a new tab and sign in.
3. Copy the authorization code or the full callback URL, paste it into the page, and click **Complete sign-in**. The workspace opens after Google sign-in completes.

The Antigravity CLI handles the OAuth exchange and stores credentials in the persistent Gemini config volume. Google sign-in does **not** replace the gateway password; both steps are required to open the workspace.

After the first successful connection, the agent credential is shared by the server, so other devices and browsers skip Google sign-in: they only enter the gateway password. The Google step appears again only when the server-side agent connection is missing or expired (for example, the Gemini volume was cleared or the token was revoked).

While logged in, open `/agent` to check the agent connection and reconnect it without re-entering the gateway password. Reconnecting replaces the current agent account for this gateway. Gateway sessions are persisted in the Gemini volume (`~/.gemini/gateway-sessions.json`, mode 600), so a container restart no longer logs you out; deleting that file (or the volume) requires the gateway password again.

If you are using an older image that does not support the web flow, use the terminal fallback:

```bash
docker compose run --rm antigravity setup
```

### Step 2: Restart the Agent After First Sign-In
If the running agent does not reconnect automatically after sign-in, restart it so it reloads the saved credentials:

```bash
docker compose restart antigravity
```

### Step 3: Configure Dedicated SSH Keys & Git Identity (Recommended)
To keep your container isolated from host credentials, generate dedicated SSH
keys and Git identity inside the container:

**1. Generate dedicated SSH keypair:**
```bash
docker compose exec antigravity ssh-keygen -t ed25519 -C "antigravity-container" -f /home/developer/.ssh/id_ed25519 -N ""
```

**2. Configure Git identity:**
```bash
docker compose exec antigravity git config --global user.name "Your Name"
docker compose exec antigravity git config --global user.email "your.email@example.com"
```

**3. Authorize public key:**
Display the generated public key:
```bash
docker compose exec antigravity cat /home/developer/.ssh/id_ed25519.pub
```
- **For GitHub / GitLab**: Add this public key under **Settings → SSH and GPG
  keys** (or as a repository **Deploy Key** with write access).
- **For Host Web Terminal**: If `ENABLE_TERMINAL=true` is enabled to run
  commands on the host machine, append the public key to your host's
  `~/.ssh/authorized_keys` (on Unraid, save to
  `/boot/config/ssh/root/authorized_keys` to persist across reboots).

---

## 🌐 Accessing the Agent & Workspace Services

Navigate to `http://<your-server-ip>:4400` in your browser (or through your
reverse proxy). If configured, enter your `AUTH_PASSWORD` on the login screen to
unlock your session for 30 days.

Once logged in, all services are accessible directly or via the **Draggable Floating Tools Dock** (which can be dragged to any position on the screen to avoid obstructing the chat UI):

| Service | Path | Description | Authentication |
| :--- | :--- | :--- | :--- |
| **Google Antigravity UI** | `/` | Main chat and conversation interface. Equipped with a **Draggable Floating Tools Dock** for launching workspace tools with auto-remembered screen placement. | Protected 🔒 |
| **Custom Models** | `/models` | Web UI for configuring Anthropic, OpenAI, or local Ollama endpoints in Antigravity's model selector. | Protected 🔒 |
| **Sidecar Manager** | `/sidecars` | Web UI for defining, scheduling, and monitoring background sidecars and recurring agent prompts. | Protected 🔒 |
| **VS Code Web IDE** | `/ide/` | Full-featured VS Code in the browser for viewing and editing raw project files in `/workspace`. | Protected 🔒 |
| **Web Terminal** | `/terminal/` | Web terminal running interactive container Bash sessions (`/workspace`) or SSH sessions to the host machine (configurable via `TERMINAL_MODE`). | Protected 🔒 |
| **Health & Service Status** | `/status` | Real-time health check endpoint for monitoring service uptime. | **Public / Unauthenticated** 🟢 |

---

## 🧠 External Model Providers (Anthropic, OpenAI, Ollama)

`antigravity-docker` includes native support for integrating external model
providers directly into Antigravity's primary agent harness (terminal sandbox,
file diff engine, live artifacts, and subagents).

Access the configuration page by clicking **Custom Models** in the left
navigation pane of the Antigravity UI or navigating directly to `/models`.

### Supported Providers & Protocols:
- **Anthropic Messages API**: Connect Anthropic models via your Anthropic
  API key (`sk-ant-...`). Thinking blocks stream directly into
  Antigravity's collapsible Thoughts drawer.
- **OpenAI & OpenAI-Compatible Endpoints**: Connect official OpenAI models
  or compatible self-hosted endpoints such as local Ollama, vLLM, or
  DeepSeek.

### Key Features:
- **Dynamic Dropdown Injection**: Enabled external models are automatically
  injected into Antigravity's model selector without DOM scraping or browser
  extensions.
- **Thinking Level Expansion**: Models configured with thinking capability
  automatically expand into **Low**, **Medium**, and **High** thinking levels
  in the UI model picker. Antigravity groups them under the base model name
  with an interactive effort flyout, mapping the selection to Anthropic token
  budgets or OpenAI reasoning effort.
- **Transparent Reverse Proxy**: Standard Gemini models pass directly through
  to Google CloudCode with zero translation overhead or latency penalty.
- **Instant Fallback**: If an external provider key expires or rate limits,
  switch to any standard Gemini model in the dropdown for immediate,
  zero-downtime execution.
- **Encrypted Local Persistence**: External endpoints and credentials are
  persisted in `~/.gemini/config/custom_models.json` on the mounted volume.
  API keys are securely masked in the web UI.

---

## 🤖 Sidecar Manager

The built-in **Sidecar Manager** allows you to schedule recurring agent prompts
(e.g., hourly PR triage, daily summaries) and run background workers directly
alongside your Antigravity container.

Access it by clicking **Sidecar Manager** in the floating tools dock of the
Antigravity UI or navigating directly to `/sidecars`.

### Features:
- **Scheduled Agent Prompts**: Define prompts that run automatically on a
  standard 5-field cron schedule (e.g. `0 * * * *`, `0 9 * * 1-5`) using
  `agentapi new-conversation` targeted to specific projects.
- **Continuous Workers**: Run long-running daemons or background scripts with
  automatic process supervision and configurable restart policies (`always`,
  `on-failure`, `never`).
- **Interactive Management**: Toggle sidecars on or off in real-time, trigger
  manual runs immediately with one click, view live stdout/stderr logs, and edit
  configurations.
- **Plugin Sidecars & Binaries**: Automatically discovers sidecars packaged
  within plugins (`<plugin folder>/sidecars/<sidecar name>/sidecar.json`),
  namespacing them as `<plugin-name>/<sidecar-name>`. Adjacent executable
  binaries and companion scripts residing beside `sidecar.json` can be executed
  directly via relative paths or command name (automatically prepended to
  `PATH`).
- **Spec-Compliant Persistence**: Sidecar configurations are saved to
  `~/.gemini/config/sidecars/<id>/sidecar.json` and enabled states are stored in
  `~/.gemini/config/config.json`.
- **Comprehensive Logging**: Sidecar output is written to
  `~/.gemini/antigravity/sidecar_data/<id>/logs/` and runtime events appear
  directly in `docker compose logs` for debugging.

---

## ▲ Built-in Vercel Tools, Skills & MCP Integration

The container comes with native, out-of-the-box support for the complete **Vercel Ecosystem** based on official [Vercel LLM Documentation](https://vercel.com/docs/llms-full.txt), empowering the AI agent to understand, deploy, debug, and optimize applications seamlessly on Vercel.

### What is Included:
1. **Developer Tools**:
   - `vercel`: Official Vercel CLI for deployments, project linking, domain inspection, and secrets management.
   - `skills`: The open agent skills ecosystem CLI from Vercel Labs (`skills.sh`).
   - `add-mcp`: Tool for discovering and configuring Model Context Protocol servers.
   - `mcp-remote`: Transport bridge for connecting to remote MCP endpoints over stdio.

2. **Pre-configured Vercel MCP Server**:
   - The official Vercel Model Context Protocol server (`https://mcp.vercel.com`) is pre-configured in `~/.gemini/config/mcp_config.json`.
   - Gives the AI agent direct access to:
     - `search_vercel_documentation`: Official docs search.
     - `list_projects`, `get_project`: Inspect projects and settings.
     - `list_deployments`, `get_deployment`, `get_deployment_events`: Diagnostic logs for builds and runtime errors.
     - `query_web_analytics`: Web Analytics queries.
     - `check_domain_status`, `check_domain_availability`: Custom domain management.

3. **Packaged Antigravity Skills**:
   The agent automatically discovers and leverages modular skills located in `~/.gemini/config/skills/`:
   - `vercel-deploy`: Automated preview and production deployments with non-interactive flags (`vercel --prod --yes`).
   - `vercel-cli`: Comprehensive CLI management guide for linking, environment variables (`vercel env pull/add`), and domains.
   - `vercel-react-best-practices`: Performance optimization guidelines (RSC boundaries, dynamic imports, bundle size, Core Web Vitals).
   - `next-best-practices`: Next.js App Router conventions, Cache Components (`use cache`, `cacheLife`, `cacheTag`), and Partial Prerendering (PPR).
   - `vercel-ai-sdk`: Production AI development using Vercel AI SDK v6 (streaming, tool calling, multi-agent loops).
   - `vercel-troubleshooting`: Step-by-step diagnostic runbook for 500 runtime errors, function timeouts, build failures, and rollbacks.
   - `vercel-storage`: Integration recipes for Vercel Blob, Neon Postgres, and Upstash Redis.

4. **Global Agent Guidelines (`AGENTS.md`)**:
   - Global rules enforce non-interactive automation, prevent accidental `.vercel` directory commits, guide proper environment variable synchronization, and ensure safe secret management.

5. **Instant CLI Authentication**:
   - Set `VERCEL_TOKEN` in your container environment or `docker-compose.yml`. The container automatically provisions `~/.vercel/auth.json` on startup so all `vercel` CLI commands are pre-authenticated without interactive login prompts.

---

## 📱 Built-in Expo & EAS Mobile Development Integration

The container provides full-stack mobile development support for **React Native, Expo, and EAS (Expo Application Services)**, turning your headless agent into a complete mobile development workstation without requiring local macOS, Xcode, or Android SDK installations.

### Why EAS in Docker?
- **Cloud Builds**: Heavy native compilation for iOS (`.ipa`) and Android (`.aab` / `.apk`) is offloaded to Expo Cloud via `eas build --platform all`. Docker remains lightweight while building real native apps.
- **Remote Testing via Tunneling**: Run `npx expo start --tunnel` to generate a secure QR code in the Web Terminal that can be scanned by physical iOS/Android devices anywhere in the world.
- **EAS Updates (OTA)**: Push instant bug fixes directly to user devices via `eas update` without waiting for App Store or Google Play review cycles.

### What is Included:
1. **Developer Tools**:
   - `eas-cli`: Official CLI for EAS cloud builds, submissions, and credentials management.
   - `npx expo`: Bundler, dev client, config plugin generator, and dependency alignment (`npx expo install --fix`).

2. **Pre-configured Expo MCP Server**:
   - Pre-configured in `~/.gemini/config/mcp_config.json`.
   - Allows the AI agent to search official Expo documentation, monitor EAS cloud build progress, inspect build logs, and debug native configurations.

3. **Packaged Mobile Skills**:
   Discovered automatically under `~/.gemini/config/skills/`:
   - `eas-build-and-deploy`: Setting up `eas.json`, non-interactive cloud builds (`eas build --platform all --non-interactive`), and store submission (`eas submit`).
   - `expo-router-best-practices`: Universal file-based routing for mobile apps (Stack, Tabs, Modals, Drawer).
   - `eas-update`: Over-the-air updates, branch/channel management, and instant rollbacks.
   - `expo-troubleshooting`: Diagnosing EAS build failures, native config plugins in `app.json`, and credentials signing.

4. **Authentication**:
   - Provide `EXPO_TOKEN` in `docker-compose.yml` to enable non-interactive cloud builds and submissions.

---

## 🐳 Built-in Dokploy CLI, Skills & MCP Remote Management

The container integrates native support for **[Dokploy](https://github.com/Dokploy/dokploy)** (and the official **[Dokploy CLI](https://github.com/Dokploy/cli)**), allowing both the user and the AI agent to manage self-hosted PaaS infrastructure, applications, compose stacks, and databases remotely.

### What is Included:
1. **Developer Tools**:
   - `@dokploy/cli`: Official Dokploy CLI (`dokploy`) providing 400+ commands auto-generated from Dokploy OpenAPI specs for complete server management.
   - `@dokploy/mcp`: Official Dokploy Model Context Protocol server exposing 500+ tools across 49 categories directly to AI agents.

2. **Pre-configured Dokploy MCP Server**:
   - Pre-configured in `~/.gemini/config/mcp_config.json`.
   - Enables the AI agent to autonomously:
     - Deploy, restart, and inspect web applications and compose stacks.
     - Provision and manage databases (PostgreSQL, MySQL, MariaDB, MongoDB, Redis).
     - Query deployment history, logs, domain status, and server health.

3. **Packaged Antigravity Skill**:
   - `dokploy`: Located in `~/.gemini/config/skills/dokploy/SKILL.md`. Automatically guides the AI agent with command syntax, `--json` formatting, environment configuration, and diagnostic workflows.

4. **Global Agent Guidelines (`AGENTS.md`)**:
   - Enforces structured JSON output (`dokploy <group> <action> --json`), non-interactive authentication, pre-flight verification (`dokploy verify`), and secret safety (`.dokploy` gitignore).

5. **Instant CLI Authentication**:
   - Provide `DOKPLOY_URL` and `DOKPLOY_API_KEY` in `docker-compose.yml` or container environment.
   - The container automatically authenticates the CLI on startup and persists configuration in the volume, enabling immediate command execution without manual login.

---

## 🌐 Browserless MCP Integration

The container provides built-in integration with the official hosted **Browserless Model Context Protocol (MCP) server** ([documentation](https://docs.browserless.io/mcp/browserless-mcp-server/setup)) for cloud browser automation, scraping, and web auditing:

1. **Pre-configured Hosted MCP Server**:
   - Pre-configured in `~/.gemini/config/mcp_config.json` pointing to `https://mcp.browserless.io/mcp`.
   - Bridges communication over stdio using `browserless-mcp` (powered by `mcp-remote`).
   - Exposes 14 tools to the AI agent across three categories:
     - **Browser Agent**: Stateful browser agent (`browserless_agent`) driving multi-turn sessions (clicks, typing, navigation, DOM snapshots).
     - **REST API Tools**: Fast single-turn execution for `browserless_smartscraper` (cascading scraping with CAPTCHA solving), `browserless_function` (custom Puppeteer JS execution), `browserless_export` (PDFs, screenshots, offline HTML/ZIP), `browserless_search`, `browserless_map` (sitemaps/links), and `browserless_performance` (Lighthouse audits).
     - **Account Tools**: Read-only observability for `browserless_account`, `browserless_usage`, `browserless_logs`, and `browserless_sessions`.

2. **Authentication Options**:
   - **API Token**: Set `BROWSERLESS_TOKEN` (or `BROWSERLESS_API_KEY`) in your environment. The bridge automatically sends `Authorization: Bearer <token>` without requiring OAuth prompts.
   - **OAuth Sign-in**: If no token is provided, the hosted server initiates standard Browserless account OAuth.
   - **Regional Routing**: Configure `BROWSERLESS_API_URL` to route requests to European endpoints (`https://production-lon.browserless.io` or `https://production-ams.browserless.io`).

3. **Packaged Antigravity Skill**:
   - `browserless`: Located in `~/.gemini/config/skills/browserless/SKILL.md`. Automatically guides the AI agent on tool selection, stateful session handling (`keepSessionAlive: true`), unit conservation, and scraping strategies.

4. **Global Agent Guidelines (`AGENTS.md`)**:
   - Enforces best practices for tool selection hierarchy, session lifecycle closure, and credential protection.

---

## 🔍 Built-in REA (Reverse Engineer Anything) Tools, Skills & MCP Integration

The container provides native out-of-the-box support for **[REA](https://rea.tools)** ([`morluto/rea`](https://github.com/morluto/rea)), enabling the AI agent to deconstruct, trace, and recreate functionality from compiled software, JavaScript/Electron bundles, and binary artifacts without source code.

### What is Included:
1. **Developer Tools**:
   - `rea-agents`: Official REA CLI suite for direct static inspection, unpacking, and reverse engineering analysis.
   - Pre-installed globally in the container for immediate access from the Web Terminal and automated scripts.

2. **Pre-configured REA MCP Server**:
   - Pre-configured in `~/.gemini/config/mcp_config.json` via `rea-agents`.
   - Empowers the AI agent to:
     - Analyze unpacked JavaScript and Electron applications (`.asar`, preload scripts, IPC channels, sourcemaps).
     - Inspect package container structures (ZIP, ASAR, APK, IPA).
     - Query symbol references, strings, and structures in native binary artifacts.

3. **Packaged Antigravity Skill**:
   - `rea`: Located in `~/.gemini/config/skills/rea/SKILL.md`. Automatically guides the AI agent with extraction recipes, command syntax (`npx -y rea-agents@latest analyze-javascript-application ... --json`), and the three-stage *Decompile $\rightarrow$ Understand $\rightarrow$ Recreate* workflow.

4. **Global Agent Guidelines (`AGENTS.md`)**:
   - Enforces structured JSON output (`--json`), Evidence v2 standards (explicit confidence ratings and verified facts), clean-room reimplementation, and safe workspace practices.

---

## 🤖 Anthropic Claude Code CLI Integration

The container includes Anthropic's **[Claude Code CLI](https://github.com/anthropics/claude-code)** (`@anthropic-ai/claude-code`), an agentic coding assistant that lives in your terminal, understands your codebase, and helps you code faster through natural language.

### What is Included:
1. **Pre-installed CLI (`claude`)**:
   - Built into the container image and available system-wide in `PATH`.
   - Access it interactively via the **Host Web Terminal** (`/terminal/`) or **VS Code Web IDE Terminal** (`/ide/`).
   - Supports background agent management (`claude agents`, `claude attach <id>`) and MCP tool integration (`claude mcp`).

2. **Automated & Non-Interactive Commands**:
   - Run scripted queries or subagent coding tasks headlessly with `-p` / `--print`:
     ```bash
     claude -p "Explain how authentication works in this repository"
     ```
   - Pipe diffs and command outputs directly into Claude:
     ```bash
     git diff | claude -p "Review this diff for security or logic issues"
     ```

3. **Persistent Authentication & State**:
   - Configured to persist auth tokens, sessions, and history in `~/.gemini/claude` and `~/.gemini/claude.json` across container restarts.
   - Automatically authenticates headless runs when `ANTHROPIC_API_KEY` is provided in `.env` or Compose environment variables.

4. **Packaged Antigravity Skill & Agent Guidelines**:
   - `claude-code`: Located in `~/.gemini/config/skills/claude-code/SKILL.md` for guided multi-agent pairing and CLI execution.
   - Updated `AGENTS.md` rules with non-interactive CLI patterns and workspace safety.

---

## ☁️ Antigravity Remote Cloud Setup (`scripts/cloud-setup.sh`)

When running inside **Google Antigravity Remote Cloud** (without root/sudo privileges), use [scripts/cloud-setup.sh](scripts/cloud-setup.sh) to provision user-space tooling (`~/.local/bin`), MCP wrappers, skills, and rules in seconds.

### Usage

```bash
# Run with default profiles (web, expo, python)
bash scripts/cloud-setup.sh

# Install specific project profiles
bash scripts/cloud-setup.sh --profiles web,flutter
bash scripts/cloud-setup.sh --profiles unity,rust

# Auto-detect profiles from files in the current workspace
bash scripts/cloud-setup.sh --auto

# Install all available profiles
bash scripts/cloud-setup.sh --all

# List available profiles
bash scripts/cloud-setup.sh --list

# Or run directly via curl
curl -fsSL https://raw.githubusercontent.com/tamdinh/antigravity-docker/main/scripts/cloud-setup.sh | bash -s -- --profiles web,unity
```

### Auto-Loaded `cloud.env`, GCP Secret Manager & Profile Resolution
- Automatically loads `/home/antigravity/upload/cloud.env`, `/home/antigravity/upload/.env`, `./cloud.env`, or `./.env` and persists sourcing in `~/.bashrc` and `~/.profile`.
- **Google Cloud Secret Manager (`GCP_SA_KEY`)**: When `GCP_SA_KEY` is set (file path, raw JSON, or base64 Service Account JSON with `roles/secretmanager.secretAccessor`), `scripts/cloud-setup.sh` installs `~/.local/bin/load-gcp-secrets` and automatically pulls all secrets from Secret Manager into the environment (supports single-value secrets, multi-line `.env` secrets, flat JSON, and nested service JSON) without writing plaintext secrets to disk.
- Profile priority: CLI flags (`--profiles`, `--auto`, `--all`) $\rightarrow$ `CLOUD_PROFILES` env var $\rightarrow$ default (`web,expo,python`).

#### Recommended Secret Manager JSON + `cloud.env` Split
Keep sensitive tokens in a single **Google Cloud Secret Manager** secret using structured JSON (automatically mapped to environment variables by `load-gcp-secrets`):

```json
{
  "github": { "token": "ghp_xxxx" },
  "vercel": { "token": "vercel_xxxx" },
  "cloudflare": { "token": "cf_xxxx" },
  "expo": { "token": "expo_xxxx" },
  "unity": {
    "id": "xxxx",
    "secret": "xxxx",
    "email": "you@example.com",
    "password": "xxxx",
    "license": "<base64-of-Unity_lic.ulf>"
  },
  "admob": {
    "client_id": "xxxx.apps.googleusercontent.com",
    "client_secret": "GOCSPX-xxxx",
    "refresh_token": "1//0xxxx",
    "publisher_id": "pub-xxxx"
  },
  "anthropic_api_key": "sk-ant-xxxx",
  "dokploy_api_key": "dokploy_xxxx",
  "browserless_token": "xxxx"
}
```

> [!NOTE]
> - **Unused or missing keys**: You can either **delete** unused keys (recommended to keep the JSON clean) or leave them as `""` / `null` (`load-gcp-secrets` automatically skips empty and `null` values). Do **not** leave placeholder strings like `"xxxx"` in place, as they will be exported as literal values.
> - **Unity `.ulf` license**: Because Unity license files are multi-line XML, encode them as single-line base64 before pasting into JSON (`base64 -w 0 Unity_lic.ulf` on Linux or `base64 -i Unity_lic.ulf` on macOS). `load-gcp-secrets` automatically detects and decodes base64 XML back to `UNITY_LICENSE`.

Keep non-sensitive project configuration in `cloud.env` / `.env` so it is easy to edit without updating Secret Manager:

```dotenv
GCP_SA_KEY=/home/antigravity/upload/gcp-sa.json
CLOUD_PROFILES=web,expo,python
GIT_USER_NAME=Tam Dinh
GIT_USER_EMAIL=tamdinh@gmail.com
VERCEL_ORG_ID=team_xxxx
VERCEL_PROJECT_ID=prj_xxxx
CLOUDFLARE_ACCOUNT_ID=xxxx
ADMOB_PUBLISHER_ID=pub-xxxx
DOKPLOY_URL=https://panel.yourdomain.com
```

### Available Profiles (`scripts/profiles/*.sh`)

| Profile | Auto-Detect Trigger | Tools Installed |
| :--- | :--- | :--- |
| `web` | `package.json` | `bun`, `pnpm`, `yarn`, `vercel`, `wrangler`, `@dokploy/cli`, `@dokploy/mcp` |
| `expo` | `app.json` or `"expo"` in `package.json` | `eas-cli` |
| `python` | `pyproject.toml`, `requirements.txt`, `setup.py` | `uv`, `poetry`, `pipenv`, `virtualenv` |
| `flutter` | `pubspec.yaml` | Flutter SDK (`stable`) & Dart (rootless; `flutter`/`dart` symlinked into `~/.local/bin`) |
| `java` | `pom.xml`, `build.gradle`, `build.gradle.kts` | SDKMAN + Temurin JDK 21, Maven, Gradle |
| `rust` | `Cargo.toml` | `rustup`, `cargo`, `clippy`, `rustfmt` |
| `unity` | `ProjectSettings/ProjectVersion.txt` | Unity CLI standalone binary (`~/.local/bin/unity`) |
| `admob` | *(manual / `CLOUD_PROFILES`)* | `admob-mcp` (`jerry2247/admob-mcp`, Full Read/Write AdMob API MCP server) |

**Dart on PATH for plugins/MCP servers:** the Flutter profile links `flutter` and `dart` into `~/.local/bin`, which is on PATH for the Antigravity CLI and IDE extension hosts even when they do not source `~/.bashrc`. After running the profile, restart the CLI/IDE (or reload the window) so MCP servers pick up the updated PATH. The Flutter SDK bundles Dart, so no separate Dart installation is required. If `dart` is still missing, run `command -v dart` and check that `~/.local/share/flutter/bin/dart` exists.

---

## ⚡ Built-in Cloudflare Pages & Wrangler Integration

The `web` profile and core MCP setup enable the AI agent to build and deploy static sites, SPAs, and web applications directly to **Cloudflare Pages**:

1. **Developer Tools**:
   - `wrangler`: Official Cloudflare Workers & Pages CLI installed globally via the `web` profile.
   - `cloudflare-mcp`: Wrapper script in `~/.local/bin/cloudflare-mcp` connecting to Cloudflare's unified MCP server (`https://mcp.cloudflare.com/mcp`) via `mcp-remote`, automatically attaching `Authorization: Bearer $CLOUDFLARE_API_TOKEN` when set.
2. **Packaged Antigravity Skill & Guidelines**:
   - `cloudflare-pages-deploy`: Located in `~/.gemini/config/skills/cloudflare-pages-deploy/SKILL.md`. Covers building, creating projects (`wrangler pages project create`), production/preview deployments (`wrangler pages deploy`), and verification.
   - `AGENTS.md`: Enforces non-interactive `wrangler` flags, `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` usage, and ignoring `.wrangler` / `.dev.vars`.

---

## 🎮 Unity CLI Integration (`unity` profile)

The `unity` profile installs the standalone **[Unity CLI](https://docs.unity.com/en-us/unity-cli/use-unity-cli)** (`unity`) for managing Unity Editors, platform modules, and projects in terminal and CI/agent workflows:

1. **Rootless Installation**:
   - Installs `~/.local/bin/unity` via `curl -fsSL https://unity.com/install.sh | bash` (and updates via `unity self-update`).
2. **Headless Authentication**:
   - Set `UNITY_SERVICE_ACCOUNT_ID` and `UNITY_SERVICE_ACCOUNT_SECRET` in `cloud.env` or `.env` for unattended service account authentication.
   - Pass `--no-cloud` (or `UNITY_NO_CLOUD=1`) when creating local-only projects.
3. **Packaged Antigravity Skill & Guidelines**:
   - `unity-cli`: Located in `~/.gemini/config/skills/unity-cli/SKILL.md`. Guides the agent on `--format json --no-pager`, `--accept-eula --yes`, `unity doctor`, and service account auth.

---

## 💰 Google AdMob MCP Integration (`admob` profile)

The `admob` profile installs **[`jerry2247/admob-mcp`](https://github.com/jerry2247/admob-mcp)** into `~/.local/share/admob-mcp`, creates the `~/.local/bin/admob-mcp` wrapper, and registers `admob` in `~/.gemini/config/mcp_config.json` for full AdMob API management:

1. **Capabilities (Full Read & Write)**:
   - **Read & Reporting**: List accounts, apps, ad units, ad sources, adapters, ad unit mappings, mediation groups; generate Network, Mediation, and Campaign reports.
   - **Write (`v1beta`, with `dryRun` + confirmation)**: Create apps, ad units, ad unit mappings, mediation groups (and updates), and A/B experiments. *(Note: Google gates some `v1beta` mediation write endpoints behind account allowlisting.)*
2. **One-Time OAuth Setup for Headless Cloud**:
   - In Google Cloud Console, enable **AdMob API** (`admob.googleapis.com`) and create a **Desktop app** OAuth 2.0 Client ID.
   - Run `node ~/.local/share/admob-mcp/dist/index.js auth` once locally (with `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET` exported) to obtain your refresh token from `~/.config/admob-mcp/credentials.json`.
   - Add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ADMOB_REFRESH_TOKEN`, and optionally `ADMOB_PUBLISHER_ID` to `cloud.env` / `.env`.
   - To lock down to read-only at any time, set `ADMOB_READONLY=1`.
3. **Packaged Antigravity Skill & Guidelines**:
   - `admob`: Located in `~/.gemini/config/skills/admob/SKILL.md`.
   - `AGENTS.md`: Enforces `dryRun: true` and explicit user confirmation before any write operation.

---

## 🧬 Zword Static Analysis & Decompilation (`zword` & `zword-mcp`)

The root `Dockerfile` and `scripts/cloud-setup.sh` pre-install **[`sai2fast/zword`](https://github.com/sai2fast/zword)** (`zword` CLI and `zword-mcp` server) from official SHA-256-verified GitHub releases:

1. **Pre-installed Binaries**:
   - `zword`: Command-line static analysis tool emitting structured JSON on stdout.
   - `zword-mcp`: Pre-configured in `~/.gemini/config/mcp_config.json` with `--tools compact` for token-efficient decompilation, cross-references (`xrefs`, `callers`, `callees`), emulation, and dynamic tool discovery (`discover_tools` / `invoke_tool`).
2. **Antigravity Remote Cloud Fallback**:
   - Because Antigravity Remote Agents only mount Marketplace MCP plugins (ignoring local stdio `mcp_config.json`), the `zword` skill and `AGENTS.md` rules automatically instruct the agent to invoke the `zword` CLI directly via terminal (using `--store /tmp/zword-store` to keep Git workspaces clean).
3. **Claude Code CLI MCP & Docker**:
   - **Claude Code CLI**: `scripts/cloud-setup.sh` registers `zword` in Claude Code user scope (`~/zword/store` and `~/zword/samples`) when `claude` is installed.
   - **Docker**: `scripts/fork/init.sh` merges `zword` (along with all other servers from `customizations/mcp_config.json`) into existing Docker volumes automatically.
4. **Packaged Antigravity Skill & Guidelines**:
   - `zword`: Located in `~/.gemini/config/skills/zword/SKILL.md` and `AGENTS.md`.

---

## 🛡️ Privacy & Telemetry Management

By default, `BLOCK_TELEMETRY=true` is enabled to prevent usage telemetry,
analytics, and diagnostic tracking from being sent back to Google while
keeping core agent capabilities, Gemini model APIs, and authentication fully
operational.

### How it Works:
- **In-Container DNS Sinkholing**: Telemetry hostnames are sinkholed to
  `0.0.0.0` directly inside the container (`/etc/hosts`), resulting in
  immediate socket rejection (`ECONNREFUSED`) with zero DNS lookup or request
  timeout latency.
- **Environment Opt-Outs**: Automatically exports `DO_NOT_TRACK=1`,
  `OTEL_SDK_DISABLED=true`, `OTEL_TRACES_EXPORTER=none`,
  `OTEL_METRICS_EXPORTER=none`, and `OTEL_LOGS_EXPORTER=none`.
- **Allowed Traffic**: Essential authentication endpoints
  (`accounts.google.com`, `oauth2.googleapis.com`) and Gemini AI inference APIs
  (`cloudaicompanion.googleapis.com`, `cloudcode-pa.googleapis.com`,
  `generativelanguage.googleapis.com`) continue to pass through unobstructed.
- **Blocked Endpoints**: Sinkholes `firebaselogging-pa.googleapis.com`,
  `feedback-pa.googleapis.com`, `cloudtrace.googleapis.com`,
  `clouderrorreporting.googleapis.com`, `logging.googleapis.com`,
  `monitoring.googleapis.com`, `telemetry.google.com`,
  `client-telemetry.google.com`, `google-analytics.com`, and
  `v1.telemetry.coder.com`.

To disable blocking and allow all telemetry, set `BLOCK_TELEMETRY=false` in your
`docker-compose.yml` or container environment.

---

## 🛠️ Building & Pushing the Container

The container image is automatically built and published to GitHub Container Registry on pushes to `main`:
```bash
docker pull ghcr.io/tamdinh/antigravity-docker:latest
```

If you want to build the Docker image locally from source:

```bash
docker build -t ghcr.io/tamdinh/antigravity-docker:latest .
```

> [!TIP]
> **Multi-Platform Build**: To build and push for multiple architectures (such
> as `linux/amd64` and `linux/arm64` for Apple Silicon or ARM servers) using
> Docker Buildx:
> ```bash
> docker buildx build --platform linux/amd64,linux/arm64 -t ghcr.io/tamdinh/antigravity-docker:latest --push .
> ```
