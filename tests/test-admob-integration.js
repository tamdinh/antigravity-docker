const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

test('Google AdMob Full MCP Integration', async (t) => {
    const rootDir = path.resolve(__dirname, '..');
    const cloudSetupPath = path.join(rootDir, 'scripts', 'cloud-setup.sh');
    const admobProfilePath = path.join(rootDir, 'scripts', 'profiles', 'admob.sh');
    const customizationsDir = path.join(rootDir, 'customizations');

    await t.test('scripts/cloud-setup.sh registers admob profile and scripts/profiles/admob.sh exists', () => {
        const setupContent = fs.readFileSync(cloudSetupPath, 'utf8');
        assert.ok(setupContent.includes('"admob"'), 'cloud-setup.sh must include admob in AVAILABLE_PROFILES');
        assert.ok(fs.existsSync(admobProfilePath), 'scripts/profiles/admob.sh must exist');

        const profileContent = fs.readFileSync(admobProfilePath, 'utf8');
        assert.ok(profileContent.includes('jerry2247/admob-mcp'), 'admob.sh must install jerry2247/admob-mcp');
        assert.ok(profileContent.includes('admob-mcp'), 'admob.sh must create admob-mcp wrapper and register MCP server');
        assert.ok(profileContent.includes('ADMOB_REFRESH_TOKEN'), 'admob.sh must reference ADMOB_REFRESH_TOKEN');
    });

    await t.test('customizations/skills/admob/SKILL.md has valid frontmatter and full tool documentation', () => {
        const skillFile = path.join(customizationsDir, 'skills', 'admob', 'SKILL.md');
        assert.ok(fs.existsSync(skillFile), 'admob/SKILL.md must exist');
        const content = fs.readFileSync(skillFile, 'utf8');
        assert.ok(content.startsWith('---'), 'SKILL.md must start with YAML frontmatter ---');
        const endFrontmatter = content.indexOf('---', 3);
        assert.ok(endFrontmatter > 0, 'SKILL.md must have closing frontmatter ---');
        const frontmatter = content.substring(3, endFrontmatter);
        assert.ok(frontmatter.includes('name: admob'));
        assert.ok(frontmatter.includes('description:'));
        assert.ok(content.includes('admob_run_network_report'), 'SKILL.md must document read/report tools');
        assert.ok(content.includes('admob_create_ad_unit'), 'SKILL.md must document write tools');
        assert.ok(content.includes('dryRun: true'), 'SKILL.md must enforce dryRun before live writes');
    });

    await t.test('customizations/rules/AGENTS.md contains AdMob safety and credential guidelines', () => {
        const rulePath = path.join(customizationsDir, 'rules', 'AGENTS.md');
        const ruleContent = fs.readFileSync(rulePath, 'utf8');
        assert.ok(ruleContent.includes('Google AdMob'), 'AGENTS.md must mention Google AdMob');
        assert.ok(ruleContent.includes('dryRun: true'), 'AGENTS.md must require dryRun: true before writes');
        assert.ok(ruleContent.includes('ADMOB_REFRESH_TOKEN'), 'AGENTS.md must reference ADMOB_REFRESH_TOKEN');
    });
});
