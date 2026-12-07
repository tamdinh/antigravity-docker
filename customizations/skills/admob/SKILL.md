---
name: admob
description: >-
  Manage Google AdMob accounts, apps, ad units, mediation groups, A/B experiments, and revenue reports via the AdMob MCP server (`admob-mcp`). Use when the user asks about AdMob revenue, eCPM, fill rate, creating apps/ad units, or configuring mediation.
---

# Google AdMob Management (Full Read/Write via `admob-mcp`)

Interact with the Google AdMob API (`admob.googleapis.com`) through the `admob` MCP server (`admob-mcp`).

## Prerequisites & Authentication
- `admob` profile installed (`bash scripts/cloud-setup.sh --profiles admob`).
- Headless OAuth environment variables (configured in `cloud.env` / `.env`):
  - `GOOGLE_CLIENT_ID` (or `ADMOB_CLIENT_ID`)
  - `GOOGLE_CLIENT_SECRET` (or `ADMOB_CLIENT_SECRET`)
  - `ADMOB_REFRESH_TOKEN`
  - `ADMOB_PUBLISHER_ID` (optional default `pub-xxxxxxxxxxxxxxxx`)
  - `ADMOB_READONLY` (optional; set to `1` to disable all write tools)

---

## Read & Reporting Tools (Safe)
- **Accounts & Inventory**:
  - `admob_list_accounts`, `admob_get_account`
  - `admob_list_apps`, `admob_list_ad_units`
  - `admob_list_ad_sources`, `admob_list_adapters`
  - `admob_list_ad_unit_mappings`, `admob_list_mediation_groups`
- **Reports**:
  - `admob_run_network_report`: First-party AdMob Network earnings, impressions, clicks, eCPM, and match rate.
  - `admob_run_mediation_report`: Third-party mediation waterfall and bidding performance.
  - `admob_run_campaign_report`: AdMob App Campaigns report (`v1beta`, max 30-day range).

---

## Write Tools (`v1beta` — Always Dry-Run & Confirm First)
- `admob_create_app`: Create a new app under the AdMob account.
- `admob_create_ad_unit`: Create a new ad unit (Banner, Interstitial, Rewarded, Native, App Open).
- `admob_create_ad_unit_mapping` / `admob_batch_create_ad_unit_mappings`: Map ad units to mediation adapters.
- `admob_create_mediation_group` / `admob_update_mediation_group`: Create or patch mediation groups (geo targeting, waterfall lines, eCPM floors).
- `admob_create_ab_experiment` / `admob_stop_ab_experiment`: Start or stop mediation A/B experiments.

### Safety Rules for Write Operations
1. **Dry-run first**: Pass `dryRun: true` on any write tool to inspect the exact API request payload before executing.
2. **Confirm with user**: Present the planned change (app, ad unit, eCPM, targeting) and wait for explicit user approval before running without `dryRun: true`.
3. **Allowlist note**: Google gates several `v1beta` mediation write endpoints behind account allowlisting; if a write returns `403`, explain that the AdMob account needs `v1beta` mediation API access from a Google Account Manager.
4. **UI-only surfaces**: `app-ads.txt` diagnostics, blocking controls, UMP consent messages, policy center, payments, and test devices have no public AdMob API and must be managed in the AdMob web UI.
