# Vercel & Next.js Guidelines for AI Agents

When developing, testing, configuring, or deploying projects targeting the Vercel platform:

## 1. Non-Interactive CLI Automation
- Always use non-interactive flags when running `vercel` CLI commands in scripts or automated tasks:
  - `vercel --yes` (or `-y`) to skip confirmation prompts.
  - For production deployments, run `vercel --prod --yes`.
  - For preview deployments, run `vercel --yes`.
- The environment provides `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` if configured. Vercel CLI reads these automatically, but you can also pass `--token "$VERCEL_TOKEN"` explicitly when running in restricted environments.
- To link an existing project without interactive prompts:
  `vercel link --yes --project <project-name>`

## 2. Vercel MCP Tools Integration
- When the Vercel MCP server (`vercel`) is available, prioritize its dedicated tools:
  - `search_vercel_documentation`: Retrieve official documentation, best practices, and API references.
  - `list_projects` / `get_project`: Retrieve project configuration, framework preset, and linked domains.
  - `list_deployments` / `get_deployment`: Inspect deployment status, commit metadata, and target environment.
  - `get_deployment_events`: Fetch build and runtime logs to diagnose errors.
  - `query_web_analytics`: Check visitor metrics, page views, and performance data.

## 3. Environment Variables & Secret Safety
- Use `vercel env` to synchronize environment variables:
  - Pull local dev environment: `vercel env pull .env.local --yes`
  - Add variable: `echo "value" | vercel env add KEY production`
  - List variables: `vercel env ls`
- **Security**: Never commit `.vercel/`, `.env*.local`, or private API tokens to Git. Ensure `.gitignore` includes:
  ```gitignore
  .vercel
  .env*.local
  ```

## 4. Next.js & React Best Practices
- **App Router by default**: Prefer Next.js App Router (`app/` directory) over Pages Router (`pages/`) for all new projects.
- **Server Components first**: Keep components as React Server Components (RSC) by default. Only add `'use client'` when state (`useState`), effects (`useEffect`), or browser APIs are strictly needed.
- **Data Fetching**: Fetch data directly inside Server Components using async/await. Avoid fetching in `useEffect` on the client.
- **Cache Components**: Utilize Next.js 15/16 caching paradigms:
  - Mark cacheable components or functions with `'use cache'`.
  - Use `cacheLife()` and `cacheTag()` for granular cache lifetimes and on-demand revalidation.
- **Server Actions**: Mark mutating server functions with `'use server'`. Validate input parameters using schema libraries (e.g. Zod).

## 5. Deployment Diagnostics & Troubleshooting
- Before modifying code to fix deployment failures, gather diagnostic evidence:
  1. Check deployment status via `vercel inspect <url>` or MCP `get_deployment`.
  2. Inspect build/runtime logs via `vercel logs <url>` or MCP `get_deployment_events`.
  3. Identify if the failure is a build error (e.g., TypeScript error, missing dependency) or a runtime error (e.g., missing environment variable, function timeout).

---

# Expo & EAS Mobile Development Guidelines for AI Agents

When developing, testing, building, or publishing React Native mobile applications targeting Expo and EAS:

## 1. Non-Interactive Cloud Builds
- Always use non-interactive flags for EAS CLI commands in automated agent tasks:
  - `eas build --platform <all|ios|android> --profile <preview|production> --non-interactive`
  - `eas submit --platform <ios|android> --non-interactive`
  - `eas update --branch <branch> --message "<msg>" --non-interactive`
- The environment provides `EXPO_TOKEN` if configured, enabling passwordless authentication with Expo Cloud.

## 2. Remote Development & Tunneling
- When launching the local development server inside the Docker container, always enable tunneling so physical devices can scan the QR code and connect over the internet:
  `npx expo start --tunnel`
- If cache issues occur, append `-c`: `npx expo start --tunnel -c`.

## 3. Expo Router Conventions
- Prefer Expo Router (`app/` directory) for file-based navigation (Stack, Tabs, Modals).
- Use `useRouter()` and `<Link>` primitives.
- Wrap the app with `SafeAreaProvider` from `react-native-safe-area-context` in `app/_layout.tsx`.

## 4. Mobile Security & Credentials
- Never commit signing credentials, `.p8`, `.mobileprovision`, keystores, or `.expo/` directories to version control.
- Ensure `.gitignore` includes:
  ```gitignore
  .expo
  *.jks
  *.p8
  *.p12
  *.mobileprovision
  ```

---

# Dokploy Management Guidelines for AI Agents

When developing, testing, deploying, or managing applications, databases, and infrastructure on Dokploy:

## 1. Non-Interactive CLI Automation & Structured Output
- Always use machine-readable and non-interactive output when executing `dokploy` CLI commands in automated scripts or agent tasks:
  - Add `--json` to retrieve structured JSON for parsing with `jq` or programmatic inspection:
    `dokploy project all --json`
    `dokploy application all --json`
    `dokploy compose all --json`
- The environment provides `DOKPLOY_URL` and `DOKPLOY_API_KEY` (or `DOKPLOY_TOKEN`) if configured. The CLI reads these automatically.
- Alternatively authenticate explicitly:
  `dokploy auth -u "$DOKPLOY_URL" -t "$DOKPLOY_API_KEY"`
- Validate authentication status before performing sensitive operations:
  `dokploy verify`

## 2. Dokploy MCP Tools Integration
- When the Dokploy MCP server (`dokploy`) is available, prioritize its dedicated tools to query and manage infrastructure directly:
  - Application lifecycle: create, deploy, redeploy, start, stop, restart, delete.
  - Project management: create, query, list projects and environments.
  - Database management: create, start, stop, backup PostgreSQL, MySQL, MariaDB, MongoDB, Redis instances.
  - Deployment inspection: fetch deployment queues, status, and application logs.

## 3. Environment Variables & Secret Safety
- Manage application environment variables through Dokploy CLI or isolated `.env` configurations.
- **Security**: Never commit API keys, tokens, or `~/.dokploy/` credentials to Git. Ensure `.gitignore` includes:
  ```gitignore
  .dokploy
  ```

## 4. Deployment Diagnostics & Troubleshooting
- Before modifying code or re-triggering builds to fix deployment failures:
  1. Retrieve application details: `dokploy application one --applicationId <id> --json`
  2. Inspect deployment logs: `dokploy deployment all --applicationId <id> --json`
  3. Inspect runtime container logs: `dokploy application logs --applicationId <id>`
  4. Verify service status and Docker container health via Dokploy API/MCP tools.

---

# Browserless Guidelines for AI Agents

When performing web scraping, browser automation, web page auditing, or headless browser execution:

## 1. Browserless MCP Integration & Hosted Server
- The hosted Browserless MCP server is available at `https://mcp.browserless.io/mcp` via the `browserless` MCP server.
- Tool selection hierarchy:
  - **Fast content extraction**: Use `browserless_smartscraper` for single-turn web scraping (auto-cascading through HTTP, proxies, headless browser, and CAPTCHA solving).
  - **Interactive automation**: Use `browserless_agent` for complex workflows requiring clicks, input typing, navigation, or DOM inspection.
  - **Audits & SEO**: Use `browserless_performance` to run Lighthouse audits.
  - **Site Mapping**: Use `browserless_map` for URL and sitemap discovery.
  - **Document & Visual Exports**: Use `browserless_export` for PDF, PNG/JPEG screenshots, or complete page HTML/ZIP archives.
  - **Custom Scripts**: Use `browserless_function` when arbitrary Puppeteer code execution is needed.

## 2. Session Lifecycle & Unit Efficiency
- When using `browserless_agent`:
  - Set `keepSessionAlive: true` on the first call to maintain browser state across multiple turns.
  - Forward the returned `sessionId` in subsequent calls.
  - Always issue a final call with `action: "close"` once the interaction is complete to prevent unit leaks.

## 3. Environment Variables & Credentials
- Provide credentials via `BROWSERLESS_TOKEN` (or `BROWSERLESS_API_KEY`).
- For European regional endpoints, configure `BROWSERLESS_API_URL` (`https://production-lon.browserless.io` or `https://production-ams.browserless.io`).
- **Security**: Never log or commit Browserless API tokens into Git.

---

# REA (Reverse Engineer Anything) Guidelines for AI Agents

When performing reverse engineering, binary analysis, application extraction, or feature recreation tasks:

## 1. Structured CLI Automation
- Always pass `--json` to `rea-agents` commands to ensure machine-parseable output:
  `npx -y rea-agents@latest analyze-javascript-application <path> --json`
- Perform extraction and static inspection inside `/tmp` or scratch directories to avoid cluttering the user workspace.

## 2. REA MCP Integration
- When the `rea` MCP server is available, leverage its dedicated tools to inspect application bundles, Electron ASAR packages, and native binary artifacts.
- Follow the 3-step loop: **Decompile** (unpack artifacts) $\rightarrow$ **Understand** (trace contracts, IPC, and call flows) $\rightarrow$ **Recreate** (clean-room reimplementation).

## 3. Evidence-First Integrity & Clean Reimplementation
- **Cite Evidence**: Support architectural and algorithmic explanations with concrete artifact references (file paths, IPC channels, symbol names, line numbers).
- **Distinguish Facts from Inferences**: State clearly what is verified from code analysis versus what is inferred or unknown.
- **Clean-Room Code**: Recreate functionality using idiomatic, clean code conforming to the project's tech stack and standards. Do not directly copy disassembled or proprietary strings.

---

# Claude Code CLI Guidelines for AI Agents

When utilizing or automating Anthropic's Claude Code CLI (`claude`):

## 1. Non-Interactive CLI Automation
- For automated, single-prompt or scripted execution, pass the `-p` (or `--print`) flag:
  `claude -p "Explain the project structure"`
- In non-interactive or batch scripts where human confirmation prompts would hang, use `--dangerously-skip-permissions` only in sandboxed/container environments where execution is explicitly safe.
- To resume conversations: `claude --resume [session-id]`
- For piping output or JSON handling: use `claude -p "..." --output json` (or redirect stdout).

## 2. Authentication & Environment Configuration
- Claude Code automatically recognizes `ANTHROPIC_API_KEY`. When this environment variable is provided via Docker Compose or `.env`, headless commands execute without interactive browser login.
- For interactive OAuth login in terminal sessions, run `claude` (or `claude login`) and follow the browser authentication flow.
- Token and session states persist in `~/.claude` and `~/.claude.json`, which are mapped to persistent storage.

## 3. Security & Clean Workspace
- Never commit `~/.claude.json`, `.claude/`, or API keys into version control. Ensure `.gitignore` includes:
  ```gitignore
  .claude
  .claude.json
  ```

---

# Cloudflare Pages & Wrangler Guidelines for AI Agents

When building, configuring, or deploying web applications to Cloudflare Pages:

## 1. Non-Interactive CLI Automation
- Always use non-interactive flags when running `wrangler` commands in automated tasks:
  - Create project: `wrangler pages project create <project-name> --production-branch=main`
  - Production deploy: `wrangler pages deploy <output-dir> --project-name=<project-name> --branch=main`
  - Preview deploy: `wrangler pages deploy <output-dir> --project-name=<project-name> --branch=<branch-name>`
  - Include `--commit-dirty=true` when deploying from a working tree with uncommitted changes.
- Verify authentication with `wrangler whoami` before deploying.

## 2. Cloudflare MCP Integration
- When the `cloudflare` MCP server (`https://mcp.cloudflare.com/mcp` via `cloudflare-mcp`) is available, use it to inspect Cloudflare account resources, Pages projects, DNS records, and developer documentation.

## 3. Environment Variables & Secret Safety
- `wrangler` and `cloudflare-mcp` authenticate automatically using `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` from the environment.
- **Security**: Never commit `.wrangler/`, `.dev.vars`, or Cloudflare API tokens to Git. Ensure `.gitignore` includes:
  ```gitignore
  .wrangler
  .dev.vars
  ```

---

# Unity CLI Guidelines for AI Agents

When managing Unity Editors, modules, or Unity projects via the standalone `unity` CLI:

## 1. Non-Interactive & Structured CLI Automation
- Always use machine-readable and non-interactive flags in automated tasks:
  - `--format json` and `--no-pager` for listing commands (`unity editors -i --format json --no-pager`, `unity releases --format json --no-pager`).
  - `--accept-eula --yes` when installing Editors (`unity install lts --accept-eula --yes`).
  - `--no-cloud` (or `UNITY_NO_CLOUD=1`) when creating local-only projects (`unity projects create MyGame --no-cloud`).
- Use `unity doctor` for environment diagnostics.

## 2. Authentication & Secret Safety
- For headless/CI automation, `unity` authenticates automatically via `UNITY_SERVICE_ACCOUNT_ID` and `UNITY_SERVICE_ACCOUNT_SECRET`.
- **Security**: Never commit Unity service account credentials or license files to Git.

---

# Google AdMob & AdMob MCP Guidelines for AI Agents

When querying reports or managing apps, ad units, and mediation via the `admob` MCP server (`admob-mcp`):

## 1. Safe Write Workflow (`dryRun` + Confirmation)
- Read and reporting tools (`admob_list_*`, `admob_run_*_report`) can run freely.
- Before executing any write tool (`admob_create_*`, `admob_update_*`, `admob_batch_*`, `admob_stop_*`), **always** run with `dryRun: true` first, show the exact planned change to the user, and obtain explicit confirmation before mutating the live AdMob account.
- If a `v1beta` mediation write returns `403`, inform the user that Google requires account allowlisting for that endpoint rather than retrying repeatedly.

## 2. Credentials & Secret Safety
- `admob-mcp` authenticates via `GOOGLE_CLIENT_ID` (or `ADMOB_CLIENT_ID`), `GOOGLE_CLIENT_SECRET` (or `ADMOB_CLIENT_SECRET`), and `ADMOB_REFRESH_TOKEN`.
- **Security**: Never commit `ADMOB_REFRESH_TOKEN`, OAuth client secrets, or `~/.config/admob-mcp/credentials.json` to Git.

---

# Zword Static Analysis & Decompilation Guidelines for AI Agents

When performing static binary analysis, decompilation, or reverse engineering with `zword`:

## 1. CLI-First Fallback on Antigravity Remote Cloud
- Antigravity Remote Agents cloud sessions only mount Marketplace MCP plugins and ignore local `mcp_config.json`.
- If the `zword` MCP server is not connected in the current session, verify `which zword` and use the `zword` CLI directly (`zword inspect`, `zword find-function`, `zword decompile`, `zword callers`, `zword find-string`, etc.)—every CLI command returns structured JSON on `stdout`. Never claim `zword` cannot be used solely because `zword` MCP is absent.

## 2. Workspace Hygiene
- Pass `--store /tmp/zword-store` when analyzing binaries inside a Git repository, or add `.zword/` to `.gitignore`, so analysis cache stores are never committed.

## 3. MCP Mode (Docker / Local / Claude Code)
- When `zword` MCP is connected, use the `compact` catalog (`discover_tools` + `invoke_tool`/`invoke_read_tool` for extended tools, and `compact_evidence: true` on `decompile`).







