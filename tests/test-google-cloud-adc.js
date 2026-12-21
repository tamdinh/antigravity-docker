const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

test('Dokploy Compose treats Google ADC as an optional read-only host file', () => {
    const compose = fs.readFileSync(path.join(rootDir, 'docker-compose.dokploy.yml'), 'utf8');

    assert.match(compose, /GOOGLE_APPLICATION_CREDENTIALS=\$\{GCP_ADC_FILE:\+\/run\/secrets\/gcp-adc\.json\}/);
    assert.match(compose, /source:\s*"?\$\{GCP_ADC_FILE:-\/dev\/null\}/);
    assert.match(compose, /target:\s*\/run\/secrets\/gcp-adc\.json/);
    assert.match(compose, /read_only:\s*true/);
    assert.match(compose, /create_host_path:\s*false/);
});

test('entrypoint ignores the empty ADC placeholder when GCP_ADC_FILE is unset', () => {
    const entrypoint = fs.readFileSync(path.join(rootDir, 'entrypoint.sh'), 'utf8');

    assert.match(entrypoint, /unset GOOGLE_APPLICATION_CREDENTIALS/);
});

test('README explains how to provision and verify Google ADC for Dokploy', () => {
    const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');

    assert.match(readme, /GCP_ADC_FILE/);
    assert.match(readme, /gcp-adc\.json/);
    assert.match(readme, /Plugins.*tab/);
});
