const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

test('GCP Secret Manager (GCP_SA_KEY) Integration in cloud-setup.sh', async (t) => {
    const rootDir = path.resolve(__dirname, '..');
    const cloudSetupPath = path.join(rootDir, 'scripts', 'cloud-setup.sh');
    const content = fs.readFileSync(cloudSetupPath, 'utf8');

    await t.test('cloud-setup.sh installs load-gcp-secrets and detects GCP_SA_KEY', () => {
        assert.ok(content.includes('load-gcp-secrets'), 'cloud-setup.sh must create load-gcp-secrets helper');
        assert.ok(content.includes('GCP_SA_KEY'), 'cloud-setup.sh must check GCP_SA_KEY');
        assert.ok(content.includes('secretmanager.googleapis.com/v1/'), 'load-gcp-secrets must call Secret Manager v1 API');
        assert.ok(content.includes('GCP_SECRET_NAME'), 'load-gcp-secrets must support optional GCP_SECRET_NAME');
        assert.ok(content.includes('GCP_SECRET_PREFIX'), 'load-gcp-secrets must support optional GCP_SECRET_PREFIX');
    });

    await t.test('load-gcp-secrets runs before profile resolution so CLOUD_PROFILES can come from Secret Manager', () => {
        const gcpIdx = content.indexOf('eval "$("$HOME/.local/bin/load-gcp-secrets")"');
        const profileIdx = content.indexOf('TARGET_PROFILES_STR="$CLOUD_PROFILES"');
        assert.ok(gcpIdx > 0, 'eval load-gcp-secrets must exist');
        assert.ok(profileIdx > 0, 'CLOUD_PROFILES resolution must exist');
        assert.ok(gcpIdx < profileIdx, 'load-gcp-secrets must run before CLOUD_PROFILES is resolved');
    });

    await t.test('load-gcp-secrets supports structured nested JSON secret bundles', () => {
        assert.ok(content.includes("github: { token: 'GH_TOKEN' }"), 'must map github.token to GH_TOKEN');
        assert.ok(content.includes("cloudflare: { token: 'CLOUDFLARE_API_TOKEN'"), 'must map cloudflare.token to CLOUDFLARE_API_TOKEN');
        assert.ok(content.includes("id: 'UNITY_SERVICE_ACCOUNT_ID'"), 'must map unity.id to UNITY_SERVICE_ACCOUNT_ID');
        assert.ok(content.includes("license: 'UNITY_LICENSE'"), 'must map unity.license to UNITY_LICENSE');
        assert.ok(content.includes("license_base64: 'UNITY_LICENSE'"), 'must map unity.license_base64 to UNITY_LICENSE');
        assert.ok(content.includes("envKey === 'UNITY_LICENSE'"), 'must auto-decode base64 XML for UNITY_LICENSE');
        assert.ok(content.includes("email: 'UNITY_EMAIL'"), 'must map unity.email to UNITY_EMAIL');
        assert.ok(content.includes("password: 'UNITY_PASSWORD'"), 'must map unity.password to UNITY_PASSWORD');
        assert.ok(content.includes("admob: { client_id: 'GOOGLE_CLIENT_ID'"), 'must map admob.client_id to GOOGLE_CLIENT_ID');
    });
});
