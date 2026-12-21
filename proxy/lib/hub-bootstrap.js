'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{1,4096}$/;
const MAX_RESPONSE_BYTES = 4096;
const MINT_TIMEOUT_MS = 1500;

function isProcessAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return error.code === 'EPERM';
    }
}

function readDiscovery(discoveryFile, port) {
    try {
        const data = JSON.parse(fs.readFileSync(discoveryFile, 'utf8'));
        if (!data || data.httpPort !== port || !isProcessAlive(data.pid)) return null;
        if (typeof data.csrfToken !== 'string') return null;
        const csrfToken = data.csrfToken.trim();
        if (!csrfToken || csrfToken.length > 4096 || /[\r\n\0]/.test(csrfToken)) return null;
        return { pid: data.pid, csrfToken };
    } catch (error) {
        return null;
    }
}

function readAndConsumeStartupToken(tokenFile) {
    let token = '';
    try {
        token = fs.readFileSync(tokenFile, 'utf8').trim();
    } catch (error) {
        return '';
    } finally {
        try { fs.unlinkSync(tokenFile); } catch (error) {}
    }
    return TOKEN_PATTERN.test(token) ? token : '';
}

function mintBootstrapToken(port, csrfToken, timeoutMs = MINT_TIMEOUT_MS) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (token = '') => {
            if (settled) return;
            settled = true;
            resolve(TOKEN_PATTERN.test(token) ? token : '');
        };

        let totalBytes = 0;
        const chunks = [];
        let request;
        try {
            request = http.request({
                hostname: '127.0.0.1',
                port,
                path: '/auth/mint',
                method: 'POST',
                headers: {
                    'x-codeium-csrf-token': csrfToken,
                    'content-length': '0'
                },
                timeout: timeoutMs
            }, (response) => {
                if (response.statusCode !== 200) {
                    response.resume();
                    finish();
                    return;
                }
                response.on('data', (chunk) => {
                    totalBytes += chunk.length;
                    if (totalBytes > MAX_RESPONSE_BYTES) {
                        response.destroy();
                        finish();
                    } else {
                        chunks.push(chunk);
                    }
                });
                response.on('end', () => {
                    if (totalBytes > MAX_RESPONSE_BYTES) return finish();
                    try {
                        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                        finish(typeof body?.bootstrapToken === 'string' ? body.bootstrapToken.trim() : '');
                    } catch (error) {
                        finish();
                    }
                });
                response.on('error', () => finish());
            });
        } catch (error) {
            finish();
            return;
        }
        request.on('error', () => finish());
        request.on('timeout', () => {
            request.destroy();
            finish();
        });
        request.end();
    });
}

async function getHubBootstrapToken(options = {}) {
    const port = Number(options.port || process.env.AGY_HUB_PORT || 4402);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return '';

    const homeDir = options.homeDir || process.env.HOME || os.homedir();
    const discoveryFiles = options.discoveryFile || process.env.AGY_HUB_DISCOVERY_FILE
        ? [options.discoveryFile || process.env.AGY_HUB_DISCOVERY_FILE]
        : [];
    for (const profile of ['antigravity-cli', 'antigravity']) {
        discoveryFiles.push(path.join(
            homeDir, '.gemini', profile, 'daemon', `hub_${port}.json`
        ));
    }
    const tokenFile = options.tokenFile || process.env.AGY_BOOTSTRAP_TOKEN_FILE || path.join(
        homeDir, '.gemini', 'antigravity-cli', 'bootstrap_token'
    );

    for (const discoveryFile of new Set(discoveryFiles)) {
        const discovery = readDiscovery(discoveryFile, port);
        if (!discovery) continue;
        const token = await mintBootstrapToken(port, discovery.csrfToken, options.timeoutMs ?? MINT_TIMEOUT_MS);
        if (token) {
            try { fs.unlinkSync(tokenFile); } catch (error) {}
            return token;
        }
    }

    return readAndConsumeStartupToken(tokenFile);
}

module.exports = {
    getHubBootstrapToken,
    mintBootstrapToken,
    readDiscovery,
    readAndConsumeStartupToken
};
