'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const readline = require('node:readline');

const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{1,4096}$/;
const ANSI_PATTERN = /\x1b\[[0-?]*[ -/]*[@-~]/g;

function extractHubBootstrapToken(line, expectedPort) {
    const cleanLine = String(line || '').replace(ANSI_PATTERN, '');
    const links = cleanLine.match(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+\/[^\s"'<>]*/gi) || [];

    for (const link of links) {
        try {
            const url = new URL(link.replace(/[.,;:)\]}]+$/, ''));
            const localHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
            if (!localHost || Number(url.port) !== Number(expectedPort)) continue;
            const token = new URLSearchParams(url.hash.slice(1)).get('t')?.trim() || '';
            if (TOKEN_PATTERN.test(token)) return token;
        } catch (error) {}
    }
    return null;
}

function persistBootstrapToken(tokenFile, token) {
    if (!tokenFile || !TOKEN_PATTERN.test(token)) return false;
    const absolutePath = path.resolve(tokenFile);
    const directory = path.dirname(absolutePath);
    const temporaryPath = `${absolutePath}.${process.pid}.tmp`;
    try {
        fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
        fs.writeFileSync(temporaryPath, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
        fs.chmodSync(temporaryPath, 0o600);
        fs.renameSync(temporaryPath, absolutePath);
        return true;
    } catch (error) {
        try { fs.rmSync(temporaryPath, { force: true }); } catch (cleanupError) {}
        return false;
    }
}

function launchHub(options = {}) {
    const env = options.env || process.env;
    const command = options.command || process.env.AGY_CLI_BIN || 'agy';
    const args = options.args || process.argv.slice(2);
    const hubPort = options.hubPort || Number(env.AGY_HUB_PORT || 4402);
    const tokenFile = options.tokenFile || env.AGY_BOOTSTRAP_TOKEN_FILE || path.join(
        env.HOME || '/home/developer', '.gemini', 'antigravity-cli', 'bootstrap_token'
    );
    const stdout = options.stdout || process.stdout;
    const stderr = options.stderr || process.stderr;

    const child = spawn(command, args, {
        cwd: options.cwd || process.cwd(),
        env,
        stdio: ['inherit', 'pipe', 'pipe'],
        windowsHide: true
    });

    let savedToken = false;
    for (const [stream, destination] of [[child.stdout, stdout], [child.stderr, stderr]]) {
        if (!stream) continue;
        const reader = readline.createInterface({ input: stream });
        reader.on('line', (line) => {
            if (!savedToken) {
                const token = extractHubBootstrapToken(line, hubPort);
                if (token) savedToken = persistBootstrapToken(tokenFile, token);
            }
            destination.write(`${line.replace(/(#t=)[^&\s"'<>]+/g, '$1[REDACTED]')}\n`);
        });
    }

    return child;
}

function main() {
    let child;
    try {
        child = launchHub();
    } catch (error) {
        console.error(`[Hub Launcher] Could not start Antigravity CLI: ${error.message}`);
        process.exitCode = 127;
        return;
    }

    const forwardSignals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    const handlers = new Map();
    for (const signal of forwardSignals) {
        const handler = () => {
            if (child.exitCode === null && child.signalCode === null) child.kill(signal);
        };
        handlers.set(signal, handler);
        process.on(signal, handler);
    }
    child.once('error', (error) => {
        console.error(`[Hub Launcher] Antigravity CLI failed: ${error.message}`);
        process.exitCode = 127;
    });
    child.once('close', (code) => {
        for (const [signal, handler] of handlers) process.off(signal, handler);
        process.exitCode = code ?? 1;
    });
}

if (require.main === module) main();

module.exports = {
    extractHubBootstrapToken,
    persistBootstrapToken,
    launchHub
};
