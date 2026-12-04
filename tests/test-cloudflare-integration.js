const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

test('Cloudflare Pages & Wrangler Integration', async (t) => {
    const rootDir = path.resolve(__dirname, '..');
    const cloudSetupPath = path.join(rootDir, 'scripts', 'cloud-setup.sh');
    const customizationsDir = path.join(rootDir, 'customizations');

    await t.test('scripts/cloud-setup.sh & web profile install wrangler and cloudflare-mcp wrapper', () => {
        const scriptContent = fs.readFileSync(cloudSetupPath, 'utf8');
        const webProfilePath = path.join(rootDir, 'scripts', 'profiles', 'web.sh');
        assert.ok(fs.existsSync(webProfilePath), 'scripts/profiles/web.sh must exist');
        const webProfileContent = fs.readFileSync(webProfilePath, 'utf8');
        assert.ok(webProfileContent.includes('wrangler'), 'web profile must install wrangler CLI');
        assert.ok(scriptContent.includes('cloudflare-mcp'), 'cloud-setup.sh must install cloudflare-mcp wrapper');
        assert.ok(scriptContent.includes('https://mcp.cloudflare.com/mcp'), 'cloud-setup.sh must point cloudflare-mcp to official Cloudflare MCP URL');
        assert.ok(scriptContent.includes('CLOUDFLARE_API_TOKEN'), 'cloud-setup.sh must reference CLOUDFLARE_API_TOKEN');
    });

    await t.test('customizations/mcp_config.json configures cloudflare MCP server', () => {
        const mcpConfigPath = path.join(customizationsDir, 'mcp_config.json');
        const mcpData = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8'));
        assert.ok(mcpData.mcpServers.cloudflare, 'cloudflare MCP server must be configured');
        assert.equal(mcpData.mcpServers.cloudflare.command, 'cloudflare-mcp');
        assert.deepEqual(mcpData.mcpServers.cloudflare.args, ['https://mcp.cloudflare.com/mcp']);
    });

    await t.test('customizations/skills/cloudflare-pages-deploy/SKILL.md has valid frontmatter and deploy instructions', () => {
        const skillFile = path.join(customizationsDir, 'skills', 'cloudflare-pages-deploy', 'SKILL.md');
        assert.ok(fs.existsSync(skillFile), 'cloudflare-pages-deploy/SKILL.md must exist');
        const content = fs.readFileSync(skillFile, 'utf8');
        assert.ok(content.startsWith('---'), 'SKILL.md must start with YAML frontmatter ---');
        const endFrontmatter = content.indexOf('---', 3);
        assert.ok(endFrontmatter > 0, 'SKILL.md must have closing frontmatter ---');
        const frontmatter = content.substring(3, endFrontmatter);
        assert.ok(frontmatter.includes('name: cloudflare-pages-deploy'));
        assert.ok(frontmatter.includes('description:'));
        assert.ok(content.includes('wrangler pages deploy'), 'SKILL.md must document wrangler pages deploy');
        assert.ok(content.includes('CLOUDFLARE_API_TOKEN'), 'SKILL.md must document CLOUDFLARE_API_TOKEN');
        assert.ok(content.includes('CLOUDFLARE_ACCOUNT_ID'), 'SKILL.md must document CLOUDFLARE_ACCOUNT_ID');
    });

    await t.test('customizations/rules/AGENTS.md contains Cloudflare Pages & Wrangler guidelines', () => {
        const rulePath = path.join(customizationsDir, 'rules', 'AGENTS.md');
        const ruleContent = fs.readFileSync(rulePath, 'utf8');
        assert.ok(ruleContent.includes('Cloudflare Pages'), 'AGENTS.md must mention Cloudflare Pages');
        assert.ok(ruleContent.includes('wrangler pages deploy'), 'AGENTS.md must document wrangler pages deploy');
        assert.ok(ruleContent.includes('CLOUDFLARE_API_TOKEN'), 'AGENTS.md must reference CLOUDFLARE_API_TOKEN');
        assert.ok(ruleContent.includes('CLOUDFLARE_ACCOUNT_ID'), 'AGENTS.md must reference CLOUDFLARE_ACCOUNT_ID');
        assert.ok(ruleContent.includes('.wrangler'), 'AGENTS.md must mention ignoring .wrangler directory');
    });
});
