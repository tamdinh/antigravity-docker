const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('flutter profile exposes flutter/dart on ~/.local/bin for MCP servers', (t) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-flutter-profile-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));

    const nl = String.fromCharCode(10);
    const sdkBin = path.join(home, '.local/share/flutter/bin');
    fs.mkdirSync(path.join(home, '.local/share/flutter/.git'), { recursive: true });
    fs.mkdirSync(sdkBin, { recursive: true });

    // Simulate Flutter's first run populating bin/dart from its cached SDK.
    fs.writeFileSync(
        path.join(sdkBin, 'dart.template'),
        ['#!/usr/bin/env bash', 'exit 0', ''].join(nl),
        { mode: 0o755 },
    );
    fs.writeFileSync(
        path.join(sdkBin, 'flutter'),
        [
            '#!/usr/bin/env bash',
            'if [ ! -e "$FAKE_SDK_BIN/dart" ]; then',
            '  cp "$FAKE_SDK_BIN/dart.template" "$FAKE_SDK_BIN/dart"',
            '  chmod +x "$FAKE_SDK_BIN/dart"',
            'fi',
            'exit 0',
            '',
        ].join(nl),
        { mode: 0o755 },
    );

    const runEnv = { ...process.env, HOME: home, FAKE_SDK_BIN: sdkBin };
    const runProfile = () => execFileSync(
        'bash',
        [path.join(__dirname, '..', 'scripts/profiles/flutter.sh')],
        { env: runEnv, stdio: 'pipe' },
    );

    runProfile();
    runProfile();

    const bashrc = fs.readFileSync(path.join(home, '.bashrc'), 'utf8');
    assert.ok(bashrc.includes('.local/bin'), 'profile should persist ~/.local/bin on PATH for future shells');
    assert.equal(
        bashrc.split('\n').filter((line) => line.includes('.local/bin')).length,
        1,
        'profile should not duplicate PATH entries when re-run',
    );

    for (const bin of ['flutter', 'dart']) {
        const link = path.join(home, '.local/bin', bin);
        assert.ok(fs.lstatSync(link).isSymbolicLink(), `${bin} should be symlinked into ~/.local/bin`);
        assert.equal(fs.readlinkSync(link), path.join(sdkBin, bin));
        execFileSync(link, ['--version']);
    }
});