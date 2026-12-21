'use strict';

const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const readline = require('node:readline');

const DEFAULT_URL_WAIT_MS = 20_000;
const DEFAULT_EXCHANGE_WAIT_MS = 180_000;
const DEFAULT_EXPIRES_IN_MS = 300_000;
const MAX_AUTH_INPUT_LENGTH = 8 * 1024;

function extractGoogleAuthUrl(line) {
    const matches = String(line).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').match(/https:\/\/[^\s"'<>]+/g) || [];
    for (const match of matches) {
        const candidate = match.replace(/[.,;:)\]}]+$/, '');
        try {
            const url = new URL(candidate);
            if (url.protocol === 'https:' &&
                url.hostname === 'accounts.google.com' &&
                url.pathname.startsWith('/o/oauth2')) {
                return url.toString();
            }
        } catch (error) {}
    }
    return null;
}

function getRedirectUri(authUrl) {
    try {
        const redirect = new URL(authUrl).searchParams.get('redirect_uri');
        if (!redirect) return '';
        const url = new URL(redirect);
        if (url.protocol === 'https:' &&
            url.hostname === 'antigravity.google' &&
            url.pathname === '/oauth-callback') {
            return url.toString();
        }
    } catch (error) {}
    return '';
}

function createGoogleLoginManager(options = {}) {
    const command = options.command || process.env.AGY_CLI_BIN || 'agy';
    const args = options.args || ['acp', '--login'];
    const urlWaitMs = options.urlWaitMs ?? DEFAULT_URL_WAIT_MS;
    const exchangeWaitMs = options.exchangeWaitMs ?? DEFAULT_EXCHANGE_WAIT_MS;
    const expiresInMs = options.expiresInMs ?? DEFAULT_EXPIRES_IN_MS;
    let pending = null;
    let starting = false;

    function childEnvironment() {
        const env = { ...(options.env || process.env) };
        delete env.AUTH_PASSWORD;
        delete env.AUTH_PASSWORD_FILE;
        return env;
    }

    function waitForClose(child) {
        return new Promise((resolve) => {
            child.once('close', (code, signal) => resolve({ code, signal }));
        });
    }

    function waitForCloseWithTimeout(closed, timeoutMs) {
        let timer;
        return Promise.race([
            closed,
            new Promise((resolve) => {
                timer = setTimeout(() => resolve(null), timeoutMs);
            })
        ]).finally(() => clearTimeout(timer));
    }

    async function stopChild(child, closed) {
        if (child.exitCode === null && child.signalCode === null) {
            try { child.kill(); } catch (error) {}
        }
        await waitForCloseWithTimeout(closed, 1000);
    }

    async function cancel(handle) {
        if (!pending || (handle && pending.handle !== handle)) return false;
        const attempt = pending;
        pending = null;
        clearTimeout(attempt.expiryTimer);
        await stopChild(attempt.child, attempt.closed);
        return true;
    }

    async function cancelAll() {
        return cancel();
    }

    async function start() {
        if (starting) throw new Error('Google sign-in is already starting. Please wait.');
        starting = true;
        try {
            await cancelAll();
            const child = spawn(command, args, {
                cwd: options.cwd || process.env.HOME || process.cwd(),
                env: childEnvironment(),
                stdio: ['pipe', 'pipe', 'pipe'],
                windowsHide: true
            });
            const closed = waitForClose(child);
            let authUrl = null;
            let startupError = null;

            const readers = [child.stdout, child.stderr].map((stream) => {
                const reader = readline.createInterface({ input: stream });
                reader.on('line', (line) => {
                    if (!authUrl) {
                        authUrl = extractGoogleAuthUrl(line);
                    }
                });
                return reader;
            });

            child.on('error', (error) => {
                startupError = error;
            });

            try {
                await new Promise((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error('Timed out waiting for the Google sign-in link.')), urlWaitMs);
                    const check = () => {
                        if (authUrl) {
                            clearTimeout(timer);
                            resolve();
                        } else if (startupError) {
                            clearTimeout(timer);
                            reject(startupError);
                        }
                    };
                    const interval = setInterval(check, 20);
                    const closeCheck = closed.then(({ code }) => {
                        if (!authUrl) {
                            clearTimeout(timer);
                            reject(new Error(`Antigravity sign-in exited before producing a Google link (exit ${code ?? 'unknown'}).`));
                        }
                    });
                    Promise.resolve(closeCheck).finally(() => clearInterval(interval));
                    check();
                });
            } catch (error) {
                await stopChild(child, closed);
                for (const reader of readers) reader.close();
                throw error;
            }

            const handle = randomBytes(32).toString('hex');
            const attempt = { handle, child, closed, readers, expiryTimer: null };
            attempt.expiryTimer = setTimeout(() => {
                if (pending?.handle === handle) void cancel(handle);
            }, expiresInMs);
            attempt.expiryTimer.unref?.();
            pending = attempt;

            return {
                handle,
                authUrl,
                redirectUri: getRedirectUri(authUrl),
                expiresInSecs: Math.ceil(expiresInMs / 1000)
            };
        } finally {
            starting = false;
        }
    }

    async function finish(handle, pastedInput) {
        if (typeof handle !== 'string' || !pending || pending.handle !== handle) {
            throw new Error('This Google sign-in has expired. Start again.');
        }
        if (typeof pastedInput !== 'string') {
            return { signedIn: false, message: 'Enter the authorization code or full callback URL.', retryable: true };
        }
        const pasted = pastedInput.trim();
        if (!pasted) {
            return { signedIn: false, message: 'Enter the authorization code or full callback URL.', retryable: true };
        }
        if (pasted.length > MAX_AUTH_INPUT_LENGTH || /[\r\n\0]/.test(pasted)) {
            return { signedIn: false, message: 'Paste one authorization code or callback URL (maximum 8 KB).', retryable: true };
        }

        const attempt = pending;
        pending = null;
        clearTimeout(attempt.expiryTimer);

        try {
            attempt.child.stdin.end(`${pasted}\n`);
            const result = await waitForCloseWithTimeout(attempt.closed, exchangeWaitMs);
            if (!result) {
                await stopChild(attempt.child, attempt.closed);
                return { signedIn: false, message: 'Google sign-in timed out. Start again.', retryable: false };
            }
            for (const reader of attempt.readers) reader.close();
            if (result.code === 0) {
                return { signedIn: true, message: null, retryable: false };
            }
            return { signedIn: false, message: 'Google sign-in was rejected. Start again and use a fresh authorization code.', retryable: false };
        } catch (error) {
            await stopChild(attempt.child, attempt.closed);
            return { signedIn: false, message: 'Google sign-in could not be completed. Start again.', retryable: false };
        }
    }

    return { start, finish, cancel, cancelAll };
}

module.exports = {
    createGoogleLoginManager,
    extractGoogleAuthUrl,
    getRedirectUri
};
