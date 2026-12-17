// From the repository root, with Node 22 or later:
// npm install --prefix grocery_management/tests --no-save --package-lock=false playwright@1.66.0
// grocery_management/tests/node_modules/.bin/playwright install chromium
// node --test grocery_management/tests/browser-flows.test.mjs
// Set CHROME_BIN to use a system Chromium instead of Playwright's Chromium.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import test from 'node:test';
import { chromium } from 'playwright';

const appPath = '/family_trips/grocery_management/';
const appRoot = new URL('../', import.meta.url);
const html = await readFile(new URL('index.html', appRoot), 'utf8');
const supermarket = 'grocery_shopping_list';
const listDirectory = `grocery_list_groups/${supermarket}/lists`;
const produce = `${listDirectory}/list-produce/items`;
const fixture = {
  [supermarket]: {
    bread: { name: 'לחם', quantity: '1', createdAt: 10 },
    eggs: { name: 'ביצים', quantity: '2', checked: true, createdAt: 15 },
  },
  [listDirectory]: { 'list-produce': { name: 'ירקנייה', createdAt: 1 } },
  [produce]: { cucumber: { name: 'מלפפונים', quantity: '2', createdAt: 10 } },
  grocery_product_catalog: {
    apple: { name: 'תפוחים', category: 'פירות' },
    bread: { name: 'לחם', category: 'מאפים' },
  },
};

// Replace the hosted Firebase boundary only. The HTML, browser events, DOM and
// clipboard are real. No request can reach an account or a Firestore project.
const modules = {
  'firebase-app.js': `
    export const initializeApp = (options, name) => {
      (window.__fixtureFirebaseCalls ??= []).push(['app', options.projectId, name]);
      return { options, name };
    };
    export const deleteApp = async () => {};
  `,
  'firebase-auth.js': `
    export const initializeAuth = (app, setup) => {
      (window.__fixtureFirebaseCalls ??= []).push(['auth', app.name,
        setup.persistence[0] === browserLocalPersistence && setup.persistence[1] === indexedDBLocalPersistence,
        setup.popupRedirectResolver === browserPopupRedirectResolver]);
      return { listeners: new Set(), useDeviceLanguage() {} };
    };
    export const browserLocalPersistence = {}, indexedDBLocalPersistence = {}, browserPopupRedirectResolver = {};
    export class GoogleAuthProvider { setCustomParameters() {} }
    const user = { uid: 'fixture', displayName: 'Fixture user', email: 'fixture@example.test', emailVerified: true, providerData: [{ providerId: 'google.com' }] };
    const key = 'fixture-signed-in';
    const current = () => sessionStorage.getItem(key) ? user : null;
    export function onAuthStateChanged(auth, callback) {
      auth.listeners.add(callback);
      queueMicrotask(() => { if (auth.listeners.has(callback)) callback(current()); });
      return () => auth.listeners.delete(callback);
    }
    export async function signInWithPopup(auth) {
      sessionStorage.setItem(key, 'yes');
      for (const callback of auth.listeners) callback(current());
    }
    export async function signOut(auth) {
      sessionStorage.removeItem(key);
      for (const callback of auth.listeners) callback(current());
    }
  `,
  'firebase-firestore.js': `
    export const getFirestore = app => {
      (window.__fixtureFirebaseCalls ??= []).push(['db', app.name]);
      return { app };
    };
    export const collection = (root, ...parts) => ({ path: [root.path, ...parts].filter(Boolean).join('/') });
    export const doc = collection;
    const data = ${JSON.stringify(fixture)};
    const listeners = new Map();
    const wrap = (id, value) => ({ id, data: () => structuredClone(value) });
    const snapshot = (path, changes) => ({
      metadata: { fromCache: false },
      docChanges: () => changes,
      forEach: callback => Object.entries(data[path] || {}).forEach(([id, value]) => callback(wrap(id, value))),
    });
    export function onSnapshot(ref, options, callback) {
      const { path } = ref;
      (window.__fixtureReads ??= []).push(path);
      if (!listeners.has(path)) listeners.set(path, new Set());
      const active = listeners.get(path);
      active.add(callback);
      queueMicrotask(() => {
        if (!active.has(callback)) return;
        if (path.startsWith('grocery_access_members/')) {
          callback({ metadata: { fromCache: false }, data: () => ({ role: 'member', access: 'edit', email: 'fixture@example.test' }) });
          return;
        }
        callback(snapshot(path, Object.entries(data[path] || {}).map(([id, value]) => ({ type: 'added', doc: wrap(id, value) }))));
      });
      return () => active.delete(callback);
    }
    function write(ref, type, patch) {
      const split = ref.path.lastIndexOf('/');
      const path = ref.path.slice(0, split), id = ref.path.slice(split + 1);
      if (!Object.hasOwn(data, path)) throw new Error('Unexpected fixture write to ' + path);
      if (type === 'removed') delete data[path][id];
      else data[path][id] = { ...data[path][id], ...patch };
      (window.__fixtureWrites ??= []).push({ path, id, type });
      const changes = [{ type, doc: wrap(id, data[path][id]) }];
      for (const callback of listeners.get(path) || []) queueMicrotask(() => callback(snapshot(path, changes)));
    }
    export const setDoc = async (ref, value) => write(ref, 'added', value);
    export const updateDoc = async (ref, value) => write(ref, 'modified', value);
    export const deleteDoc = async ref => write(ref, 'removed');
    export function writeBatch() {
      const pending = [];
      return {
        delete: ref => pending.push(() => write(ref, 'removed')),
        set: (ref, value) => pending.push(() => {
          const split = ref.path.lastIndexOf('/');
          const exists = Object.hasOwn(data[ref.path.slice(0, split)] || {}, ref.path.slice(split + 1));
          write(ref, exists ? 'modified' : 'added', value);
        }),
        commit: async () => pending.forEach(apply => apply()),
      };
    }
    export const runTransaction = async () => { throw new Error('Unexpected fixture transaction'); };
  `,
};

const row = (page, name) => page.locator('.shopping-row').filter({ hasText: name });
const tab = (page, name) => page.locator('#shoppingListTabs').getByRole('tab', { name: new RegExp(`^${name},`) });
const signedOut = page => page.getByRole('heading', { name: 'כניסה לרשימת הקניות', exact: true });

async function copyList(page, expected) {
  await page.evaluate(() => navigator.clipboard.writeText('fixture: waiting for Share'));
  await page.locator('#shareShoppingListBtn').click();
  await page.waitForFunction(async expected => await navigator.clipboard.readText() === expected, expected);
}

function reportFunctionCoverage(t, scripts, label) {
  const functions = new Map();
  for (const script of scripts) {
    for (const { functionName, ranges: [extent] } of script.functions) {
      if (extent.startOffset === 0 && extent.endOffset === script.source.length && !functionName) continue;
      const key = `${extent.startOffset}:${extent.endOffset}`;
      functions.set(key, functions.get(key) || extent.count > 0);
    }
  }
  assert.ok(functions.size, 'Coverage must include app functions');
  const covered = [...functions.values()].filter(Boolean).length;
  t.diagnostic(`${label}: ${covered}/${functions.size} V8-reported function ranges executed (${(100 * covered / functions.size).toFixed(1)}%). Not line or whole-app coverage.`);
}

function reportCoverage(t, coverage, pageUrl) {
  // Combine V8 counts across page loads. Match the inline module by source as
  // well as URL, and include only local application modules (not Firebase or mocks).
  const inlineModule = html.match(/<script type="module">([^]*?)<\/script>/)?.[1];
  const scripts = coverage.filter(entry => entry.url === pageUrl && entry.source === inlineModule);
  assert.ok(scripts.length, 'Coverage must include the app inline module');
  reportFunctionCoverage(t, scripts, 'Inline app module');
  const localModulePrefix = new URL('src/', pageUrl).href;
  const modules = new Map();
  for (const script of coverage) {
    if (!script.url.startsWith(localModulePrefix) || !script.source) continue;
    const path = script.url.slice(localModulePrefix.length);
    if (!modules.has(path)) modules.set(path, []);
    modules.get(path).push(script);
  }
  for (const [name, entries] of [...modules].sort()) reportFunctionCoverage(t, entries, `src/${name}`);
}

test('grocery browser flows on synthetic data', { timeout: 30_000 }, async t => {
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && pathname === '/family_trips/shared/firebase-client.js') {
      const shared = readFileSync(new URL('../../shared/firebase-client.js', import.meta.url));
      return res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(shared);
    }
    const relative = pathname.slice(appPath.length);
    if (pathname === appPath) return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
    if (pathname.startsWith(appPath) && /^(?:src\/)?[\w/-]+\.(?:m?js|css)$/.test(relative)) {
      try {
        const asset = await readFile(new URL(relative, appRoot));
        return res.writeHead(200, { 'Content-Type': relative.endsWith('.css') ? 'text/css' : 'text/javascript' }).end(asset);
      } catch (err) {
        if (err.code !== 'ENOENT') return res.writeHead(500).end();
      }
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const pageUrl = origin + appPath;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, locale: 'he-IL', reducedMotion: 'reduce',
    serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'],
  });
  await context.addInitScript(() => localStorage.setItem('grocery_custom_firebase_config', JSON.stringify({
    apiKey: 'A_FAKE_CLIENT_KEY_FOR_LOCAL_TEST_ONLY', authDomain: 'fixture-project.firebaseapp.com', projectId: 'fixture-project', appId: '1:123456:web:abc123',
  })));
  await context.route('**/*', route => {
    const { origin: requestOrigin, hostname, pathname } = new URL(route.request().url());
    if (requestOrigin === origin && route.request().method() === 'GET') return route.continue();
    if (hostname === 'www.gstatic.com' && pathname.startsWith('/firebasejs/')) {
      const body = modules[pathname.split('/').at(-1)];
      if (body) return route.fulfill({ body, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const coverage = [];
  const startCoverage = () => page.coverage.startJSCoverage({ resetOnNavigation: false });
  // Save executed ranges before a reload discards the current JS context.
  async function reloadWithCoverage() {
    coverage.push(...await page.coverage.stopJSCoverage());
    await startCoverage();
    await page.reload();
  }
  await startCoverage();
  await page.goto(pageUrl);

  await t.test('loads the grocery stylesheet from the Pages subpath', async () => {
    const styles = await page.evaluate(url => {
      const sheet = [...document.styleSheets].find(candidate => candidate.href === url);
      return {
        rules: sheet?.cssRules.length ?? 0,
        accent: getComputedStyle(document.documentElement).getPropertyValue('--emerald-accent').trim(),
        direction: getComputedStyle(document.documentElement).direction,
      };
    }, new URL('src/grocery.css', pageUrl).href);
    assert.ok(styles.rules > 0);
    assert.ok(styles.accent);
    assert.equal(styles.direction, 'rtl');
  });

  await t.test('signed-out visitors see the sign-in gate before any household reads', async () => {
    await signedOut(page).waitFor();
    assert.equal(await page.locator('.shopping-row').count(), 0);
    assert.equal(await page.locator('#shareShoppingListBtn').isVisible(), false);
    assert.equal(await page.evaluate(() => window.__fixtureReads), undefined);
    assert.deepEqual(await page.evaluate(() => window.__fixtureFirebaseCalls), [
      ['app', 'fixture-project', 'groceryApp_fixture-project'], ['auth', 'groceryApp_fixture-project', true, true],
    ]);
  });
  await t.test('sign-in opens Supermarket and Share skips checked items', async () => {
    await page.locator('#familyConnectionBtn').click();
    await row(page, 'לחם').waitFor();
    assert.equal(await tab(page, 'סופר').getAttribute('aria-selected'), 'true');
    assert.deepEqual(await page.evaluate(() => window.__fixtureFirebaseCalls), [
      ['app', 'fixture-project', 'groceryApp_fixture-project'], ['auth', 'groceryApp_fixture-project', true, true],
      ['db', 'groceryApp_fixture-project'],
    ]);
    assert.equal(await row(page, 'ביצים').getByRole('checkbox').isChecked(), true);
    await copyList(page, '1 לחם');
  });
  await t.test('the second list has its own rows, clipboard text and mutations', async () => {
    await tab(page, 'ירקנייה').click();
    await row(page, 'מלפפונים').waitFor();
    assert.equal(await row(page, 'לחם').count(), 0);
    await copyList(page, '2 מלפפונים');
    await page.locator('#openAddShoppingItemBtn').click();
    await page.locator('#itemNameInput').fill('גזר');
    await page.locator('#shoppingFormSubmitBtn').click();
    await row(page, 'גזר').waitFor();
    const carrot = await row(page, 'גזר').getAttribute('data-id');
    await copyList(page, '2 מלפפונים\n1 גזר');
    const carrotRow = row(page, 'גזר');
    await carrotRow.getByRole('button', { name: 'הקטן כמות' }).click();
    await copyList(page, '2 מלפפונים\n1 גזר');
    await carrotRow.getByRole('button', { name: 'הגדל כמות' }).click();
    await copyList(page, '2 מלפפונים\n2 גזר');
    await carrotRow.getByRole('checkbox').check();
    await copyList(page, '2 מלפפונים');
    await page.locator('#clearPurchasedBtn').click();
    await page.locator('#confirmDeleteYesBtn').click();
    await row(page, 'גזר').waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(() => window.__fixtureWrites), [
      { path: produce, id: carrot, type: 'added' },
      { path: produce, id: carrot, type: 'modified' }, // Quantity increments once; minus at 1 is a no-op.
      { path: produce, id: carrot, type: 'modified' }, // Marking the item purchased.
      { path: produce, id: carrot, type: 'removed' },
    ]);
    await tab(page, 'סופר').click();
    await row(page, 'ביצים').waitFor();
    assert.equal(await row(page, 'ביצים').getByRole('checkbox').isChecked(), true);
  });
  await t.test('mobile shopping layout fits and supports tap-to-edit and swipe-to-delete', async () => {
    const longName = 'דגני בוקר מלאים עם שיבולת שועל וקקאו';
    const longQuantity = '1234567890 ק״ג';
    const longNote = 'אריזה משפחתית';
    const longRow = row(page, longName);
    const cdp = await context.newCDPSession(page);
    const root = page.locator('html');
    const shopping = page.getByRole('tab', { name: 'רשימות קניות', exact: true });
    const catalog = page.getByRole('tab', { name: 'קטלוג מוצרים', exact: true });
    const layout = () => page.evaluate(() => {
      const rect = node => node.getBoundingClientRect().toJSON();
      const text = selector => {
        const node = document.querySelector(selector);
        const range = new Range();
        range.selectNodeContents(node);
        return { box: rect(node), glyphs: rect(range), lines: new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size };
      };
      const box = selector => rect(document.querySelector(selector));
      const targets = [...document.querySelectorAll('.nav-tab-btn, #openSettingsDrawerBtn, #shareShoppingListBtn, #clearPurchasedBtn')]
        .map(rect).filter(({ width }) => width > 0);
      return {
        width: window.innerWidth, documentWidth: document.documentElement.scrollWidth, targets,
        title: text('#activeShoppingListTitle'), count: text('#shoppingCountBadge'),
        shopping: text('#navTabShoppingBtn > span'), catalog: text('#navTabCatalogBtn > span'),
        shoppingIcon: box('#navTabShoppingBtn > svg'), catalogIcon: box('#navTabCatalogBtn > svg'),
        settings: box('#openSettingsDrawerBtn'), share: box('#shareShoppingListBtn'),
        nav: box('.bottom-nav'), add: box('#openAddShoppingItemBtn'),
        rowControls: [...document.querySelectorAll('.shopping-row')].map(row => {
          const controls = [...row.querySelectorAll('.checkbox-touch-box, .row-qty-btn, .row-text-wrap')].map(rect);
          const name = row.querySelector('.row-text-wrap');
          const quantity = row.querySelector('.row-qty-val');
          const singleLine = node => {
            const range = new Range();
            range.selectNodeContents(node);
            return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size;
          };
          return {
            box: rect(row), controls, deleteAction: rect(row.querySelector('.row-delete-action')),
            buttonFaces: [...row.querySelectorAll('.row-qty-btn > span')].map(rect), stepper: rect(row.querySelector('.row-qty-stepper')), name: rect(name), quantity: rect(quantity),
            nameLines: singleLine(name.querySelector('.row-item-name')),
            noteLines: singleLine(name.querySelector('.row-item-note')), nameWidth: name.clientWidth, nameScroll: name.scrollWidth,
            quantityWidth: quantity.clientWidth, quantityScroll: quantity.scrollWidth,
            twoDigitsFit: (() => {
              const value = quantity.textContent;
              quantity.textContent = '12';
              const fits = quantity.scrollWidth <= quantity.clientWidth + 1;
              quantity.textContent = value;
              return fits;
            })(),
          };
        }),
        labelSize: parseFloat(getComputedStyle(document.querySelector('#navTabShoppingBtn')).fontSize),
      };
    });
    const oneLine = ({ box, glyphs, lines }, viewportWidth) => {
      assert.equal(lines, 1);
      assert.ok(glyphs.left >= box.left - 1 && glyphs.right <= box.right + 1, 'the complete label fits its control');
      assert.ok(glyphs.left >= 2 && glyphs.right <= viewportWidth - 2, 'the complete label is on screen');
    };
    const sameRow = (a, b) => assert.ok(a.top < b.bottom && b.top < a.bottom, 'controls share one row');
    try {
      const eggs = row(page, 'ביצים').getByRole('checkbox');
      await eggs.uncheck(); // Match the reported layout: no checked items.
      await page.locator('#clearPurchasedBtn').waitFor({ state: 'hidden' });
      await page.locator('#openAddShoppingItemBtn').click();
      await page.locator('#itemNameInput').fill(longName);
      await page.locator('#itemQtyInput').fill(longQuantity);
      await page.locator('#itemNoteInput').fill(longNote);
      await page.locator('#shoppingFormSubmitBtn').click();
      await longRow.waitFor();
      let standardLabelSize;
      for (const [width, font, theme] of [[390, 16, 'light'], [320, 16, 'light'], [320, 32, 'dark']]) {
        await page.setViewportSize({ width, height: 800 });
        await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: true });
        // A larger root font reproduces a user-set default size for these rem-based controls.
        await page.evaluate(({ font, theme }) => {
          const html = document.documentElement;
          html.style.fontSize = `${font}px`;
          html.dataset.theme = theme;
        }, { font, theme });
        await page.waitForFunction(font => parseFloat(getComputedStyle(document.documentElement).fontSize) === font, font);
        const geom = await layout();
        assert.equal(geom.width, width);
        assert.equal(geom.documentWidth, width);
        assert.ok(geom.targets.every(({ height, width }) => height >= 44 && width >= 44));
        for (const { box, controls, deleteAction, buttonFaces, stepper, name, quantity, nameLines, noteLines } of geom.rowControls) {
          assert.equal(controls.length, 4);
          assert.ok(stepper.width <= (font === 16 ? 83 : 101), 'stepper leaves room for the item name');
          assert.ok(deleteAction.right <= box.left + 1, 'delete is offscreen until the row is swiped');
          for (const face of buttonFaces) assert.ok(Math.abs(face.width * 2 - quantity.width) < 1);
          for (const [index, control] of controls.entries()) {
            const minimumWidth = index === 1 || index === 2 ? 32 : 44;
            assert.ok(control.width >= minimumWidth && control.height >= 44, 'each row control retains its intended tap target');
            assert.ok(control.left >= box.left && control.right <= box.right, 'row control stays on the card');
            sameRow(controls[0], control);
          }
          assert.ok(name.width > 0 && quantity.width > 0);
          sameRow(controls[0], name);
          sameRow(controls[0], quantity);
          assert.equal(nameLines, 1);
          assert.ok(noteLines <= 1);
        }
        const [short, , long] = geom.rowControls;
        assert.ok(short.quantityScroll <= short.quantityWidth + 1, 'one-digit quantities fit');
        assert.ok(short.twoDigitsFit, 'two-digit quantities fit even with enlarged text');
        if (font === 16) assert.ok(short.nameScroll <= short.nameWidth + 1, 'a short name fits at standard size');
        assert.ok(long.nameScroll > long.nameWidth && long.quantityScroll > long.quantityWidth, 'long text truncates rather than wrapping');
        assert.ok(geom.add.bottom <= geom.nav.top, 'navigation does not cover Add');
        for (const label of [geom.title, geom.count, geom.shopping, geom.catalog]) oneLine(label, width);
        sameRow(geom.title.glyphs, geom.settings);
        if (font === 16) {
          standardLabelSize = geom.labelSize;
          sameRow(geom.title.glyphs, geom.share);
          sameRow(geom.shopping.glyphs, geom.shoppingIcon);
          sameRow(geom.catalog.glyphs, geom.catalogIcon);
        } else {
          assert.ok(geom.labelSize >= standardLabelSize * 1.95, 'browser font preference is honored');
          await eggs.check();
          await page.locator('#clearPurchasedBtn').waitFor();
          const checked = await layout();
          assert.equal(checked.documentWidth, width);
          oneLine(checked.title, width);
          assert.ok(checked.targets.every(({ height, width }) => height >= 44 && width >= 44));
          assert.ok(checked.title.glyphs.right <= checked.settings.left + 1);
          sameRow(checked.title.glyphs, checked.settings);
        }
        if (process.env.GROCERY_TEST_SCREENSHOTS) {
          await page.locator('#saveToast:popover-open').waitFor({ state: 'hidden' });
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForFunction(() => window.scrollY === 0);
          await page.screenshot({path: `${process.env.GROCERY_TEST_SCREENSHOTS}/grocery-mobile-${width}-${theme}.png`, animations: 'disabled'});
        }
      }
      const edit = longRow.getByRole('button', { name: /^ערוך שורה:/ });
      const remove = longRow.getByRole('button', { name: /^מחק שורה:/ });
      const form = page.locator('#shoppingFormModal');
      const tap = async locator => {
        const box = await locator.boundingBox();
        const x = Math.round(box.x + box.width / 2);
        const y = Math.round(box.y + box.height / 2);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      const bread = row(page, 'לחם');
      const quantity = bread.locator('.row-qty-val');
      await bread.scrollIntoViewIfNeeded();
      await tap(bread.getByRole('button', { name: 'הגדל כמות' }));
      await quantity.getByText('2', { exact: true }).waitFor();
      await tap(bread.getByRole('button', { name: 'הקטן כמות' }));
      await quantity.getByText('1', { exact: true }).waitFor();
      assert.ok(!await form.isVisible(), 'quantity taps do not open Edit');
      const writesBeforeEdit = await page.evaluate(() => window.__fixtureWrites.length);
      await edit.scrollIntoViewIfNeeded();
      await tap(edit);
      await form.waitFor();
      assert.equal(await page.locator('#itemNameInput').inputValue(), longName);
      assert.equal(await page.locator('#itemQtyInput').inputValue(), longQuantity);
      assert.equal(await page.locator('#itemNoteInput').inputValue(), longNote);
      await page.locator('#closeShoppingFormBtn').click();
      assert.equal(await page.evaluate(() => window.__fixtureWrites.length), writesBeforeEdit);

      await root.evaluate(html => { html.style.removeProperty('font-size'); html.dataset.theme = 'light'; });
      await eggs.uncheck();
      await page.locator('#clearPurchasedBtn').waitFor({ state: 'hidden' });
      const writesBeforeDelete = await page.evaluate(() => window.__fixtureWrites.length);
      const cardHandle = await longRow.elementHandle();
      const waitForReveal = () => page.waitForFunction(el => el.scrollLeft <= el.clientWidth - el.scrollWidth + 2, cardHandle);
      await edit.focus();
      await page.keyboard.press('Tab');
      assert.equal(await remove.evaluate(el => el === document.activeElement), true, 'Delete can be reached without a swipe');
      await waitForReveal();
      await page.keyboard.press('Escape');
      await page.waitForFunction(el => Math.abs(el.scrollLeft) < 2, cardHandle);
      await edit.blur();
      await longRow.scrollIntoViewIfNeeded();
      const card = await longRow.boundingBox();
      const y = Math.round(card.y + card.height / 2);
      const x = Math.round(card.x + 30);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let dx = 10; dx <= 120; dx += 10) {
        await page.evaluate(() => new Promise(requestAnimationFrame));
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await waitForReveal();
      assert.ok(!await form.isVisible(), 'swipe does not open Edit');
      assert.equal(await page.evaluate(() => window.__fixtureWrites.length), writesBeforeDelete, 'swipe only reveals Delete');
      if (process.env.GROCERY_TEST_SCREENSHOTS) {
        await page.locator('#saveToast:popover-open').waitFor({ state: 'hidden' });
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({path: `${process.env.GROCERY_TEST_SCREENSHOTS}/grocery-mobile-320-swipe.png`, animations: 'disabled'});
      }
      await tap(remove);
      await page.locator('#confirmDeleteYesBtn').waitFor();
      assert.equal(await page.evaluate(() => window.__fixtureWrites.length), writesBeforeDelete, 'Delete still requires confirmation');
      await page.locator('#confirmDeleteYesBtn').click();
      await longRow.waitFor({ state: 'detached' });
      await cardHandle.dispose();
      await eggs.check();
      await catalog.click();
      assert.equal(await catalog.getAttribute('aria-selected'), 'true');
      const catalogLayout = await layout();
      oneLine(catalogLayout.catalog, 320);
      oneLine(catalogLayout.shopping, 320);
      await shopping.click();
      assert.equal(await shopping.getAttribute('aria-selected'), 'true');
      await row(page, 'לחם').waitFor();
    } finally {
      await cdp.send('Emulation.clearDeviceMetricsOverride');
      await cdp.detach();
      await page.setViewportSize({ width: 390, height: 844 });
      await root.evaluate(html => { html.style.removeProperty('font-size'); html.dataset.theme = 'auto'; });
    }
  });
  await t.test('catalog keeps category controls and adds to the selected shopping list', async () => {
    await tab(page, 'ירקנייה').click();
    await row(page, 'מלפפונים').waitFor();
    await page.locator('#navTabCatalogBtn').click();
    const card=page.locator('.category-card').filter({hasText:'פירות'});
    const product=page.locator('.catalog-product-row').filter({hasText:'תפוחים'});
    const categories=page.locator('#catalogCategorySelect');
    const search=page.locator('#catalogFilterInput');
    assert.match(await categories.locator('option').allTextContents().then(items=>items.join(' ')),/פירות \(1\)/);
    await card.locator('summary').click();
    await product.waitFor({state:'hidden'});
    await categories.selectOption('פירות');
    await product.waitFor();
    assert.equal(await page.locator('.catalog-product-row').count(),1);
    await search.fill('לא קיים');
    await page.getByText('לא נמצאו מוצרים בקטלוג התואמים לסינון שנבחר.').waitFor();
    await search.fill('תפוחים');
    await product.waitFor();
    assert.equal(await product.locator('.in-cart-badge').count(),0);
    const prior=await page.evaluate(()=>window.__fixtureWrites.length);
    await product.getByRole('button',{name:/ירקנייה/}).click();
    await product.locator('.in-cart-badge').waitFor();
    assert.deepEqual(await page.evaluate(prior=>window.__fixtureWrites.slice(prior).map(({path,type})=>({path,type})),prior),[{path:produce,type:'added'}]);
    if (process.env.GROCERY_TEST_SCREENSHOT) await page.screenshot({path:process.env.GROCERY_TEST_SCREENSHOT,animations:'disabled'});
    await search.fill('');
    await categories.selectOption('__ALL__');
    await product.waitFor({state:'hidden'});
    await card.locator('summary').click();
    await product.waitFor();
    await page.locator('#navTabShoppingBtn').click();
    await row(page,'תפוחים').waitFor();
    await tab(page,'סופר').click();
    await row(page,'לחם').waitFor();
    assert.equal(await row(page,'תפוחים').count(),0);
  });
  await t.test('imports a YAML file into the synthetic catalog, not the shopping list', async () => {
    const before = await page.evaluate(() => window.__fixtureWrites.length);
    await page.locator('#navTabCatalogBtn').click();
    await page.locator('#bulkFileInput').setInputFiles({
      name: 'fixture.yaml', mimeType: 'text/yaml',
      buffer: Buffer.from('products:\n  - name: חלב\n    category: מוצרי חלב\n  - name: תפוחים\n    category: פירות טריים\n'),
    });
    await page.getByRole('heading', { name: 'הייבוא הושלם ונשמר בהצלחה', exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(before => window.__fixtureWrites.slice(before).map(({ path, type }) => [path, type]), before), [
      ['grocery_product_catalog', 'added'], ['grocery_product_catalog', 'modified'],
    ]);
    await page.locator('#bulkImportCloseBtn').click();
    await page.locator('.catalog-product-row').filter({ hasText: 'חלב' }).waitFor();
    await page.locator('#navTabShoppingBtn').click();
    await row(page, 'לחם').waitFor();
    assert.equal(await row(page, 'חלב').count(), 0);
  });
  await t.test('invalid JSON and empty imports show different dialogs and make no catalog writes', async () => {
    const before = await page.evaluate(() => window.__fixtureWrites.length);
    await page.locator('#navTabCatalogBtn').click();
    for (const [body, heading] of [
      ['{ broken JSON', 'שגיאה בקריאת הקובץ'],
      ['{"products":[null,{}," "]}', 'לא נמצאו מוצרים בקובץ'],
    ]) {
      await page.locator('#bulkFileInput').setInputFiles({
        name: 'fixture.JSON', mimeType: 'application/json', buffer: Buffer.from(body),
      });
      await page.getByRole('heading', { name: heading, exact: true }).waitFor();
      assert.equal(await page.locator('#bulkImportRetryBtn').isVisible(), false);
      if (heading === 'שגיאה בקריאת הקובץ' && process.env.GROCERY_TEST_SCREENSHOTS) {
        await page.screenshot({path:process.env.GROCERY_TEST_SCREENSHOTS+'/grocery-invalid-import.png',animations:'disabled'});
      }
      await page.locator('#bulkImportCloseBtn').click();
    }
    assert.equal(await page.evaluate(() => window.__fixtureWrites.length), before);
  });
  await t.test('the last normalized duplicate wins and overwrites the existing catalog product', async () => {
    const before = await page.evaluate(() => window.__fixtureWrites.length);
    await page.locator('#navTabCatalogBtn').click();
    await page.locator('#bulkFileInput').setInputFiles({
      name: 'fixture.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ מוצרים: [
        { שם: '  תפוחים  ', קטגוריה: 'קטגוריה קודמת' },
        { מוצר: ' לימון ', קטגוריה: '  ללא קטגוריה ' },
        { product: 'תפוחים', group: ' פרי  טרי ' },
      ] })),
    });
    await page.getByRole('heading', { name: 'הייבוא הושלם ונשמר בהצלחה', exact: true }).waitFor();
    const writes = await page.evaluate(before => window.__fixtureWrites.slice(before), before);
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[0], { path: 'grocery_product_catalog', id: 'apple', type: 'modified' });
    assert.equal(writes[1].path, 'grocery_product_catalog');
    assert.equal(writes[1].type, 'added');
    await page.locator('#bulkImportCloseBtn').click();
    await page.locator('.catalog-product-row').filter({ hasText: 'לימון' }).waitFor();
    await page.locator('.catalog-product-row').filter({ hasText: 'תפוחים' }).waitFor();
    assert.equal(await page.locator('.catalog-product-row').filter({ hasText: 'תפוחים' }).count(), 1);
    await page.locator('summary').filter({ hasText: 'פרי טרי' }).waitFor();
    assert.equal(await page.locator('summary').filter({ hasText: 'קטגוריה קודמת' }).count(), 0);
    await page.locator('#navTabShoppingBtn').click();
  });
  await t.test('edits a row in place and deletes only the selected row', async () => {
    await tab(page, 'ירקנייה').click();
    const cucumber = row(page, 'מלפפונים');
    await cucumber.waitFor();
    const element = await cucumber.elementHandle();
    assert.ok(element);
    const before = await page.evaluate(() => window.__fixtureWrites.length);
    await cucumber.getByRole('button', { name: /^ערוך שורה:/ }).click();
    await page.locator('#itemNoteInput').fill(' טרי ');
    await page.locator('#itemQtyInput').fill('');
    await page.locator('#shoppingFormSubmitBtn').click();
    await cucumber.locator('.row-item-note').getByText('טרי', { exact: true }).waitFor();
    assert.equal(await cucumber.locator('.row-qty-val').textContent(), '—');
    assert.equal(await cucumber.evaluate((current, prior) => current === prior, element), true);
    await element.dispose();
    await cucumber.getByRole('button', { name: /^מחק שורה:/ }).click();
    await page.locator('#confirmDeleteYesBtn').click();
    await cucumber.waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(before => window.__fixtureWrites.slice(before), before), [
      { path: produce, id: 'cucumber', type: 'modified' },
      { path: produce, id: 'cucumber', type: 'removed' },
    ]);
    await tab(page, 'סופר').click();
    await row(page, 'לחם').waitFor();
  });
  await t.test('theme cycles and restores the selected mode after reload', async () => {
    const toggle = page.locator('#themeToggleBtn');
    const root = page.locator('html');
    assert.equal(await root.getAttribute('data-theme'), 'auto');
    await page.locator('#openSettingsDrawerBtn').click();
    await toggle.click();
    assert.equal(await root.getAttribute('data-theme'), 'light');
    assert.equal(await toggle.getAttribute('aria-label'), 'ערכת נושא: בהיר');
    await toggle.click();
    assert.equal(await root.getAttribute('data-theme'), 'dark');
    assert.equal(await toggle.getAttribute('aria-label'), 'ערכת נושא: כהה');
    await reloadWithCoverage();
    await row(page, 'לחם').waitFor();
    assert.equal(await root.getAttribute('data-theme'), 'dark');
    await page.locator('#openSettingsDrawerBtn').click();
    await toggle.click();
    assert.equal(await root.getAttribute('data-theme'), 'auto');
    await page.locator('#closeSettingsDrawerBtn').click();
  });
  await t.test('reload defaults to Supermarket; sign-out removes household UI', async () => {
    await tab(page, 'ירקנייה').click();
    await row(page, 'מלפפונים').waitFor();
    await reloadWithCoverage();
    await row(page, 'לחם').waitFor();
    assert.equal(await tab(page, 'סופר').getAttribute('aria-selected'), 'true');
    await page.locator('#openSettingsDrawerBtn').click();
    await page.locator('#googleAuthBtn').click();
    await page.locator('#closeSettingsDrawerBtn').click();
    await signedOut(page).waitFor();
    assert.equal(await page.locator('.shopping-row').count(), 0);
  });
  assert.deepEqual(errors, []);
  coverage.push(...await page.coverage.stopJSCoverage());
  reportCoverage(t, coverage, pageUrl);
});
