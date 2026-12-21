const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const fs = require('node:fs');

test('Custom UI, Viewport & Foldable Layout', async (t) => {
    const TEST_PROXY_PORT = 16888;
    const TEST_TARGET_PORT = 16889;
    const TEST_PASSWORD = 'test-custom-ui-pass';
    const bootstrapDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-bootstrap-test-'));
    const bootstrapTokenFile = path.join(bootstrapDir, 'bootstrap_token');
    const hubDiscoveryFile = path.join(bootstrapDir, 'hub.json');
    fs.writeFileSync(bootstrapTokenFile, 'bootstrap-test-token\n', { mode: 0o600 });
    fs.writeFileSync(hubDiscoveryFile, JSON.stringify({
        pid: process.pid,
        httpPort: TEST_TARGET_PORT,
        csrfToken: 'master-csrf-token'
    }));

    // Mock upstream AGY server returning standard Antigravity HTML
    const mockAgyServer = http.createServer((req, res) => {
        if (req.method === 'POST' && req.url === '/auth/mint') {
            if (req.headers['x-codeium-csrf-token'] === 'master-csrf-token') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ bootstrapToken: 'fresh-bootstrap-token' }));
            } else {
                res.writeHead(401);
                res.end('Unauthorized');
            }
            return;
        }
        if (req.url.startsWith('/?useWebSocket=true') || req.url === '/' || req.url === '/index.html') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!doctype html>
<html lang="en">
  <head>
    <script>window.__APP_CONFIG__ = {"productName":"antigravity-cli","csrfToken":"test-token"};</script>
    <meta charset="UTF-8" />
    <title>Antigravity CLI</title>
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover, maximum-scale=1.0" />
    <link rel="stylesheet" href="/jetbox.css" />
  </head>
  <body>
    <div id="root">
      <div role="navigation" aria-label="Sidebar" class="bg-sidebar">
        <div class="px-2">Sidebar Content</div>
        <div class="flex flex-col gap-1.5 px-2">
          <button data-testid="new-conversation-button">New Conversation</button>
          <button data-testid="customizations-button">Customizations</button>
        </div>
        <div class="flex flex-col gap-px pt-2 px-2">
          <button data-testid="settings-button">Settings</button>
        </div>
      </div>
      <div class="content-pane">Chat Content</div>
    </div>
  </body>
</html>`);
            return;
        }
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('AGY Upstream OK');
    });

    await new Promise((resolve) => mockAgyServer.listen(TEST_TARGET_PORT, '127.0.0.1', resolve));

    // Spawn proxy instance with test ports
    const proxyProc = spawn(process.execPath, [path.join(__dirname, '../proxy/auth-proxy.js')], {
        env: {
            ...process.env,
            AGY_PORT: String(TEST_PROXY_PORT),
            AGY_HUB_PORT: String(TEST_TARGET_PORT),
            AGY_BOOTSTRAP_TOKEN_FILE: bootstrapTokenFile,
            AGY_HUB_DISCOVERY_FILE: hubDiscoveryFile,
            PORT_FILE: '/tmp/test_custom_ui_port_nonexistent',
            AUTH_PASSWORD: TEST_PASSWORD,
            INITIAL_TARGET_PORT: String(TEST_TARGET_PORT),
            ENABLE_IDE: 'false',
            ENABLE_TERMINAL: 'false',
        },
        stdio: ['ignore', 'pipe', 'pipe']
    });

    try {
        // Wait for proxy port to be ready
        let proxyReady = false;
        for (let i = 0; i < 30; i++) {
            try {
                const res = await fetch(`http://127.0.0.1:${TEST_PROXY_PORT}/status`);
                if (res.status === 200 || res.status === 503) {
                    proxyReady = true;
                    break;
                }
            } catch (err) {}
            await new Promise((r) => setTimeout(r, 100));
        }
        assert.ok(proxyReady, 'Proxy server failed to start within timeout');

        await t.test('GET /custom.css serves stylesheet unauthenticated', async () => {
            const res = await fetch(`http://127.0.0.1:${TEST_PROXY_PORT}/custom.css`);
            assert.equal(res.status, 200);
            assert.ok(res.headers.get('content-type')?.includes('text/css'));
            assert.equal(res.headers.get('cache-control'), 'no-cache, no-store, must-revalidate');
            assert.equal(res.headers.get('pragma'), 'no-cache');
            assert.equal(res.headers.get('expires'), '0');
            const css = await res.text();
            assert.ok(css.includes('--visual-viewport-height'), 'Should define --visual-viewport-height');
            assert.ok(css.includes('.agy-unfolded'), 'Should define .agy-unfolded rules');
            assert.ok(css.includes('.agy-unfolded:not(:has([data-testid="sidebar-toggle"][aria-expanded="false"])) .agy-layout-vars'), 'Should override --sidebar-width on .agy-layout-vars in unfolded layout when sidebar is not collapsed');
            assert.ok(css.includes('.agy-unfolded:not(:has([data-testid="sidebar-toggle"][aria-expanded="false"])) .agy-portaled-layout-vars'), 'Should override --sidebar-width on .agy-portaled-layout-vars in unfolded layout when sidebar is not collapsed');
            assert.ok(css.includes('--settled-content-width: calc(100vw - 260px - var(--aux-pane-width, 0px)) !important'), 'Should override --settled-content-width in unfolded layout');
            assert.ok(css.includes(':has([data-testid="sidebar-toggle"][aria-expanded="true"]) .agy-layout-vars'), 'Should reset --static-cluster-width on .agy-layout-vars when sidebar is open');
            assert.ok(css.includes(':has([data-testid="sidebar-toggle"][aria-expanded="true"]) .agy-portaled-layout-vars'), 'Should reset --static-cluster-width on .agy-portaled-layout-vars when sidebar is open');
            assert.ok(css.includes('--static-cluster-width: 0px !important'), 'Should set --static-cluster-width to 0px when sidebar is open so conversation title is not pushed off screen');
            assert.ok(css.includes('--sidebar-width: 260px'), 'Should configure 260px sidebar width in unfolded mode');
            assert.ok(css.includes('sidebar-sash'), 'Should size split panes around sidebar-sash');
            assert.ok(css.includes('width: 260px !important'), 'Should enforce 260px sidebar width on split pane and unfolded header');
            assert.ok(css.includes('width: calc(100% - 261px) !important'), 'Should enforce calc(100% - 261px) width on content pane in unfolded mode');
            assert.ok(css.includes('width: 100% !important'), 'Should stretch inner wrapper to 100% width');
            assert.ok(!css.includes('backdrop-filter'), 'Should not include backdrop-filter glass styling');
            assert.ok(!css.includes('border-radius: 18px'), 'Should not include rounded floating window corners');
            assert.ok(!css.includes('calc(100% - 16px)'), 'Should not inset sidebar height for floating window');
            assert.ok(css.includes('--safe-area-bottom'), 'Should define --safe-area-bottom');
            assert.ok(css.includes('env(safe-area-inset-bottom'), 'Should use env(safe-area-inset-bottom)');
            assert.ok(css.includes('agent-input-box'), 'Should pad agent-input-box above nav bar');
            assert.ok(css.includes('touch-action: pan-y'), 'Should enforce touch-action pan-y on sidebar for touch scrolling');
            assert.ok(css.includes('[data-project-card]'), 'Should target [data-project-card] for touch scrolling');
            assert.ok(css.includes('[data-testid="project-header"]'), 'Should target [data-testid="project-header"] for touch scrolling');
            assert.ok(css.includes('-webkit-user-drag: none'), 'Should disable -webkit-user-drag on sidebar items');
            assert.ok(css.includes('sidebar-search-button'), 'Should include styles for sidebar-search-button');
            assert.ok(css.includes('sidebar-toggle'), 'Should include styles for sidebar-toggle');
            assert.ok(css.includes('margin-left: auto'), 'Should right-align action buttons container');
        });

        await t.test('HTML proxying modifies viewport meta and injects custom css & pre-init script', async () => {
            // First authenticate to get session cookie
            const loginBody = new URLSearchParams({ password: TEST_PASSWORD }).toString();
            const loginRes = await fetch(`http://127.0.0.1:${TEST_PROXY_PORT}/__auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: loginBody,
                redirect: 'manual'
            });
            const cookie = loginRes.headers.get('set-cookie');
            assert.ok(cookie, 'Login should set session cookie');
            assert.equal(
                loginRes.headers.get('location'),
                '/?useWebSocket=true#t=fresh-bootstrap-token',
                'Login should redirect with a Hub bootstrap token fragment'
            );

            const res = await fetch(`http://127.0.0.1:${TEST_PROXY_PORT}/?useWebSocket=true`, {
                headers: { Cookie: cookie.split(';')[0] }
            });
            assert.equal(res.status, 200);
            assert.equal(res.headers.get('cache-control'), 'no-cache, no-store, must-revalidate');
            assert.equal(res.headers.get('pragma'), 'no-cache');
            assert.equal(res.headers.get('expires'), '0');
            const html = await res.text();

            // 1. Verify viewport meta tag has interactive-widget=resizes-content
            assert.ok(
                html.includes('interactive-widget=resizes-content'),
                'HTML should include interactive-widget=resizes-content in viewport meta'
            );

            // 2. Verify title and productName are transformed (Antigravity CLI -> Antigravity)
            assert.ok(
                html.includes('"productName":"antigravity"'),
                'HTML should replace productName with antigravity'
            );
            assert.ok(
                !html.includes('"productName":"antigravity-cli"'),
                'HTML should not contain antigravity-cli'
            );
            assert.ok(
                html.includes('<title>Antigravity</title>'),
                'HTML should contain <title>Antigravity</title>'
            );
            assert.ok(
                !html.includes('<title>Antigravity CLI</title>'),
                'HTML should not contain <title>Antigravity CLI</title>'
            );

            // 3. Verify custom.css link (with cache-busting hash) and inlined style (placed after link) are injected in <head>
            const styleIdx = html.indexOf('<style id="agy-custom-css">');
            const linkMatch = html.match(/<link rel="stylesheet" href="\/custom\.css\?v=[0-9a-f]{8}" \/>/);
            assert.ok(
                styleIdx !== -1,
                'HTML head should inline agy-custom-css'
            );
            assert.ok(
                linkMatch,
                'HTML head should link /custom.css with a cache-busting version hash'
            );
            assert.ok(
                html.indexOf(linkMatch[0]) < styleIdx,
                'Inlined <style id="agy-custom-css"> should appear after <link rel="stylesheet"> so fresh inline styles take precedence'
            );

            // 4. Verify pre-init script is injected in <head>
            assert.ok(
                html.includes('<script id="agy-pre-init">'),
                'HTML head should include agy-pre-init script'
            );
            assert.ok(
                html.includes('isFoldableUnfolded'),
                'Pre-init script should include isFoldableUnfolded detection'
            );
            assert.ok(
                html.includes('--visual-viewport-height'),
                'Pre-init script should manage --visual-viewport-height'
            );
            assert.ok(
                html.includes('focusin'),
                'Pre-init script should listen to focusin for smooth input scrolling'
            );
            assert.ok(
                html.includes('autocapitalize') && html.includes('sentences'),
                'Pre-init script should enforce autocapitalize="sentences" on message box'
            );
            assert.ok(
                html.includes('autocorrect') && html.includes('spellcheck') && html.includes('autocomplete'),
                'Pre-init script should enforce autocorrect="on", spellcheck="true", and autocomplete="on" on message box'
            );
            assert.ok(
                html.includes('sanitizeDocumentTitle'),
                'Pre-init script should sanitize document title'
            );
            assert.ok(
                html.includes('syncSidebarWidth'),
                'Pre-init script should sync sidebar width'
            );
            assert.ok(
                html.includes('shouldDisableSidebarDnd'),
                'Pre-init script should intercept DnD on touch and unfolded views'
            );
            assert.ok(
                html.includes('updateDynamicBottomPadding'),
                'Pre-init script should calculate dynamic bottom nav bar padding'
            );

            // 5. Verify injected workspace tools script is in <body>
            assert.ok(
                html.includes('id="agy-injected-tools-script"'),
                'HTML body should include injected tools script'
            );
            assert.ok(
                html.includes('/customizations'),
                'Injected script should locate the Plugins route in the sidebar'
            );
            assert.ok(
                html.includes('settings-button'),
                'Injected script should include settings-button fallback'
            );
            assert.ok(
                html.includes('hover:bg-sidebar-muted'),
                'Injected script buttons should match native hover:bg-sidebar-muted class'
            );
            assert.ok(
                html.includes('text-secondary-foreground'),
                'Injected script buttons should match native text-secondary-foreground class'
            );
            assert.ok(
                html.includes('shrink-0 flex items-center'),
                'Injected script buttons should wrap icon in native shrink-0 flex items-center container'
            );
            assert.ok(
                !html.includes('agy-injected-external-icon'),
                'Injected script buttons should not include external link icon'
            );
        });

        await t.test('Pre-init script enforces autocorrect, spellcheck, autocomplete, and autocapitalize on prompt inputs', () => {
            const vm = require('node:vm');
            const { buildPreInitScript } = require('../proxy/lib/ui-injection');

            class FakeHTMLElement {
                constructor(tagName = 'DIV') {
                    this.tagName = tagName;
                    this._attrs = {};
                    this.contentEditable = 'inherit';
                    this.spellcheck = true;
                }
                getAttribute(name) {
                    return Object.prototype.hasOwnProperty.call(this._attrs, name.toLowerCase())
                        ? this._attrs[name.toLowerCase()]
                        : null;
                }
                setAttribute(name, value) {
                    this._attrs[name.toLowerCase()] = String(value);
                }
                removeAttribute(name) {
                    delete this._attrs[name.toLowerCase()];
                }
                closest() {
                    return null;
                }
            }

            const sandbox = {
                window: {
                    innerWidth: 400,
                    innerHeight: 800,
                    addEventListener: () => {},
                    localStorage: { getItem: () => null, removeItem: () => {} },
                },
                navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 },
                document: {
                    readyState: 'loading',
                    title: 'Antigravity CLI',
                    documentElement: {
                        style: { setProperty: () => {}, removeProperty: () => {} },
                        classList: { toggle: () => {}, contains: () => false },
                        appendChild: () => {},
                    },
                    addEventListener: () => {},
                    getElementById: () => null,
                    querySelector: () => null,
                    querySelectorAll: () => [],
                    createElement: () => ({
                        style: {},
                        getBoundingClientRect: () => ({ height: 0 }),
                        remove: () => {},
                    }),
                },
                HTMLElement: FakeHTMLElement,
                Document: function() {},
                HTMLDocument: function() {},
                Object,
                String,
                Number,
                Math,
                setTimeout,
            };

            vm.runInNewContext(buildPreInitScript(), sandbox);

            // Simulate Antigravity's Lexical Z$a component mounting a prompt box
            const promptEl = new FakeHTMLElement('DIV');
            promptEl.setAttribute('aria-label', 'Message input');
            promptEl.setAttribute('role', 'combobox');
            promptEl.setAttribute('autocapitalize', 'off');
            promptEl.setAttribute('autocorrect', 'off');
            promptEl.setAttribute('spellcheck', 'false');
            promptEl.setAttribute('autocomplete', 'off');
            promptEl.contentEditable = 'true';

            assert.equal(promptEl.getAttribute('autocapitalize'), 'sentences');
            assert.equal(promptEl.getAttribute('autocorrect'), 'on');
            assert.equal(promptEl.getAttribute('spellcheck'), 'true');
            assert.equal(promptEl.getAttribute('autocomplete'), 'on');

            // Simulate Lexical focus() trying to remove attributes
            promptEl.removeAttribute('autocapitalize');
            promptEl.removeAttribute('autocorrect');
            promptEl.removeAttribute('spellcheck');
            promptEl.removeAttribute('autocomplete');

            assert.equal(promptEl.getAttribute('autocapitalize'), 'sentences');
            assert.equal(promptEl.getAttribute('autocorrect'), 'on');
            assert.equal(promptEl.getAttribute('spellcheck'), 'true');
            assert.equal(promptEl.getAttribute('autocomplete'), 'on');

            // Ensure inline <code> elements keep spellcheck="false" untouched
            const codeEl = new FakeHTMLElement('CODE');
            codeEl.setAttribute('spellcheck', 'false');
            assert.equal(codeEl.getAttribute('spellcheck'), 'false');
        });

        await t.test('Pre-init script stops pointerdown and dragstart on sidebar project headers and conversation rows on touch/unfolded', () => {
            const vm = require('node:vm');
            const { buildPreInitScript } = require('../proxy/lib/ui-injection');

            const docListeners = {};
            class FakeHTMLElement {}

            let isUnfoldedViewport = true;
            let isCoarsePointer = true;

            const sandbox = {
                window: {
                    get innerWidth() { return isUnfoldedViewport ? 800 : 1440; },
                    get innerHeight() { return isUnfoldedViewport ? 850 : 900; },
                    matchMedia: (q) => ({ matches: q === '(pointer: coarse)' ? isCoarsePointer : false }),
                    addEventListener: () => {},
                    localStorage: { getItem: () => null, removeItem: () => {} },
                },
                navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 },
                document: {
                    readyState: 'loading',
                    title: 'Antigravity',
                    documentElement: {
                        style: { setProperty: () => {}, removeProperty: () => {} },
                        classList: {
                            toggle: () => {},
                            contains: (cls) => cls === 'agy-unfolded' && isUnfoldedViewport,
                        },
                        appendChild: () => {},
                    },
                    addEventListener: (type, fn, capture) => {
                        if (!docListeners[type]) docListeners[type] = [];
                        docListeners[type].push({ fn, capture });
                    },
                    getElementById: () => null,
                    querySelector: () => null,
                    querySelectorAll: () => [],
                    createElement: () => ({
                        style: {},
                        getBoundingClientRect: () => ({ height: 0 }),
                        remove: () => {},
                    }),
                },
                HTMLElement: FakeHTMLElement,
                Document: function() {},
                HTMLDocument: function() {},
                Object,
                String,
                Number,
                Math,
                setTimeout,
            };

            vm.runInNewContext(buildPreInitScript(), sandbox);

            const sidebar = {};
            const scrollContainer = {};
            sidebar.contains = (el) => el === scrollContainer;

            function makeTarget(matchedInteractiveSelector = null) {
                return {
                    closest: (sel) => {
                        if (sel.includes('aria-label="Sidebar"')) return sidebar;
                        if (sel.includes('.overflow-y-auto') || sel.includes('[data-sidebar-scroll-container]')) return scrollContainer;
                        if (matchedInteractiveSelector && sel.includes(matchedInteractiveSelector)) return {};
                        return null;
                    }
                };
            }

            function fireDocEvent(type, eventObj) {
                for (const l of docListeners[type] || []) {
                    l.fn(eventObj);
                }
            }

            // 1. Touch / unfolded pointerdown on a project header (<button data-testid="project-header"> wrapped in mE aria-haspopup="menu") MUST be stopped
            let stoppedProject = false;
            let immediateStoppedProject = false;
            fireDocEvent('pointerdown', {
                pointerType: 'touch',
                target: makeTarget('[aria-haspopup]'),
                stopPropagation: () => { stoppedProject = true; },
                stopImmediatePropagation: () => { immediateStoppedProject = true; },
            });
            assert.equal(stoppedProject, true, 'Should stop pointerdown on project header even when wrapped in aria-haspopup context menu trigger');
            assert.equal(immediateStoppedProject, true, 'Should stopImmediatePropagation on project header pointerdown');

            // 1b. Subsequent pointermove during sidebar touch scroll MUST also be stopped so window pointermove listeners cannot trigger drag
            let stoppedMove = false;
            let immediateStoppedMove = false;
            fireDocEvent('pointermove', {
                pointerType: 'touch',
                target: makeTarget('[aria-haspopup]'),
                stopPropagation: () => { stoppedMove = true; },
                stopImmediatePropagation: () => { immediateStoppedMove = true; },
            });
            assert.equal(stoppedMove, true, 'Should stop pointermove during active sidebar touch scroll');
            assert.equal(immediateStoppedMove, true, 'Should stopImmediatePropagation on pointermove during active sidebar touch scroll');

            // 2. Touch pointerdown on a [data-no-drag] menu button (e.g. Project options 3-dots menu) should NOT be stopped
            let stoppedMenu = false;
            fireDocEvent('pointerdown', {
                pointerType: 'touch',
                target: makeTarget('[data-no-drag]'),
                stopPropagation: () => { stoppedMenu = true; },
            });
            assert.equal(stoppedMenu, false, 'Should allow pointerdown on [data-no-drag] menu triggers');

            // 3. Touch pointerdown on an inline rename <input> should NOT be stopped
            let stoppedInput = false;
            fireDocEvent('pointerdown', {
                pointerType: 'touch',
                target: makeTarget('input'),
                stopPropagation: () => { stoppedInput = true; },
            });
            assert.equal(stoppedInput, false, 'Should allow pointerdown on input elements');

            // 4. Desktop mouse pointerdown (not unfolded, pointer not coarse) should NOT be stopped
            isUnfoldedViewport = false;
            isCoarsePointer = false;
            let stoppedDesktopMouse = false;
            fireDocEvent('pointerdown', {
                pointerType: 'mouse',
                target: makeTarget(null),
                stopPropagation: () => { stoppedDesktopMouse = true; },
            });
            assert.equal(stoppedDesktopMouse, false, 'Should allow mouse drag-and-drop on desktop');

            // 5. Touch pointerdown on phone (folded / coarse pointer) MUST still be stopped
            isCoarsePointer = true;
            let stoppedPhoneTouch = false;
            fireDocEvent('pointerdown', {
                pointerType: 'touch',
                target: makeTarget('[aria-haspopup]'),
                stopPropagation: () => { stoppedPhoneTouch = true; },
            });
            assert.equal(stoppedPhoneTouch, true, 'Should stop pointerdown on touch input even when folded');

            // 6. Native dragstart in sidebar on touch/unfolded MUST be prevented and stopped
            let preventedDragStart = false;
            let stoppedDragStart = false;
            fireDocEvent('dragstart', {
                pointerType: 'touch',
                target: makeTarget(null),
                preventDefault: () => { preventedDragStart = true; },
                stopPropagation: () => { stoppedDragStart = true; },
            });
            assert.equal(preventedDragStart, true, 'Should preventDefault on dragstart in sidebar on touch');
            assert.equal(stoppedDragStart, true, 'Should stopPropagation on dragstart in sidebar on touch');
        });

        await t.test('Pre-init script converts plain Enter to Shift+Enter (line break) in 50/50 split mode', () => {
            const vm = require('node:vm');
            const { buildPreInitScript } = require('../proxy/lib/ui-injection');

            const docListeners = {};
            class FakeHTMLElement {}

            let isUnfoldedViewport = true;
            let userAgentStr = 'Mozilla/5.0 (Linux; Android 14)';
            let mentionMenuInDom = false;
            // Lexical's E6a always mounts two empty <div aria-label="Typeahead menu" role="listbox"></div> containers in document.body
            let typeaheadListboxChildren = [];

            const sandbox = {
                window: {
                    get innerWidth() { return isUnfoldedViewport ? 800 : 1440; },
                    get innerHeight() { return isUnfoldedViewport ? 850 : 900; },
                    matchMedia: () => ({ matches: isUnfoldedViewport }),
                    addEventListener: () => {},
                    localStorage: { getItem: () => null, removeItem: () => {} },
                },
                navigator: {
                    get userAgent() { return userAgentStr; },
                    get maxTouchPoints() { return isUnfoldedViewport ? 5 : 0; },
                },
                document: {
                    readyState: 'loading',
                    title: 'Antigravity',
                    documentElement: {
                        style: { setProperty: () => {}, removeProperty: () => {} },
                        classList: {
                            toggle: () => {},
                            contains: (cls) => cls === 'agy-unfolded' && isUnfoldedViewport,
                        },
                        appendChild: () => {},
                    },
                    addEventListener: (type, fn, capture) => {
                        if (!docListeners[type]) docListeners[type] = [];
                        docListeners[type].push({ fn, capture });
                    },
                    getElementById: () => null,
                    querySelector: (sel) => {
                        if (sel.includes('[data-mention-menu]') && mentionMenuInDom) return {};
                        return null;
                    },
                    querySelectorAll: (sel) => {
                        if (sel.includes('Typeahead menu')) {
                            return [
                                { children: [], childNodes: [] },
                                { children: typeaheadListboxChildren, childNodes: typeaheadListboxChildren },
                            ];
                        }
                        return [];
                    },
                    createElement: () => ({
                        style: {},
                        getBoundingClientRect: () => ({ height: 0 }),
                        remove: () => {},
                    }),
                },
                HTMLElement: FakeHTMLElement,
                Document: function() {},
                HTMLDocument: function() {},
                Object,
                String,
                Number,
                Math,
                setTimeout,
            };

            vm.runInNewContext(buildPreInitScript(), sandbox);

            function fireKeyDown(eventObj) {
                for (const l of docListeners['keydown'] || []) {
                    l.fn(eventObj);
                }
            }

            function makePromptTarget(attrs = {}, lexicalEditor = null) {
                const defaultAttrs = {
                    contenteditable: 'true',
                    role: 'combobox',
                    'aria-label': 'Message input',
                    'aria-expanded': 'false',
                    ...attrs,
                };
                const host = {
                    tagName: 'DIV',
                    contentEditable: 'true',
                    __lexicalEditor: lexicalEditor,
                    getAttribute: (name) => defaultAttrs[name.toLowerCase()] ?? null,
                    closest: (sel) => {
                        if (sel.includes('monaco-editor')) return null;
                        if (sel.includes('contenteditable')) return host;
                        return null;
                    }
                };
                return host;
            }

            // 1. Plain Enter in 50/50 split mode on prompt input (even with empty Typeahead menu containers in DOM) -> sets shiftKey = true and clears stale _compositionKey
            const fakeLexical = { _compositionKey: '2' };
            const enterEvt1 = {
                key: 'Enter',
                shiftKey: false,
                ctrlKey: false,
                metaKey: false,
                altKey: false,
                target: makePromptTarget({}, fakeLexical),
            };
            fireKeyDown(enterEvt1);
            assert.equal(enterEvt1.shiftKey, true, 'Plain Enter in 50/50 split mode should set shiftKey=true even when empty Typeahead menu portal divs exist');
            assert.equal(fakeLexical._compositionKey, null, 'Should clear stale _compositionKey on Lexical editor when Return is pressed');

            // 2. Enter when slash-command / mention typeahead menu is open (aria-expanded="true") -> leaves shiftKey = false
            const enterEvtMenu = {
                key: 'Enter',
                shiftKey: false,
                ctrlKey: false,
                metaKey: false,
                altKey: false,
                target: makePromptTarget({ 'aria-expanded': 'true' }),
            };
            fireKeyDown(enterEvtMenu);
            assert.equal(enterEvtMenu.shiftKey, false, 'Enter with aria-expanded="true" should not set shiftKey so autocomplete item can be selected');

            // 3. Enter when Typeahead menu listbox has rendered child items or [data-mention-menu] is in DOM -> leaves shiftKey = false
            typeaheadListboxChildren = [{}];
            const enterEvtListbox = {
                key: 'Enter',
                shiftKey: false,
                ctrlKey: false,
                metaKey: false,
                altKey: false,
                target: makePromptTarget(),
            };
            fireKeyDown(enterEvtListbox);
            assert.equal(enterEvtListbox.shiftKey, false, 'Enter with populated Typeahead menu listbox in DOM should not set shiftKey');
            typeaheadListboxChildren = [];

            mentionMenuInDom = true;
            const enterEvtMentionMenu = {
                key: 'Enter',
                shiftKey: false,
                ctrlKey: false,
                metaKey: false,
                altKey: false,
                target: makePromptTarget(),
            };
            fireKeyDown(enterEvtMentionMenu);
            assert.equal(enterEvtMentionMenu.shiftKey, false, 'Enter with [data-mention-menu] in DOM should not set shiftKey');
            mentionMenuInDom = false;

            // 4. Enter on a single-line <input> (e.g. sidebar rename or search) -> leaves shiftKey = false
            const inputHost = {
                tagName: 'INPUT',
                getAttribute: (name) => name === 'type' ? 'text' : null,
                closest: () => inputHost,
            };
            const enterEvtInput = {
                key: 'Enter',
                shiftKey: false,
                ctrlKey: false,
                metaKey: false,
                altKey: false,
                target: inputHost,
            };
            fireKeyDown(enterEvtInput);
            assert.equal(enterEvtInput.shiftKey, false, 'Enter on <input> should not set shiftKey');

            // 5. Ctrl+Enter in 50/50 split mode -> leaves shiftKey = false so hardware keyboard can still submit
            const ctrlEnterEvt = {
                key: 'Enter',
                shiftKey: false,
                ctrlKey: true,
                metaKey: false,
                altKey: false,
                target: makePromptTarget(),
            };
            fireKeyDown(ctrlEnterEvt);
            assert.equal(ctrlEnterEvt.shiftKey, false, 'Ctrl+Enter should not set shiftKey');

            // 6. Plain Enter on desktop (non-Android, not unfolded 50/50 mode) -> leaves shiftKey = false
            isUnfoldedViewport = false;
            userAgentStr = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
            const desktopSandbox = {
                ...sandbox,
                navigator: { userAgent: userAgentStr, maxTouchPoints: 0 },
            };
            docListeners['keydown'] = [];
            vm.runInNewContext(buildPreInitScript(), desktopSandbox);
            const desktopEnterEvt = {
                key: 'Enter',
                shiftKey: false,
                ctrlKey: false,
                metaKey: false,
                altKey: false,
                target: makePromptTarget(),
            };
            fireKeyDown(desktopEnterEvt);
            assert.equal(desktopEnterEvt.shiftKey, false, 'Plain Enter on desktop should remain untouched');
        });

        await t.test('Injected tools script adds a collapsible Customize menu below Plugins', () => {
            const vm = require('node:vm');
            const { INJECTED_UI_STYLES, buildInjectedScript } = require('../proxy/lib/ui-injection');

            // Verify CSS does not hide .agy-injected-tools-group on narrow folded phone layouts
            assert.ok(
                !INJECTED_UI_STYLES.includes(':root:not(.agy-unfolded) .agy-injected-tools-group'),
                'INJECTED_UI_STYLES should not hide .agy-injected-tools-group on phone layout'
            );
            assert.ok(
                INJECTED_UI_STYLES.includes(':root:not(.agy-unfolded) .agy-injected-btn-ide'),
                'INJECTED_UI_STYLES should still hide IDE button on narrow folded phone layout'
            );

            // Simulate phone layout DOM (MOBILE_HOME_VIEW: [data-testid="sidebar-navigation-items"] with no [role="navigation"][aria-label="Sidebar"])
            const navChildren = [];
            const mobileNavContainer = {
                id: '',
                className: 'flex flex-col gap-1.5 px-2',
                classList: { contains: (cls) => cls === 'flex-col' },
                children: navChildren,
                getAttribute: (name) => name === 'data-testid' ? 'sidebar-navigation-items' : null,
                querySelectorAll: () => navChildren.filter((el) => el.tagName === 'A' || el.tagName === 'BUTTON'),
                insertBefore: (newNode, refNode) => {
                    const existingIdx = navChildren.indexOf(newNode);
                    if (existingIdx !== -1) navChildren.splice(existingIdx, 1);
                    newNode.parentElement = mobileNavContainer;
                    newNode.parentNode = mobileNavContainer;
                    const idx = navChildren.indexOf(refNode);
                    if (idx === -1) {
                        navChildren.push(newNode);
                    } else {
                        navChildren.splice(idx, 0, newNode);
                    }
                    syncSiblings();
                },
                appendChild: (newNode) => {
                    const existingIdx = navChildren.indexOf(newNode);
                    if (existingIdx !== -1) navChildren.splice(existingIdx, 1);
                    newNode.parentElement = mobileNavContainer;
                    newNode.parentNode = mobileNavContainer;
                    navChildren.push(newNode);
                    syncSiblings();
                },
            };

            function syncSiblings() {
                for (let i = 0; i < navChildren.length; i++) {
                    navChildren[i].previousElementSibling = i > 0 ? navChildren[i - 1] : null;
                    navChildren[i].nextSibling = i < navChildren.length - 1 ? navChildren[i + 1] : null;
                }
            }

            const historyBtn = {
                tagName: 'A',
                textContent: 'historyConversation History',
                parentElement: mobileNavContainer,
                parentNode: mobileNavContainer,
                getAttribute: (name) => {
                    if (name === 'href') return '/history';
                    if (name === 'data-testid') return 'history-button';
                    if (name === 'aria-label') return 'Conversation History';
                    return null;
                },
                closest: () => null,
            };

            const pluginsBtn = {
                tagName: 'A',
                textContent: 'extensionPlugins',
                parentElement: mobileNavContainer,
                parentNode: mobileNavContainer,
                getAttribute: (name) => {
                    if (name === 'href') return '/customizations';
                    if (name === 'aria-label') return 'Plugins';
                    return null;
                },
                closest: () => null,
            };

            navChildren.push(historyBtn, pluginsBtn);
            syncSiblings();

            let createdToolsEl = null;
            const customizeToggle = {
                attributes: { 'aria-expanded': 'false' },
                listeners: {},
                getAttribute(name) { return this.attributes[name] ?? null; },
                setAttribute(name, value) { this.attributes[name] = value; },
                addEventListener(name, listener) { this.listeners[name] = listener; },
            };
            const customizePanel = { hidden: true };
            const sandbox = {
                document: {
                    readyState: 'complete',
                    head: { appendChild: () => {} },
                    body: {},
                    addEventListener: () => {},
                    getElementById: (id) => {
                        if (id === 'agy-injected-tools-group' && createdToolsEl && navChildren.includes(createdToolsEl)) {
                            return createdToolsEl;
                        }
                        return null;
                    },
                    querySelector: (sel) => {
                        if (sel.includes('[data-testid="sidebar-navigation-items"]')) {
                            return mobileNavContainer;
                        }
                        return null;
                    },
                    querySelectorAll: (sel) => {
                        if (sel.includes("link[rel*='icon']")) return [];
                        return [];
                    },
                    createElement: (tag) => {
                        const el = {
                            tagName: tag.toUpperCase(),
                            id: '',
                            className: '',
                            innerHTML: '',
                            rel: '',
                            type: '',
                            href: '',
                            setAttribute: () => {},
                            getAttribute: () => null,
                            querySelector: (selector) => {
                                if (selector === '.agy-customize-toggle') return customizeToggle;
                                if (selector === '.agy-customize-items') return customizePanel;
                                return null;
                            },
                        };
                        if (tag.toLowerCase() === 'div') {
                            createdToolsEl = el;
                        }
                        return el;
                    },
                },
                MutationObserver: function() {
                    return { observe: () => {} };
                },
            };

            vm.runInNewContext(buildInjectedScript(), sandbox);

            assert.ok(createdToolsEl, 'Should create #agy-injected-tools-group in phone layout');
            assert.equal(createdToolsEl.id, 'agy-injected-tools-group');
            assert.ok(createdToolsEl.innerHTML.includes('Customize'), 'Should label the collapsible group Customize');
            assert.ok(createdToolsEl.innerHTML.includes('Sidecar Manager'), 'Should include Sidecar Manager button');
            assert.ok(createdToolsEl.innerHTML.includes('Custom Models'), 'Should include Custom Models button');
            assert.ok(createdToolsEl.innerHTML.includes('aria-expanded="false"'), 'Customize should start collapsed');
            assert.ok(createdToolsEl.innerHTML.includes('agy-customize-items'), 'Customize should group its links in a collapsible panel');
            assert.equal(
                navChildren.indexOf(createdToolsEl),
                navChildren.indexOf(pluginsBtn) + 1,
                'Should insert the Customize menu directly below Plugins in phone layout'
            );
            customizeToggle.listeners.click();
            assert.equal(customizeToggle.attributes['aria-expanded'], 'true', 'Clicking Customize should expand the menu');
            assert.equal(customizePanel.hidden, false, 'Expanding Customize should show its links');
            customizeToggle.listeners.click();
            assert.equal(customizeToggle.attributes['aria-expanded'], 'false', 'Clicking Customize again should collapse the menu');
            assert.equal(customizePanel.hidden, true, 'Collapsing Customize should hide its links');
        });

        await t.test('syncSidebarWidth sets --sidebar-width on documentElement, root, and top header container', () => {
            const vm = require('node:vm');
            const { buildPreInitScript } = require('../proxy/lib/ui-injection');

            function makeStyleRecorder() {
                const props = {};
                return {
                    props,
                    setProperty: (k, v) => { props[k] = v; },
                    removeProperty: (k) => { delete props[k]; },
                };
            }

            const docElStyle = makeStyleRecorder();
            const rootStyle = makeStyleRecorder();
            const topHeaderStyle = makeStyleRecorder();
            const sidebarParentStyle = makeStyleRecorder();

            const sidebarPane = {
                getBoundingClientRect: () => ({ width: 400 }),
                closest: () => null,
            };
            const sidebarParent = {
                style: sidebarParentStyle,
                closest: () => sidebarPane,
            };
            const sidebar = {
                parentElement: sidebarParent,
            };
            const topHeader = { style: topHeaderStyle };
            const rootEl = { style: rootStyle };
            let sidebarClosed = false;
            const winListeners = {};

            let storedSidebarWidth = '380';
            let removedSidebarWidth = false;

            const sandbox = {
                window: {
                    innerWidth: 840,
                    innerHeight: 900,
                    matchMedia: () => ({ matches: true }),
                    addEventListener: (type, fn) => {
                        if (!winListeners[type]) winListeners[type] = [];
                        winListeners[type].push(fn);
                    },
                    localStorage: {
                        getItem: (k) => k === 'sidebarWidth' ? storedSidebarWidth : null,
                        removeItem: (k) => {
                            if (k === 'sidebarWidth') {
                                removedSidebarWidth = true;
                                storedSidebarWidth = null;
                            }
                        }
                    },
                },
                navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 },
                document: {
                    readyState: 'complete',
                    title: 'Antigravity',
                    body: { querySelectorAll: () => [], appendChild: () => {} },
                    documentElement: {
                        style: docElStyle,
                        classList: { toggle: () => {}, contains: () => true },
                        appendChild: () => {},
                    },
                    addEventListener: () => {},
                    getElementById: (id) => id === 'root' ? rootEl : null,
                    querySelector: (sel) => {
                        if (sel === '[role="navigation"][aria-label="Sidebar"]') return sidebar;
                        if (sel === 'div.absolute.left-0.top-0') return topHeader;
                        if (sel === '[data-testid="sidebar-toggle"][aria-expanded="false"]') return sidebarClosed ? {} : null;
                        return null;
                    },
                    querySelectorAll: () => [],
                    createElement: () => ({
                        style: {},
                        getBoundingClientRect: () => ({ height: 0 }),
                        remove: () => {},
                    }),
                },
                HTMLElement: function() {},
                Document: function() {},
                HTMLDocument: function() {},
                Object,
                String,
                Number,
                Math,
                setTimeout,
            };

            vm.runInNewContext(buildPreInitScript(), sandbox);

            assert.equal(removedSidebarWidth, true, 'Should clear non-260px sidebarWidth from localStorage in unfolded mode');
            assert.equal(docElStyle.props['--sidebar-width'], '260px');
            assert.equal(rootStyle.props['--sidebar-width'], '260px');
            assert.equal(topHeaderStyle.props['--sidebar-width'], '260px');

            // When sidebar is explicitly collapsed, --sidebar-width should be cleared
            sidebarClosed = true;
            for (const fn of winListeners['resize'] || []) {
                fn();
            }
            assert.equal(docElStyle.props['--sidebar-width'], undefined);
            assert.equal(rootStyle.props['--sidebar-width'], undefined);
            assert.equal(topHeaderStyle.props['--sidebar-width'], undefined);
        });
    } finally {
        proxyProc.kill('SIGTERM');
        await new Promise((resolve) => mockAgyServer.close(resolve));
        fs.rmSync(bootstrapDir, { recursive: true, force: true });
    }
});


