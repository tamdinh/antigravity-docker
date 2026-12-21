#!/usr/bin/env node
'use strict';

const args = process.argv.slice(2);

if (args[0] === 'login' && args[1] === '--status') {
    process.exit(process.env.AGY_STATUS_MODE === 'connected' ? 0 : 1);
}

if (args[0] === 'acp' && args[1] === '--login') {
    process.stdout.write('Open this link in a browser:\n');
    process.stdout.write('https://accounts.google.com/o/oauth2/auth?redirect_uri='
        + encodeURIComponent('https://antigravity.google/oauth-callback') + '\n');
    process.stdin.once('data', (chunk) => {
        const input = chunk.toString().trim();
        const match = /[?&]code=([^&\s]+)/.exec(input);
        const code = match ? decodeURIComponent(match[1]) : input;
        if (code === 'valid-code') {
            process.stdout.write('Sign-in complete.\n');
            process.exit(0);
        }
        process.stderr.write('Authorization rejected\n');
        process.exit(1);
    });
    return;
}

process.exit(0);