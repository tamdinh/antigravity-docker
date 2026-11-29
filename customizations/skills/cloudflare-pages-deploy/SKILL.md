---
name: cloudflare-pages-deploy
description: >-
  Deploy static websites, SPAs, and full-stack web applications to Cloudflare Pages using Wrangler CLI. Use when the user requests deploying to Cloudflare Pages, creating a Cloudflare Pages project, or pushing a web build live to *.pages.dev.
---

# Deploy to Cloudflare Pages

Deploy static sites, SPAs (Vite, React, Vue, Astro), and web applications directly to Cloudflare Pages from the container using the `wrangler` CLI.

## Prerequisites
- `wrangler` CLI installed (`which wrangler`).
- Authentication via environment variables (automatically loaded from `cloud.env` / `.env` when configured):
  - `CLOUDFLARE_API_TOKEN` (API Token with **Cloudflare Pages: Edit** permission).
  - `CLOUDFLARE_ACCOUNT_ID` (required if the token has access to multiple accounts or in non-interactive CI/container environments).
- Verify authentication before deploying:
  ```bash
  wrangler whoami
  ```

---

## Deployment Workflows

### 1. Build the Web Project
Run the project's build command first so the static/output directory exists:
```bash
npm run build
```
Common output directories by framework:
- Vite / React / Vue / Astro: `dist`
- Create React App: `build`
- Next.js static export (`output: 'export'`): `out`
- Hugo / Zine / Eleventy: `public` or `_site`

### 2. Create the Pages Project (First-Time Only)
If the Cloudflare Pages project does not exist yet, create it non-interactively:
```bash
wrangler pages project create <project-name> --production-branch=main
```
To list existing Pages projects:
```bash
wrangler pages project list
```

### 3. Deploy to Cloudflare Pages
**Production deployment** (deploys to `https://<project-name>.pages.dev` and any custom domains):
```bash
wrangler pages deploy <output-dir> --project-name=<project-name> --branch=main
```

**Preview deployment** (deploys to `https://<branch-or-hash>.<project-name>.pages.dev`):
```bash
wrangler pages deploy <output-dir> --project-name=<project-name> --branch=<branch-name>
```

**Tip for uncommitted local changes**:
If the workspace has uncommitted edits and `wrangler` warns or prompts, pass `--commit-dirty=true`:
```bash
wrangler pages deploy <output-dir> --project-name=<project-name> --branch=main --commit-dirty=true
```

---

## Verification & Management
1. **List recent deployments**:
   ```bash
   wrangler pages deployment list --project-name=<project-name>
   ```
2. **Tail live logs** (for Pages Functions):
   ```bash
   wrangler pages deployment tail --project-name=<project-name>
   ```
3. **Cloudflare MCP**:
   When the `cloudflare` MCP server (`https://mcp.cloudflare.com/mcp`) is available, you can also inspect Cloudflare Pages projects, DNS records, custom domains, and account resources directly via MCP tools.
