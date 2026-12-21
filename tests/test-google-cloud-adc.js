const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

test('Dokploy Compose passes Google ADC from a required read-only host file', () => {
    const compose = fs.readFileSync(path.join(rootDir, 'docker-compose.dokploy.yml'), 'utf8');

    assert.match(compose, /GOOGLE_APPLICATION_CREDENTIALS=\/run\/secrets\/gcp-adc\.json/);
    assert.match(compose, /source:\s*"?\$\{GCP_ADC_FILE:\?Set GCP_ADC_FILE/);
    assert.match(compose, /target:\s*\/run\/secrets\/gcp-adc\.json/);
    assert.match(compose, /read_only:\s*true/);
    assert.match(compose, /create_host_path:\s*false/);
});

test('README explains how to provision and verify Google ADC for Dokploy', () => {
    const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');

    assert.match(readme, /GCP_ADC_FILE/);
    assert.match(readme, /gcp-adc\.json/);
    assert.match(readme, /Plugins.*tab/);
});
