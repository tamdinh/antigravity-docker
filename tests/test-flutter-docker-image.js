const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('base Docker image installs Flutter and exposes bundled Dart on PATH', () => {
    const dockerfile = fs.readFileSync(path.join(__dirname, '..', 'Dockerfile'), 'utf8');
    const slimStage = dockerfile.split(/\nFROM slim AS full\s*\n/)[0];

    assert.match(slimStage, /ENV FLUTTER_HOME="\/home\/\$\{USERNAME\}\/\.local\/share\/flutter"/);
    assert.match(slimStage, /\/home\/\$\{USERNAME\}\/\.local\/share\/flutter\/bin:/);
    assert.match(slimStage, /git clone --depth 1 --branch stable https:\/\/github\.com\/flutter\/flutter\.git/);
    assert.match(slimStage, /flutter --suppress-analytics --version/);
    assert.match(slimStage, /dart --version/);
});
