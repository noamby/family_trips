// From the repository root, with Node 22 or later:
// npm install --prefix grocery_management/tests --no-save --package-lock=false playwright@1.66.0
// grocery_management/tests/node_modules/.bin/playwright install chromium
// node --test grocery_management/tests/browser-flows.test.mjs
// Set CHROME_BIN to use a system Chromium instead of Playwright's Chromium.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import test from 'node:test';
import { chromium, webkit, devices } from 'playwright';
import { exerciseUsageGuide } from './guides-browser-flow.mjs';
import { ONBOARDING_OFF_KEY } from '../src/grocery-guides.js';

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
        setup.popupRedirectResolver === undefined]);
      return { app, listeners: new Set(), get currentUser() { return current(this); }, useDeviceLanguage() {} };
    };
    export const browserLocalPersistence = {}, indexedDBLocalPersistence = {}, browserPopupRedirectResolver = {};
    export class GoogleAuthProvider { setCustomParameters() {} }
    const user = { uid: 'fixture', displayName: 'Fixture user', email: 'fixture@example.test', emailVerified: true, providerData: [{ providerId: 'google.com' }], async getIdTokenResult(){return {claims:{picture:'https://lh3.googleusercontent.com/a/PhotoFixture'}};} };
    const key = auth => auth.app.options.projectId === 'fixture-project' ? 'fixture-signed-in' : 'fixture-signed-in:' + auth.app.options.projectId;
    const current = auth => sessionStorage.getItem(key(auth)) ? user : null;
    export function onAuthStateChanged(auth, callback) {
      auth.listeners.add(callback);
      queueMicrotask(() => { if (auth.listeners.has(callback)) callback(current(auth)); });
      return () => auth.listeners.delete(callback);
    }
    export async function signInWithPopup(auth, _provider, resolver) {
      if (resolver !== browserPopupRedirectResolver) throw new Error('Missing popup resolver');
      const failure=window.__fixturePopupFailure;
      if(failure){delete window.__fixturePopupFailure;throw Object.assign(new Error('Fixture popup failed'),{code:failure});}
      sessionStorage.setItem(key(auth), 'yes');
      for (const callback of auth.listeners) callback(current(auth));
      return {user:current(auth)};
    }
    export async function signOut(auth) {
      sessionStorage.removeItem(key(auth));
      for (const callback of auth.listeners) callback(current(auth));
    }
  `,
  'firebase-firestore.js': `
    const dbs=new WeakMap();
    export const getFirestore = app => {
      if (!dbs.has(app)) { (window.__fixtureFirebaseCalls ??= []).push(['db', app.name]); dbs.set(app,{app}); }
      return dbs.get(app);
    };
    export const collection = (root, ...parts) => ({ project: root.project ?? root.app?.options.projectId, path: [root.path, ...parts].filter(Boolean).join('/') });
    export const doc = collection;
    export const where = (field, comparator, value) => ({ field, comparator, value });
    export const query = (ref, filter) => ({ ...ref, filter });
    const data = ${JSON.stringify(fixture)};
    const scenario = sessionStorage.getItem('fixture-scenario');
    const memberCollection = 'grocery_access_members';
    const memberEmail = 'fixture@example.test';
    const envelope = { role: 'shared', grantVersion: 2, listCollection: 'grocery_shopping_list' };
    const personal = (!scenario || scenario.startsWith('owner')) ? { role: 'owner', authUid: 'fixture' }
      : scenario === 'reader' ? { ...envelope, lists: { 'list-produce': 'view' } }
      : scenario === 'editor' ? { ...envelope, lists: { 'list-produce': 'write', 'list-bakery': 'view' } }
      : scenario === 'admin' ? { ...envelope, role: 'admin', lists: { 'list-produce': 'view' } }
      : scenario === 'empty' ? { ...envelope, lists: {} }
      : { role: 'member', access: 'view' };
    data[memberCollection] = { [memberEmail]: { email: memberEmail, ...personal } };
    if (scenario) {
      if (scenario !== 'owner-no-policy') data[memberCollection]['grocery-policy-v2'] = { version: 2 };
      if (scenario === 'owner') data[memberCollection]['existing@example.test'] = { email: 'existing@example.test', ...envelope, role: 'admin', lists: {} };
      data[memberCollection]['guest@example.test'] = { email: 'guest@example.test', ...envelope, lists: { 'list-produce': 'view' } };
      data['grocery_list_groups/grocery_shopping_list/lists']['list-bakery'] = { name: 'מאפייה', createdAt: 2 };
      data['grocery_list_groups/grocery_shopping_list/lists/list-bakery/items'] = { challah: { name: 'חלה', quantity: '1' } };
    }
    if (scenario === 'owner-grouping') {
      Object.assign(data.grocery_shopping_list, {
        bag: {name:'שקית',quantity:'1',createdAt:1},
        apple: {name:'תפוחים',quantity:'1',createdAt:2},
        rolls: {name:'לחמניות',quantity:'2',createdAt:12},
      });
      data.grocery_product_catalog.rolls = { name:'לחמניות',category:'מאפים' };
    }
    data['grocery_list_groups/grocery_shopping_list/grocery_profiles'] = {};
    data['grocery_sharer_photos'] = {};
    if(scenario==='owner-profile')Object.assign(data[memberCollection]['grocery-policy-v2'],{listPhotos:1,listAttribution:1,listDeletion:1});
    export const limit = max => ({max});
    export const getDocsFromServer = async ref => {
      const docs=Object.keys(dataFor(ref.project)[ref.path]||{}).slice(0,ref.filter?.max).map(id=>({ref:doc(ref,id)}));
      return {empty:docs.length===0,forEach:cb=>docs.forEach(cb)};
    };
    if(scenario==='owner-profile')data['grocery_list_groups/grocery_shopping_list/grocery_profiles']['guest@example.test']={photo:'https://lh3.googleusercontent.com/a/ProfileGuest'};
    const own = {
      grocery_access_members: { [memberEmail]: {email:memberEmail,role:'owner',authUid:'fixture'}, 'grocery-policy-v2': {version:2} },
      grocery_shopping_list: { personal:{name:'אורז אישי',quantity:'4'} },
      grocery_product_catalog: { personal:{name:'קמח אישי',category:'אפייה'},
        ...Object.fromEntries(Array.from({length:30},(_,i)=>["product-"+i,{name:"מוצר דוגמה "+(i+1),category:'מדף נוסף'}])) },
      'grocery_list_groups/grocery_shopping_list/lists': {'list-spare':{name:'קניות נוספות',createdAt:3}},
      'grocery_list_groups/grocery_shopping_list/lists/list-spare/items': {},
    };
    const invited = {
      grocery_access_members: { [memberEmail]: {email:memberEmail,...envelope,lists:{supermarket:'view'}}, 'grocery-policy-v2':{version:2} },
      grocery_shopping_list: { invited:{name:'פסטה משותפת',quantity:'1'} },
      grocery_product_catalog: { shouldNeverRead:{name:'קטלוג זר',category:'פרטי'} },
    };
    const dataFor = project => project === 'owner-workspace' ? own : project === 'invited-workspace' ? invited : data;
    const locatorKey = ref => (ref.project ?? 'fixture-project') + '::' + ref.path;
    const listeners = new Map();
    const wrap = (id, value) => ({ id, data: () => structuredClone(value) });
    const lookup = ({path,project}) => {
      const i = path.lastIndexOf('/');
      return dataFor(project)[path.slice(0, i)]?.[path.slice(i + 1)];
    };
    const snapshot = (ref, changes = []) => ({
      metadata: { fromCache: false },
      docChanges: () => changes,
      data: () => structuredClone(lookup(ref)),
      exists: () => lookup(ref) !== undefined,
      forEach: callback => Object.entries(dataFor(ref.project)[ref.path] || {}).forEach(([id, value]) => callback(wrap(id, value))),
    });
    export function onSnapshot(ref, options, callback) {
      const { path, project, filter } = ref;
      (window.__fixtureReads ??= []).push(path);
      (window.__fixtureProjectReads ??= []).push({project,path});
      const key = locatorKey(ref);
      if (!listeners.has(key)) listeners.set(key, new Set());
      const active = listeners.get(key);
      const deliver = value => callback(!filter ? value : { ...value, forEach: receive => value.forEach(row => {
        if (row.data()[filter.field] === filter.value) receive(row);
      }) });
      active.add(deliver);
      const firstSnapshot = () => {
        if (!active.has(deliver)) return;
        deliver(snapshot(ref, Object.entries(dataFor(project)[path] || {}).map(([id, value]) => ({ type: 'added', doc: wrap(id, value) }))));
      };
      if (path === 'grocery_shopping_list' && sessionStorage.getItem('fixture-hold-first-list') === 'yes') {
        window.__fixtureReleaseFirstList = firstSnapshot;
      } else if (path === 'grocery_product_catalog' && scenario === 'owner-grouping') {
        window.__fixtureReleaseCatalog = firstSnapshot;
      } else queueMicrotask(firstSnapshot);
      return () => active.delete(deliver);
    }
    function write(ref, type, patch) {
      const split = ref.path.lastIndexOf('/');
      const path = ref.path.slice(0, split), id = ref.path.slice(split + 1);
      const project = ref.project ?? 'fixture-project';
      const store = dataFor(project);
      if (!Object.hasOwn(store, path)) throw new Error('Unexpected fixture write to ' + path);
      if (type === 'removed') delete store[path][id];
      else store[path][id] = { ...store[path][id], ...patch };
      (window.__fixtureWrites ??= []).push({ path, id, type });
      (window.__fixtureProjectWrites ??= []).push({project,path,id,type});
      const changes = [{ type, doc: wrap(id, store[path][id]) }];
      for (const callback of listeners.get(locatorKey({path,project})) || []) queueMicrotask(() => callback(snapshot({path,project}, changes)));
      for (const callback of listeners.get(locatorKey(ref)) || []) queueMicrotask(() => callback(snapshot(ref)));
    }
    window.__fixtureMember = (newValue) => {
      const ref = { path: memberCollection + '/' + memberEmail };
      if (newValue) {
        delete data[memberCollection][memberEmail];
        write(ref, 'modified', { email: memberEmail, ...envelope, ...newValue });
      } else write(ref, 'removed');
    };
    export const getDocFromServer = async ref => snapshot(ref);
    export const setDoc = async (ref, value) => write(ref, 'added', value);
    export const updateDoc = async (ref, value) => {
      if (window.__fixtureFailNextWrite) { window.__fixtureFailNextWrite = false; throw new Error('Synthetic write failure'); }
      write(ref, 'modified', value);
    };
    export const deleteDoc = async ref => write(ref, 'removed');
    export function writeBatch() {
      const pending = [];
      return {
        delete: ref => pending.push(() => write(ref, 'removed')),
        set: (ref, value) => pending.push(() => {
          const split = ref.path.lastIndexOf('/');
          const exists = Object.hasOwn(dataFor(ref.project)[ref.path.slice(0, split)] || {}, ref.path.slice(split + 1));
          write(ref, exists ? 'modified' : 'added', value);
        }),
        commit: async () => {
          if (window.__fixtureFailNextBatch) { window.__fixtureFailNextBatch = false; throw Object.assign(new Error('Synthetic batch failure'),{code:'failed-precondition'}); }
          pending.forEach(apply => apply());
        },
      };
    }
    export const runTransaction = async (db, fn) => {
      const updates = [];
      const result = await fn({ get: async ref => snapshot(ref), set: (ref, value) => updates.push(() => {
        const split = ref.path.lastIndexOf('/');
        const initial = lookup(ref);
        if (initial) delete dataFor(ref.project)[ref.path.slice(0, split)][ref.path.slice(split + 1)];
        write(ref, initial ? 'modified' : 'added', value);
      }), delete: ref => updates.push(() => write(ref, 'removed')) });
      updates.forEach(apply => apply());
      return result;
    };
  `,
};

const row = (page, name) => page.locator('.shopping-row').filter({ hasText: name });
const tab = (page, name) => {
  const button=page.locator('#shoppingListTabs .grocery-open-list').filter({has:page.locator('bdi').getByText(name,{exact:true})});
  const click=button.click.bind(button);
  button.click=async (options)=>{await showOverview(page);return click(options);};
  return button;
};
async function showOverview(page){
  if(await page.locator('#groceryBackBtn').isVisible())await page.locator('#groceryBackBtn').click();
  else if(await page.locator('#tabProductCatalog:visible, #catalogSpacePage:visible').count())await goDrawer(page,'shopping',false);
}
async function goDrawer(page,area,reopen=true){
  if(!await page.locator('#settingsDrawer').isVisible())await page.locator('#openSettingsDrawerBtn').click();
  await page.locator(area==='catalog'?'#navTabCatalogBtn':'#navTabShoppingBtn').click();
  if(area==='shopping'&&reopen)await page.locator('#shoppingListTabs [aria-current=true]').first().click();
}
async function openFirst(page){await showOverview(page);await page.locator('#shoppingListTabs .grocery-open-list').first().click();}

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
  if(!functions.size){t.diagnostic(`${label}: no nested functions (top-level script).`);return;}
  const covered = [...functions.values()].filter(Boolean).length;
  t.diagnostic(`${label}: ${covered}/${functions.size} V8-reported function ranges executed (${(100 * covered / functions.size).toFixed(1)}%). Not line or whole-app coverage.`);
}

function reportCoverage(t, coverage, pageUrl) {
  // Resource query strings version the delivery URL, not the coverage source.
  const appSource=readFileSync(new URL('../src/grocery-app.js',import.meta.url),'utf8');
  const appUrl=new URL('src/grocery-app.js',pageUrl),localAppOrigin=appUrl.origin+'/';
  const scripts=coverage.filter(entry=>entry.url.startsWith(localAppOrigin)&&new URL(entry.url).pathname===appUrl.pathname&&entry.source===appSource);
  assert.ok(scripts.length,'Coverage must include the external app entry');
  const localModulePrefix = new URL('src/', pageUrl).href;
  const modules = new Map();
  for (const script of coverage) {
    if (!script.url.startsWith(localModulePrefix) || !script.source) continue;
    const path = new URL(script.url).pathname.slice(new URL(localModulePrefix).pathname.length);
    if (!modules.has(path)) modules.set(path, []);
    modules.get(path).push(script);
  }
  for (const [name, entries] of [...modules].sort()) reportFunctionCoverage(t, entries, `src/${name}`);
}

test('grocery browser flows on synthetic data', { timeout: 110_000 }, async t => {
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && pathname === '/family_trips/shared/firebase-client.js') {
      const shared = readFileSync(new URL('../../shared/firebase-client.js', import.meta.url));
      return res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(shared);
    }
    const relative = pathname.slice(appPath.length);
    if (pathname === appPath) return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
    if (relative === 'setup.html' && pathname.startsWith(appPath))
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(await readFile(new URL('setup.html', appRoot)));
    if ((relative === 'makolet-cloud-setup.sh' || /^firestore\.new-family[\w-]+\.rules\.txt$/.test(relative)) && pathname.startsWith(appPath))
      return res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(await readFile(new URL(relative, appRoot)));
    if (pathname.startsWith(appPath) && /^(?:src\/)?[\w/-]+\.(?:m?js|css|gif|png|webmanifest)$/.test(relative)) {
      try {
        const asset = await readFile(new URL(relative, appRoot));
        return res.writeHead(200, { 'Content-Type': relative.endsWith('.webmanifest') ? 'application/manifest+json' : relative.endsWith('.css') ? 'text/css' : relative.endsWith('.gif') ? 'image/gif' : relative.endsWith('.png') ? 'image/png' : 'text/javascript' }).end(asset);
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
  await context.addInitScript(key => {
    localStorage.setItem(key, '1'); // This context tests the grocery flows, not onboarding.
    localStorage.setItem('grocery_custom_firebase_config', JSON.stringify({
      apiKey: 'A_FAKE_CLIENT_KEY_FOR_LOCAL_TEST_ONLY', authDomain: 'fixture-project.firebaseapp.com', projectId: 'fixture-project', appId: '1:123456:web:abc123',
    }));
  }, ONBOARDING_OFF_KEY);
  const mockRequest = route => {
    const { origin: requestOrigin, hostname, pathname } = new URL(route.request().url());
    if (requestOrigin === origin && route.request().method() === 'GET') return route.continue();
    if(hostname==='lh3.googleusercontent.com'&&['/a/PhotoFixture','/a/ProfileGuest'].includes(pathname)) return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="20" fill="#4865bd"/></svg>'});
    if (hostname === 'www.gstatic.com' && pathname.startsWith('/firebasejs/')) {
      const body = modules[pathname.split('/').at(-1)];
      if (body) return route.fulfill({ body, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    return route.abort();
  };
  await context.route('**/*', mockRequest);
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  const errors = [];
  const coverage = [];
  page.on('pageerror', e => errors.push(e.message));
  const connections=page=>page.locator('#groceryConnectionsPage');
  const openConnections=async page=>{
    if(await connections(page).isVisible())return;
    if(!await page.locator('#settingsDrawer').isVisible())await page.locator('#openSettingsDrawerBtn').click();
    await page.locator('#manageGroceryConnectionsBtn').click();
  };
  const closeConnections=async page=>{
    await connections(page).getByRole('button',{name:'חזרה לרשימות הקניות'}).click();
    await connections(page).waitFor({state:'hidden'});
  };
  const startSignIn=page=>connections(page).getByRole('button',{name:/התחברות עם Google:/}).first().click();
  const submitSignIn=page=>page.locator('#groceryConnectionSign').getByRole('button',{name:'התחברות עם Google',exact:true}).click();
  async function scenarioPage(scenario, width = 360, holdFirstList = false, keepOverview=false) {
    const extra = await context.newPage();
    extra.setDefaultTimeout(5_000);
    extra.on('pageerror', e => errors.push(e.message));
    await extra.setViewportSize({ width, height: 780 });
    await extra.addInitScript(({scenario,holdFirstList}) => {
      sessionStorage.setItem('fixture-scenario', scenario);
      sessionStorage.setItem('fixture-signed-in', 'yes');
      if (holdFirstList) sessionStorage.setItem('fixture-hold-first-list','yes');
    }, {scenario,holdFirstList});
    if (process.env.GROCERY_BROWSER_COVERAGE_PATH) {
      await extra.coverage.startJSCoverage({ resetOnNavigation: false });
      const close = extra.close.bind(extra);
      extra.close = async () => {
        coverage.push(...await extra.coverage.stopJSCoverage());
        return close();
      };
    }
    await extra.goto(pageUrl);
    if(!keepOverview && !holdFirstList && scenario!=='empty')await openFirst(extra);
    return extra;
  }
  const startCoverage = () => page.coverage.startJSCoverage({ resetOnNavigation: false });
  // Save executed ranges before a reload discards the current JS context.
  async function reloadWithCoverage() {
    coverage.push(...await page.coverage.stopJSCoverage());
    await startCoverage();
    await page.reload();
  }
  await t.test('external script order and splash recovery survive a failed startup asset',async()=>{
    const scripts=[...html.matchAll(/<script([^>]*)>([^]*?)<\/script>/g)];
    assert.equal(scripts.length,3);
    assert.ok(scripts.every(([,atts,body])=>atts.includes('src=')&&!body.trim()));
    assert.match(scripts[0][1],/grocery-bootstrap\.js/);
    assert.match(scripts[1][1],/grocery-splash\.js/);
    assert.match(scripts[2][1],/type="module".*grocery-app\.js/);
    const p=await context.newPage();p.setDefaultTimeout(5_000);
    try{
      await p.clock.install();
      await p.route(url=>url.pathname.endsWith('/src/grocery-app.js'),route=>route.abort());
      await p.goto(pageUrl);
      assert.ok(await p.locator('#appLoadingSplash').isVisible());
      assert.equal(await p.evaluate(()=>typeof window.__dismissGrocerySplash),'function');
      await p.clock.fastForward(8500);
      await p.locator('#appLoadingSplash').waitFor({state:'detached'});
    }finally{await p.close();}
    const q=await context.newPage();q.setDefaultTimeout(5_000);
    try{
      await q.addInitScript(()=>{sessionStorage.setItem('fixture-scenario','owner');sessionStorage.setItem('fixture-signed-in','yes');});
      await q.route(url=>url.pathname.endsWith('/src/grocery-splash.js'),route=>route.abort());
      await q.goto(pageUrl);await openFirst(q);await row(q,'לחם').waitFor();
      await q.locator('#appLoadingSplash').waitFor({state:'detached'});
    }finally{await q.close();}
  });
  await t.test('catalog assets cannot mix unversioned cache entries with the current HTML',async()=>{
    const prepared=await context.newPage();prepared.setDefaultTimeout(5_000);
    const assets=[];prepared.on('request',req=>assets.push(req.url()));
    try{
      await prepared.addInitScript(()=>{sessionStorage.setItem('fixture-scenario','owner');sessionStorage.setItem('fixture-signed-in','yes');});
      await prepared.goto(pageUrl);await openFirst(prepared);
      for(const file of ['grocery.css','grocery-overview.js','catalog/view.js','catalog/spaces.js','grocery-app.js','grocery-bootstrap.js','grocery-splash.js']){
        const urls=assets.map(value=>new URL(value)).filter(url=>url.pathname.endsWith('/src/'+file));
        assert.ok(urls.length&&urls.every(url=>url.searchParams.get('v')),`${file} must use a release-scoped cache entry`);
      }
      await goDrawer(prepared,'catalog');await prepared.getByText('תפוחים',{exact:true}).waitFor();
    }finally{await prepared.close();}
  });
  await t.test('old catalog module paths still resolve to the same modules',async()=>{
    const prepared=await context.newPage();
    try{
      await prepared.goto(pageUrl);
      const aliases=await prepared.evaluate(async()=>{
        const names=['import','list-picker','records','spaces','view','yaml'];
        return Promise.all(names.map(async name=>{
          const old=await import(`./src/catalog-${name}.js?v=catalog-115`);
          const current=await import(`./src/catalog/${name}.js`);
          return [name,Object.keys(old).length>0&&Object.keys(old).length===Object.keys(current).length&&Object.keys(old).every(key=>old[key]===current[key])];
        }));
      });
      assert.deepEqual(aliases.map(([,same])=>same),Array(6).fill(true));
    }finally{await prepared.close();}
  });
  await t.test('old shopping imports still use the same modules after a folder move',async()=>{
    const prepared=await context.newPage();
    try{
      await prepared.goto(pageUrl);
      const aliases=await prepared.evaluate(async()=>{
        const names=['groups','quantity','row','share'];
        return Promise.all(names.map(async name=>{
          const old=await import(`./src/shopping-${name}.js`);
          const current=await import(`./src/shopping/${name}.js`);
          return [name,Object.keys(old).length>0&&Object.keys(old).length===Object.keys(current).length&&Object.keys(old).every(key=>old[key]===current[key])];
        }));
      });
      assert.deepEqual(aliases.map(([,same])=>same),Array(4).fill(true));
    }finally{await prepared.close();}
  });
  await t.test('old connections imports remain compatible after the folder move',async()=>{
    const prepared=await context.newPage();
    try{
      await prepared.goto(pageUrl);
      const aliases=await prepared.evaluate(async()=>Promise.all([['connections','manager'],['households','households'],['workspaces','workspaces']].map(async ([oldName,newName])=>{
        const old=await import(`./src/grocery-${oldName}.js`);
        const current=await import(`./src/connections/${newName}.js`);
        return Object.keys(old).length>0&&Object.keys(old).length===Object.keys(current).length&&Object.keys(old).every(key=>old[key]===current[key]);
      })));
      assert.deepEqual(aliases,[true,true,true]);
    }finally{await prepared.close();}
  });
  await t.test('old sharing imports resolve to the same access and admin-row modules',async()=>{
    const prepared=await context.newPage();
    try{
      await prepared.goto(pageUrl);
      const aliases=await prepared.evaluate(async()=>Promise.all(['access','admin-row'].map(async name=>{
        const previous=await import(`./src/grocery-${name}.js`);
        const current=await import(`./src/sharing/${name}.js`);
        return Object.keys(previous).length>0&&Object.keys(previous).length===Object.keys(current).length&&Object.keys(previous).every(key=>previous[key]===current[key]);
      })));
      assert.deepEqual(aliases,[true,true]);
    }finally{await prepared.close();}
  });
  const legacyIndex=process.env.MAKOLET_LEGACY_INDEX_PATH;
  await t.test('the previous HTML can start with the new unversioned assets', {skip:!legacyIndex}, async()=>{
    const previous=await context.newPage();previous.setDefaultTimeout(5_000);
    const previousErrors=[];previous.on('pageerror',e=>previousErrors.push(e.message));
    await previous.addInitScript(()=>{sessionStorage.setItem('fixture-scenario','owner');sessionStorage.setItem('fixture-signed-in','yes');});
    try{
      await previous.route(pageUrl,route=>route.fulfill({contentType:'text/html',path:legacyIndex}));
      await previous.goto(pageUrl);await openFirst(previous);await row(previous,'לחם').waitFor();
      await goDrawer(previous,'catalog');await previous.locator('.catalog-product-row').getByText('תפוחים',{exact:true}).waitFor();
      assert.equal(await previous.locator('#catalogListPicker').count(),0);
      await previous.locator('.catalog-product-row').filter({hasText:'תפוחים'}).locator('.btn-add-to-cart').click();
      await previous.waitForFunction(()=>window.__fixtureWrites?.length===1);
      assert.deepEqual(previousErrors,[]);
    }finally{await previous.close();}
  });
  await t.test('iPhone WebKit: standalone layout, separate invitation state and Google popup recovery',
    { skip: process.env.GROCERY_WEBKIT_TESTS === '1' ? false : 'Set GROCERY_WEBKIT_TESTS=1 after installing Playwright WebKit' }, async () => {
    const wk = await webkit.launch();
    const general = {...devices['iPhone 13'], locale:'he-IL', reducedMotion:'reduce'};
    const safari = await wk.newContext(general);
    const home = await wk.newContext({...general,colorScheme:'dark'});
    const problems=[];
    const shot = async (p, name) => {
      if (process.env.GROCERY_TEST_SCREENSHOTS) await p.screenshot({path:`${process.env.GROCERY_TEST_SCREENSHOTS}/makolet-ios-${name}.png`,animations:'disabled'});
    };
    const cfg = {apiKey:'A_FAKE_CLIENT_KEY_FOR_LOCAL_TEST_ONLY',authDomain:'invited-workspace.firebaseapp.com',projectId:'invited-workspace',appId:'1:123456:web:def123'};
    const invite=pageUrl+'#'+new URLSearchParams({'firebase-setup':JSON.stringify(cfg)});
    try {
      await safari.route('**/*', mockRequest);
      await home.route('**/*', mockRequest);
      await home.addInitScript(key=>{
        Object.defineProperty(navigator,'standalone',{value:true,configurable:true});
        localStorage.setItem(key,'1');
      },ONBOARDING_OFF_KEY);
      const s=await safari.newPage(); const h=await home.newPage();
      for (const p of [s,h]) {p.setDefaultTimeout(7000);p.on('pageerror',e=>problems.push(e.message));}
      await s.goto(invite);
      await s.locator('#firebaseSetupModal[open]').waitFor();
      assert.equal(await s.locator('#groceryHomeInviteBtn').isVisible(),false);
      await s.locator('#saveFirebaseSetupBtn').click();
      await s.locator('#shoppingListTabs .grocery-open-list').first().waitFor();
      await openFirst(s); await row(s,'פסטה משותפת').waitFor();
      await h.goto(pageUrl);
      await h.locator('#groceryHomeInviteBtn').waitFor();
      assert.equal(await h.locator('html').getAttribute('data-grocery-standalone'),'');
      assert.equal(await h.evaluate(()=>localStorage.getItem('grocery_workspaces_v1')),null,'Safari session is not assumed to be shared');
      assert.equal(await h.locator('link[rel="apple-touch-icon"]').getAttribute('sizes'),'180x180');
      assert.equal(await h.locator('meta[name="apple-mobile-web-app-status-bar-style"]').getAttribute('content'),'default');
      await h.locator('#groceryHomeInviteBtn').tap();
      const input=h.locator('#groceryHomeInviteUrl');
      await input.fill(invite.replace(origin,'https://other.example.test'));
      await h.getByRole('button',{name:'הצגת ההזמנה'}).tap();
      await h.locator('#groceryHomeInviteError:visible').waitFor();
      assert.equal(await h.evaluate(()=>localStorage.getItem('grocery_workspaces_v1')),null);
      await input.fill(invite);
      await h.getByRole('button',{name:'הצגת ההזמנה'}).tap();
      await h.locator('#firebaseSetupModal[open]').waitFor();
      await h.locator('#groceryHomeInviteDialog').waitFor({state:'hidden'});
      assert.match(await h.locator('#fbConfigModeBadge').textContent(),/invited-workspace/);
      await shot(h,'confirm-invite');
      await h.locator('#saveFirebaseSetupBtn').tap();
      await h.getByRole('heading',{name:'כניסה לרשימת הקניות'}).waitFor();
      assert.equal(await h.evaluate(()=>sessionStorage.getItem('fixture-signed-in:invited-workspace')),null,'saving an invite does not open Google in installed mode');
      await h.evaluate(()=>window.__fixturePopupFailure='auth/popup-blocked');
      await h.locator('#familyConnectionBtn').tap();
      await h.locator("#familyConnectionHelp").getByText(/הכניסה לא הושלמה מתוך מסך הבית/).waitFor();
      await shot(h,'signin-recovery');
      await h.locator('#familyConnectionBtn').tap();
      await h.locator('#shoppingListTabs .grocery-open-list').first().waitFor();
      await openFirst(h); await row(h,'פסטה משותפת').waitFor();
      assert.equal(await h.locator('#shoppingAddSearch').isVisible(),false);
      assert.equal(await h.locator('#clearPurchasedBtn').isVisible(),false);
      assert.equal(await row(h,'פסטה משותפת').locator('input,button').count(),0);
      await h.reload(); await h.locator('#shoppingListTabs .grocery-open-list').first().waitFor();
      await openFirst(h); await row(h,'פסטה משותפת').waitFor();
      // A second invitation is reachable from the installed drawer. The first is retained.
      const menu=h.locator('#openSettingsDrawerBtn');
      await menu.tap(); await h.locator('#groceryDrawerHomeInviteBtn').tap();
      const ownerConfig={...cfg,projectId:'owner-workspace',authDomain:'owner-workspace.firebaseapp.com'};
      await input.fill(pageUrl+'#'+new URLSearchParams({'firebase-setup':JSON.stringify(ownerConfig)}));
      await h.getByRole('button',{name:'הצגת ההזמנה'}).tap();
      await h.locator('#saveFirebaseSetupBtn').tap();
      await h.getByRole('heading',{name:'כניסה לרשימת הקניות'}).waitFor();
      await h.locator('#familyConnectionBtn').tap();
      const privateList=h.locator('#shoppingListTabs .grocery-open-list[data-project-id="owner-workspace"]').first();
      await privateList.tap(); await row(h,'אורז אישי').waitFor();
      const search=h.locator('#shoppingAddQuery'); await search.waitFor();
      const projects=await h.evaluate(()=>JSON.parse(localStorage.getItem('grocery_workspaces_v1')).entries.map(e=>e.config.projectId).sort());
      assert.deepEqual(projects,['invited-workspace','owner-workspace']);
      await h.addStyleTag({content:':root{--grocery-safe-top:48px;--grocery-safe-bottom:34px;--grocery-safe-left:0px;--grocery-safe-right:0px}'});
      await h.locator('#shoppingRowsContainer').evaluate(el=>{
        const original=el.querySelector('.shopping-row');
        for(const name of ['מלפפונים','תפוחים','שיבולת שועל','עדשים','לחם','קמח','שמן','יוגורט','חלב','גזר','בננות','עגבניות','פלפלים','ביצים','אפונה']){
          const row=original.cloneNode(true);
          row.removeAttribute('id');row.removeAttribute('data-id');row.removeAttribute('data-checked');row.style.viewTransitionName='none';
          row.querySelectorAll('[id]').forEach(e=>e.removeAttribute('id'));
          row.querySelector('.row-item-name').textContent=name;
          el.append(row);
        }
      });
      await h.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      const initialMenu=await menu.boundingBox(), initialSearch=await search.boundingBox();
      assert.ok(initialMenu.y>=48);
      await h.evaluate(()=>window.scrollTo({top:240,behavior:'instant'}));
      await h.waitForFunction(()=>window.scrollY>100);
      assert.deepEqual(await menu.boundingBox(),initialMenu);
      assert.deepEqual(await search.boundingBox(),initialSearch);
      await shot(h,'portrait-installed');
      await menu.tap();
      const drawer=h.locator('#settingsDrawer'); await drawer.waitFor();
      assert.ok((await drawer.locator('.settings-drawer-header').boundingBox()).y>=48);
      await h.locator('#closeSettingsDrawerBtn').tap();
      await h.setViewportSize({width:844,height:390});
      await h.addStyleTag({content:':root{--grocery-safe-top:0px;--grocery-safe-bottom:21px;--grocery-safe-left:47px;--grocery-safe-right:47px}'});
      assert.equal(await h.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await menu.tap(); await drawer.waitFor();
      const close=await h.locator('#closeSettingsDrawerBtn').boundingBox();
      assert.ok(close.x>=47 && close.x+close.width<=844-47);
      await shot(h,'landscape-drawer');
      assert.deepEqual(problems,[]);
    } finally { await safari.close();await home.close();await wk.close(); }
  });
  await t.test('catalog waits for the first shopping list, then preloads without a catalog tab click', async () => {
    const prepared = await scenarioPage('owner', 320, true);
    try {
      await prepared.waitForFunction(() => typeof window.__fixtureReleaseFirstList === 'function');
      assert.equal(await prepared.locator('#navTabShoppingBtn').getAttribute('aria-current'),'page');
      assert.ok(!(await prepared.evaluate(() => window.__fixtureReads)).includes('grocery_product_catalog'));
      await prepared.evaluate(() => window.__fixtureReleaseFirstList());
      await openFirst(prepared);
      await row(prepared,'לחם').waitFor();
      await prepared.waitForFunction(() => window.__fixtureReads.includes('grocery_product_catalog'));
      assert.equal(await prepared.locator('#navTabShoppingBtn').getAttribute('aria-current'),'page');
      await goDrawer(prepared,'catalog');
      await prepared.getByRole('button',{name:'ערוך את תפוחים'}).waitFor();
      assert.equal((await prepared.evaluate(() => window.__fixtureReads)).filter(x => x === 'grocery_product_catalog').length,1);
    } finally { await prepared.close(); }
  });
  await t.test('groups shopping by the active catalog and keeps purchased items at the end', async () => {
    const grouped = await scenarioPage('owner-grouping', 390);
    const sequence = () => grouped.locator('#shoppingRowsContainer > *:visible').evaluateAll(nodes => nodes.map(
      node => node.querySelector('.row-item-name')?.textContent || node.textContent.trim()));
    try {
      const bread = row(grouped, 'לחם');
      await bread.waitFor();
      await grouped.waitForFunction(() => typeof window.__fixtureReleaseCatalog === 'function');
      assert.deepEqual(await sequence(), ['ללא קטגוריה','שקית','תפוחים','לחם','לחמניות','סומנו כנקנו','ביצים']);
      const checkbox = bread.getByRole('checkbox');
      await checkbox.focus();
      const original = await bread.elementHandle();
      await grouped.evaluate(() => window.__fixtureReleaseCatalog());
      await grouped.getByRole('heading', {name:'מאפים', exact:true}).waitFor();
      assert.deepEqual(await sequence(), ['מאפים','לחם','לחמניות','פירות','תפוחים','ללא קטגוריה','שקית','סומנו כנקנו','ביצים']);
      assert.equal(await checkbox.evaluate(el => el === document.activeElement), true);
      assert.equal(await original.evaluate(el => document.querySelector('[data-id="bread"]') === el), true);
      assert.deepEqual(await grouped.evaluate(() => window.__fixtureWrites), undefined);
      if (process.env.GROCERY_GROUPING_SCREENSHOT) {
        await checkbox.blur();
        await grouped.screenshot({path: process.env.GROCERY_GROUPING_SCREENSHOT});
      }
      await checkbox.click();
      await grouped.waitForFunction(() => document.querySelector('#purchasedDivider').nextElementSibling?.dataset.id === 'bread');
      assert.deepEqual(await sequence(), ['מאפים','לחמניות','פירות','תפוחים','ללא קטגוריה','שקית','סומנו כנקנו','לחם','ביצים']);
      assert.equal(await original.evaluate(el => document.querySelector('[data-id="bread"]') === el), true);
      await checkbox.click();
      await grouped.getByRole('heading', {name:'מאפים', exact:true}).waitFor();
      await grouped.waitForFunction(() => document.querySelector('[data-id="bread"]').previousElementSibling?.textContent === 'מאפים');
      await tab(grouped,'ירקנייה').click();
      await row(grouped,'מלפפונים').waitFor();
      assert.deepEqual(await sequence(), ['ללא קטגוריה','מלפפונים']);
    } finally { await grouped.close(); }
  });
  await t.test('catalog and shopping rows share tap-to-edit and swipe-to-delete at 320px', async () => {
    const compact = await scenarioPage('owner', 320);
    const cdp = await context.newCDPSession(compact);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 780, deviceScaleFactor: 1, mobile: true });
    const screenshots = process.env.GROCERY_TEST_SCREENSHOTS;
    try {
      await compact.locator('#tabShoppingList .shopping-row').first().waitFor();
      await compact.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
        document.documentElement.style.colorScheme = 'dark';
      });
      const getDeleteStyle = button => button.evaluate(el => {
        const style = getComputedStyle(el);
        return [el.textContent, style.backgroundColor, style.color, style.fontWeight, style.minInlineSize];
      });
      const listRow = row(compact, 'לחם');
      const listDelete = listRow.locator('.row-delete-action');

      if (screenshots) {
        await listDelete.focus();
        await compact.waitForFunction(() => document.querySelector('.shopping-row:focus-within')?.scrollLeft < -30);
        await compact.screenshot({path:`${screenshots}/grocery-web-shopping-same-actions.png`,animations:'disabled'});
        await compact.keyboard.press('Escape');
      }
      await goDrawer(compact,'catalog');
      const card = compact.locator('.catalog-product-row').filter({ has: compact.getByRole('button', { name: 'ערוך את תפוחים' }) });
      await card.waitFor();
      const edit = card.getByRole('button', { name: 'ערוך את תפוחים' });
      const remove = card.getByRole('button', { name: 'הסר את תפוחים מהקטלוג' });
      const cart = card.getByRole('button', { name: 'לאיזו רשימה להוסיף תפוחים' });
      await card.locator('.catalog-product-name').evaluate(el => { el.textContent = 'שם מוצר ארוך במיוחד עם הרבה מילים שאסור שידחוף את הכפתורים'; });
      for (const font of [16, 32]) {
        await compact.locator('html').evaluate((el, font) => { el.style.fontSize = `${font}px`; }, font);
        const measurements = await card.evaluate(el => {
          const rect = n => n.getBoundingClientRect();
          const box = rect(el);
          const [add, edit, remove] = [...el.querySelectorAll('button')].map(rect);
          return {
            scrollWidth: document.documentElement.scrollWidth,
            controlsFit: [add, edit].every(control => control.left >= box.left && control.right <= box.right && control.height >= 44),
            deleteHidden: remove.right <= box.left + 1,
          };
        });
        assert.deepEqual(measurements, { scrollWidth: 320, controlsFit: true, deleteHidden: true });
      }
      await compact.locator('html').evaluate(el => el.style.removeProperty('font-size'));
      assert.deepEqual(await getDeleteStyle(remove), await getDeleteStyle(listDelete), 'both tabs share exactly the same Delete treatment');
      if (screenshots) await compact.screenshot({path:`${screenshots}/grocery-web-catalog-same-actions.png`,animations:'disabled'});
      const cardHandle = await card.elementHandle();
      const waitForReveal = () => compact.waitForFunction(el => el.scrollLeft <= el.clientWidth - el.scrollWidth + 2, cardHandle);
      const waitForReset = () => compact.waitForFunction(el => Math.abs(el.scrollLeft) < 2, cardHandle);
      await edit.focus();
      await compact.keyboard.press('Tab');
      assert.ok(await remove.evaluate(el => el === document.activeElement), 'Delete is reachable by keyboard');
      await waitForReveal();
      await compact.keyboard.press('Escape');
      await waitForReset();
      assert.ok(await edit.evaluate(el => el === document.activeElement), 'Escape returns focus to Edit');
      await edit.click();
      await compact.locator('#catalogFormModal').waitFor();
      assert.equal(await compact.locator('#catalogNameInput').inputValue(), 'תפוחים');
      await compact.locator('#closeCatalogFormBtn').click();
      const initialWrites = await compact.evaluate(() => window.__fixtureWrites?.length ?? 0);
      const box = await card.boundingBox();
      const x = Math.round(box.x + 30), y = Math.round(box.y + box.height / 2);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let dx = 10; dx <= 120; dx += 10) {
        await compact.evaluate(() => new Promise(requestAnimationFrame));
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await waitForReveal();
      assert.equal(await compact.locator('#catalogFormModal').isVisible(), false, 'swipe does not open Edit');
      assert.equal(await compact.evaluate(() => window.__fixtureWrites?.length ?? 0), initialWrites);
      if (screenshots) await compact.screenshot({path:`${screenshots}/grocery-web-catalog-swipe-same-actions.png`,animations:'disabled'});
      await remove.click();
      await compact.locator('#confirmDeleteYesBtn').waitFor();
      assert.equal(await compact.evaluate(() => window.__fixtureWrites?.length ?? 0), initialWrites, 'Delete still requires confirmation');
      await compact.locator('#confirmDeleteCancelBtn').click();
      await cart.click();
      const chooser=compact.locator('#catalogListPicker');
      await chooser.getByRole('button',{name:'סופר',exact:true}).click();
      await compact.waitForFunction(count => (window.__fixtureWrites?.length ?? 0) === count + 1, initialWrites);
      assert.equal(await compact.locator('#catalogFormModal').isVisible(), false, 'Add to List does not open Edit');
      await cardHandle.dispose();
    } finally {
      await cdp.detach();
      await compact.close();
    }
  });

  await startCoverage();
  await page.goto(pageUrl);
  await t.test('loads the grocery stylesheet from the Pages subpath', async () => {
    const styles = await page.evaluate(url => {
      const expected=new URL(url);
      const sheet = [...document.styleSheets].find(candidate => {
        if(!candidate.href)return false;const actual=new URL(candidate.href);
        return actual.origin===expected.origin&&actual.pathname===expected.pathname;
      });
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

  await t.test('a fresh browser can reach setup without fetching Firestore or the bulk importer', async () => {
    const clean = await browser.newContext({ serviceWorkers: 'block' });
    await clean.route('**/*', mockRequest);
    await clean.addInitScript(key => localStorage.setItem(key,'1'), ONBOARDING_OFF_KEY);
    const fresh = await clean.newPage();
    fresh.setDefaultTimeout(5_000);
    const requests = [];
    fresh.on('request', request => requests.push(new URL(request.url()).pathname));
    try {
      await fresh.goto(pageUrl);
      await fresh.getByRole('heading', { name: 'מתחילים עם רשימת קניות משפחתית', exact: true }).waitFor();
      assert.equal(await fresh.evaluate(() => window.__fixtureFirebaseCalls), undefined);
      assert.ok(!requests.some(path => /(?:firebase-firestore|catalog-import|catalog-yaml)\.js$/.test(path)), requests.join(', '));
    } finally { await clean.close(); }
  });
  await t.test('normal-motion mode plays distinct GIF frames on all three steps without tapping Play', async () => {
    const normal = await browser.newContext({ viewport:{width:390,height:844}, reducedMotion:'no-preference', serviceWorkers:'block' });
    await normal.route('**/*', mockRequest);
    try {
      const p = await normal.newPage();
      p.setDefaultTimeout(6000);
      await p.goto(pageUrl);
      assert.equal(await p.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),false);
      await p.locator('[data-guide="start"]').click();
      const active = p.locator('#groceryUsageGuide[open] img');
      for (const name of ['lists','items','catalog']) {
        await active.evaluate(async (img, name) => {
          await img.decode();
          if (!img.currentSrc.endsWith(`/${name}.gif`) || img.naturalWidth !== (name === 'items' ? 320 : 520)) throw Error(`Wrong default image: ${img.currentSrc}`);
        }, name);
        assert.equal(await p.locator('[data-guide=motion]').count(), 0);
        const first = await active.screenshot();
        const deadline = Date.now() + 3800;
        let sawMotion = false;
        while (!sawMotion && Date.now() < deadline) {
          // Compare rendered pixels rather than trusting an animated file extension.
          await new Promise(resolve => setTimeout(resolve, 360));
          sawMotion = !first.equals(await active.screenshot());
        }
        assert.ok(sawMotion, `${name} didn't animate until Play`);
        if (process.env.GUIDE_SCREENSHOT_DIR) await p.screenshot({ path:`${process.env.GUIDE_SCREENSHOT_DIR}/web-normal-motion-${name}.png` });
        await p.locator('[data-guide="next"]').click();
      }
      await p.locator('#groceryUsageGuide').waitFor({state:'hidden'});
      assert.equal(await p.evaluate(key => localStorage.getItem(key), ONBOARDING_OFF_KEY), '1');
    } finally { await normal.close(); }
  });
  await t.test('usage guide progresses, opts out locally, reopens and keeps setup separate', async () => {
    const fresh = await browser.newContext({ viewport:{width:390,height:844}, reducedMotion:'reduce', serviceWorkers:'block' });
    await fresh.route('**/*', mockRequest);
    try {
      const guidePage = await fresh.newPage();
      guidePage.setDefaultTimeout(6000);
      await exerciseUsageGuide(guidePage, pageUrl, { platform:'web-390', wizard:new URL('setup.html',pageUrl).href });
      await guidePage.locator('#openSettingsDrawerBtn').click();
      await guidePage.locator('#openGroceryGuidesBtn').click();
      await guidePage.getByRole('link', { name:/מדריך Firebase/ }).click();
      await guidePage.getByRole('heading', { name:'מגדירים רשימת קניות משפחתית' }).waitFor();
      await guidePage.evaluate(key => localStorage.removeItem(key), ONBOARDING_OFF_KEY);
      await guidePage.goto(pageUrl+'#firebase-setup=bad-test-link');
      await guidePage.locator('#firebaseSetupModal[open]').waitFor();
      assert.equal(await guidePage.locator('#groceryUsageGuide').evaluate(dialog => dialog.open),false);
    } finally { await fresh.close(); }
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
    await tab(page,'סופר').click();
    await row(page, 'לחם').waitFor();
    assert.equal(await tab(page, 'סופר').getAttribute('aria-current'), 'true');
    assert.deepEqual(await page.evaluate(() => window.__fixtureFirebaseCalls), [
      ['app', 'fixture-project', 'groceryApp_fixture-project'], ['auth', 'groceryApp_fixture-project', true, true],
      ['db', 'groceryApp_fixture-project'],
    ]);
    assert.equal(await row(page, 'ביצים').getByRole('checkbox').isChecked(), true);
    await copyList(page, '1 לחם');
  });
  await t.test('shopping autocomplete uses the synced catalog before catalog rows are rendered', async () => {
    await page.waitForFunction(() => document.getElementById('dbStatusText').textContent.includes('מסונכרן לענן'));
    assert.equal(await page.locator('.catalog-product-row').count(), 0);
    const search = page.locator('#shoppingAddQuery');
    const options = page.locator('#shoppingAddResults');
    await search.fill('תפו');
    await options.getByRole('option', { name: 'תפוחים', exact:true }).waitFor();
    assert.equal(await page.locator('#shoppingFormModal').evaluate(el=>el.open),false);
    await options.getByRole('option', { name: 'תפוחים', exact:true }).click();
    assert.equal(await page.locator('#itemNameInput').inputValue(),'תפוחים');
    assert.equal(await row(page,'תפוחים').count(),0);
    await page.locator('#closeShoppingFormBtn').click();
    await page.locator('#shoppingFormModal').waitFor({state:'hidden'});
    assert.equal(await page.locator('.catalog-product-row').count(), 0);
    await goDrawer(page,'catalog');
    await page.locator('.catalog-product-row').filter({hasText:'תפוחים'}).waitFor();
    await goDrawer(page,'shopping');
  });
  await t.test('the toolbar and item search stay pinned, with the role at the far left', async () => {
    await tab(page, 'סופר').click(); await row(page,'לחם').waitFor();
    const search=page.locator('#shoppingAddQuery'), header=page.locator('.grocery-page-header');
    const role=page.getByRole('img',{name:'אדמין'}), clear=page.locator('#clearPurchasedBtn');
    const left=await role.boundingBox(), broom=await clear.boundingBox();
    assert.ok(left.x+left.width<=broom.x);
    assert.equal(await role.innerText(),'');
    await page.locator('#shoppingRowsContainer').evaluate(el=>{
      const spacer=document.createElement('div'); spacer.id='test-scroll-spacer'; spacer.style.height='1650px'; el.append(spacer);
    });
    try {
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      const before=await header.boundingBox(), searchBefore=await search.boundingBox();
      await page.evaluate(()=>window.scrollTo({top:320,behavior:'instant'}));
      await page.waitForFunction(()=>window.scrollY>100);
      assert.deepEqual(await header.boundingBox(),before);
      assert.deepEqual(await search.boundingBox(),searchBefore);
      await search.fill('פריט מהבית');
      await page.locator('#shoppingAddResults').getByRole('option',{name:'הוספת פריט חדש',exact:true}).click();
      assert.equal(await page.locator('#itemNameInput').inputValue(),'פריט מהבית');
      assert.equal(await row(page,'פריט מהבית').count(),0);
      await page.locator('#closeShoppingFormBtn').click();
    } finally {
      await page.evaluate(()=>{document.getElementById('test-scroll-spacer')?.remove();window.scrollTo({top:0,behavior:'instant'});});
    }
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
    assert.match(await page.locator('#confirmDeleteDesc').innerText(),/לנקות מהרשימה/);
    assert.equal(await page.locator('#confirmDeleteYesBtn').innerText(),'ניקוי');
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
        strip: box('#shoppingListTabs'), settings: box('#openSettingsDrawerBtn'), share: box('#shareShoppingListBtn'),
        back: box('#groceryBackBtn'), add: box('#openAddShoppingItemBtn'),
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
        labelSize: parseFloat(getComputedStyle(document.querySelector('#activeShoppingListTitle')).fontSize),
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
        assert.ok(geom.add.bottom <= 800,'add remains inside the viewport');
        for(const label of [geom.title,geom.count])oneLine(label,width);
        sameRow(geom.title.glyphs,geom.settings);sameRow(geom.back,geom.settings);
        if(font===16){standardLabelSize=geom.labelSize;sameRow(geom.title.glyphs,geom.share);
        } else {
          assert.ok(geom.labelSize >= standardLabelSize * 1.95, `title scales with root: ${standardLabelSize}px -> ${geom.labelSize}px`);
          await eggs.check();
          await page.locator('#clearPurchasedBtn').waitFor();
          const checked = await layout();
          assert.equal(checked.documentWidth, width);
          oneLine(checked.title, width);
          assert.ok(checked.targets.every(({ height, width }) => height >= 44 && width >= 44));
          sameRow(checked.title.glyphs,checked.settings);
          sameRow(checked.back,checked.settings);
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
      await goDrawer(page,'catalog');
      assert.equal(await page.locator('#navTabCatalogBtn').getAttribute('aria-current'),'page');
      await page.locator('#openSettingsDrawerBtn').click();
      const catalogLayout=await layout();
      oneLine(catalogLayout.catalog,320);
      oneLine(catalogLayout.shopping,320);
      await goDrawer(page,'shopping');
      assert.equal(await page.locator('#navTabShoppingBtn').getAttribute('aria-current'),'page');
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
    await goDrawer(page,'catalog');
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
    await product.getByRole('button',{name:'לאיזו רשימה להוסיף תפוחים'}).click();
    assert.equal(await page.evaluate(()=>window.__fixtureWrites.length),prior,'opening the cart does not write');
    assert.equal(await page.locator('dialog[open]').count(),0);
    await page.locator('#catalogListPicker').getByRole('button',{name:'ירקנייה',exact:true}).click();
    await product.locator('.in-cart-badge').waitFor();
    assert.deepEqual(await page.evaluate(prior=>window.__fixtureWrites.slice(prior).map(({path,type})=>({path,type})),prior),[{path:produce,type:'added'}]);
    if (process.env.GROCERY_TEST_SCREENSHOT) await page.screenshot({path:process.env.GROCERY_TEST_SCREENSHOT,animations:'disabled'});
    await search.fill('');
    await categories.selectOption('__ALL__');
    await product.waitFor({state:'hidden'});
    await card.locator('summary').click();
    await product.waitFor();
    await goDrawer(page,'shopping');
    await row(page,'תפוחים').waitFor();
    await tab(page,'סופר').click();
    await row(page,'לחם').waitFor();
    assert.equal(await row(page,'תפוחים').count(),0);
  });
  await t.test('imports a YAML file into the synthetic catalog, not the shopping list', async () => {
    const before = await page.evaluate(() => window.__fixtureWrites.length);
    await goDrawer(page,'catalog');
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
    await goDrawer(page,'shopping');
    await row(page, 'לחם').waitFor();
    assert.equal(await row(page, 'חלב').count(), 0);
  });
  await t.test('a failed bulk import still retries with the lazily loaded importer', async () => {
    await goDrawer(page,'catalog');
    await page.evaluate(() => { window.__fixtureFailNextBatch = true; });
    const before = await page.evaluate(() => window.__fixtureWrites.length);
    await page.locator('#bulkFileInput').setInputFiles({
      name: 'retry.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify([{ name: 'תפוחים', category: 'פירות' }])),
    });
    await page.getByRole('heading', { name: 'שמירת הייבוא במסד הנתונים נכשלה', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.__fixtureWrites.length), before);
    await page.locator('#bulkImportRetryBtn').click();
    await page.getByRole('heading', { name: 'הייבוא הושלם ונשמר בהצלחה', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.__fixtureWrites.length), before + 1);
    await page.locator('#bulkImportCloseBtn').click();
    await page.locator('.catalog-product-row').filter({ hasText: 'תפוחים' }).waitFor();
    await goDrawer(page,'shopping');
  });
  await t.test('invalid JSON and empty imports show different dialogs and make no catalog writes', async () => {
    const before = await page.evaluate(() => window.__fixtureWrites.length);
    await goDrawer(page,'catalog');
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
    await goDrawer(page,'catalog');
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
    await goDrawer(page,'shopping');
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
    await tab(page,'סופר').click();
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
    await tab(page,'סופר').click();
    await row(page, 'לחם').waitFor();
    assert.equal(await tab(page, 'סופר').getAttribute('aria-current'), 'true');
    await openConnections(page);
    await connections(page).getByRole('button',{name:/התנתקות:/}).first().click();
    await connections(page).getByRole('button',{name:/התחברות עם Google:/}).first().waitFor();
    await closeConnections(page);
    await signedOut(page).waitFor();
    assert.equal(await page.locator('.shopping-row').count(), 0);
  });
  await t.test('selected viewer sees only granted list and can copy, but has no write controls', async () => {
    const view = await scenarioPage('reader', 320);
    try {
      await row(view, 'מלפפונים').waitFor();
      assert.equal(await view.locator('#shoppingListTabs .grocery-open-list').count(), 1);
      const readOnlyRow = row(view, 'מלפפונים');
      assert.equal(await readOnlyRow.locator('button, input, [tabindex]').count(), 0);
      assert.equal(await readOnlyRow.locator('.row-qty-val').innerText(), '2');
      const [nameBox, qtyBox] = await Promise.all(['.row-item-name', '.row-qty-val'].map(selector => readOnlyRow.locator(selector).boundingBox()));
      assert.ok(nameBox.x > qtyBox.x + qtyBox.width, 'item is on the RTL right, quantity on the left');
      assert.ok(Math.abs((nameBox.y + nameBox.height / 2) - (qtyBox.y + qtyBox.height / 2)) < 3, 'name and quantity share the same vertical center');
      assert.equal(await readOnlyRow.evaluate(el => el.scrollWidth === el.clientWidth), true, 'read-only row does not expose swipe actions');
      for (const id of ['openAddShoppingItemBtn', 'newShoppingListBtn', 'clearPurchasedBtn', 'navTabCatalogBtn', 'manageShoppingAccessBtn', 'openGroceryAdminsBtn'])
        assert.equal(await view.locator('#' + id).isVisible(), false, id);
      assert.equal(await view.locator('#shoppingAddSearch').isVisible(), false);
      assert.equal(await view.getByRole('img', { name: 'צפייה בלבד' }).count(), 1);
      assert.equal(await view.locator('#shoppingGuestRole svg:visible').count(), 1);
      const reads = await view.evaluate(() => window.__fixtureReads);
      assert.deepEqual(reads.filter(path => !path.startsWith('grocery_access_members/')), [listDirectory + '/list-produce', produce]);
      if (process.env.GROCERY_CAPTURES) {
        await view.setViewportSize({ width: 390, height: 844 });
        await view.screenshot({ path: process.env.GROCERY_CAPTURES + '/grocery-viewer-row-fixed.png' });
      }
      await copyList(view, '2 מלפפונים');
    } finally { await view.close(); }
  });

  await t.test('selected editor can write only on editor tab; a live downgrade and revoke clear controls and data', async () => {
    const editor = await scenarioPage('editor');
    try {
      await tab(editor, 'ירקנייה').click();
      const cucumber = row(editor, 'מלפפונים');
      if (process.env.GROCERY_CAPTURES) await editor.screenshot({ path: process.env.GROCERY_CAPTURES + '/sharing-actual-editor.png' });
      await cucumber.getByRole('button', { name: 'הגדל כמות' }).click();
      await cucumber.getByText('3', { exact: true }).waitFor();
      await editor.getByRole('img', { name: 'צפייה ועריכה' }).waitFor();
      assert.equal(await editor.locator('#shoppingGuestRole svg:visible').count(), 1);
      assert.deepEqual(await editor.evaluate(() => window.__fixtureWrites.at(-1).path), produce);
      await tab(editor, 'מאפייה').click();
      await row(editor, 'חלה').waitFor();
      assert.equal(await row(editor, 'חלה').getByRole('button').count(), 0);
      await tab(editor, 'ירקנייה').click();
      await editor.evaluate(() => window.__fixtureMember({ lists: { 'list-produce': 'view' } }));
      await editor.getByRole('img', { name: 'צפייה בלבד' }).waitFor();
      await cucumber.waitFor();
      assert.equal(await cucumber.getByRole('button').count(), 0);
      assert.equal(await editor.locator('#shoppingListTabs .grocery-open-list').count(), 1);
      await editor.evaluate(() => window.__fixtureMember(null));
      await editor.getByRole('heading', { name: 'לחשבון הזה אין גישה' }).waitFor();
      assert.equal(await editor.locator('.shopping-row').count(), 0);
      assert.equal(await editor.locator('#shoppingListTabs').isVisible(), false);
    } finally { await editor.close(); }
  });

  await t.test('an empty grant is a viewer record without any lists or catalog', async () => {
    const reader = await scenarioPage('empty');
    try {
      await reader.getByText('אין רשימות להצגה.', { exact: true }).waitFor();
      assert.equal(await reader.locator('#shoppingListTabs .grocery-open-list').count(), 0);
      assert.equal(await reader.locator('#navTabCatalogBtn').isVisible(), false);
      assert.deepEqual(await reader.evaluate(() => window.__fixtureReads.filter(path => !path.startsWith('grocery_access_members/'))), []);
    } finally { await reader.close(); }
  });

  await t.test('without a server policy marker the owner retains existing grocery access and no v2 invite tool', async () => {
    const legacyOwner = await scenarioPage('owner-no-policy');
    try {
      await row(legacyOwner, 'לחם').waitFor();
      assert.equal(await legacyOwner.locator('#manageShoppingAccessBtn').isVisible(), false);
      assert.equal(await legacyOwner.locator('#openAddShoppingItemBtn').isEnabled(), true);
      assert.equal(await legacyOwner.evaluate(() => window.__fixtureReads.includes('grocery_access_members')), false);
    } finally { await legacyOwner.close(); }
  });

  await t.test('owner sees icon at the RTL start of the title and can grant or revoke access', async () => {
    const owner = await scenarioPage('owner', 320);
    try {
      await row(owner, 'לחם').waitFor();
      const icon = owner.locator('#manageShoppingAccessBtn');
      await icon.waitFor();
      await owner.waitForFunction(() => document.querySelector('#manageShoppingAccessBtn').classList.contains('has-sharing'));
      const bounds = await icon.boundingBox();
      const titleBounds = await owner.locator('#activeShoppingListTitle').boundingBox();
      assert.ok(bounds.x >= titleBounds.x + titleBounds.width - 1, 'access icon is to the right of the title');
      assert.ok(bounds.width >= 44 && bounds.height >= 44, 'icon touch target');
      assert.equal(await owner.locator('#activeShoppingListTitle').innerText(), 'סופר');
      assert.equal(await owner.locator('#shoppingAccessBar').count(), 0, 'no shared-with banner');
      if (process.env.GROCERY_CAPTURES) await owner.screenshot({ path: process.env.GROCERY_CAPTURES + '/sharing-actual-owner.png' });
      await tab(owner, 'ירקנייה').click();
      await icon.click();
      const dialog = owner.locator('#groceryInviteDialog');
      assert.equal(await dialog.getByText('guest@example.test', { exact: true }).count(), 1);
      assert.equal(await dialog.locator('#groceryInviteSettingsScope, #groceryGlobalAccess').count(), 0);
      assert.equal(await dialog.getByRole('heading').count(), 1);
      assert.equal(await dialog.getByRole('heading', { name: 'ניהול גישה ל־ירקנייה', exact: true }).count(), 1);
      const closeAccess = dialog.getByRole('button', { name: 'סגור שיתוף גישה', exact: true });
      await owner.waitForFunction(() => document.querySelector('#closeGroceryInviteBtn').getBoundingClientRect().width >= 43.99);
      const [closeBounds, dialogTitleBounds] = await Promise.all([closeAccess.boundingBox(), dialog.getByRole('heading').boundingBox()]);
      assert.ok(closeBounds.width >= 44 && closeBounds.height >= 44, 'the X has a 44px touch target');
      assert.ok(closeBounds.x + closeBounds.width <= dialogTitleBounds.x, 'the X is physically on the left in RTL');
      assert.ok(Math.abs(closeBounds.y + closeBounds.height / 2 - dialogTitleBounds.y - dialogTitleBounds.height / 2) <= 2, 'the X sits at header height');
      assert.equal(await dialog.getByRole('button', { name: 'חזרה לרשימה', exact: true }).count(), 0);

      const existingAdmin = dialog.locator('[data-member-status=admin]').filter({ hasText: 'existing@example.test' });
      assert.equal(await existingAdmin.getByText('מנהל', { exact: true }).count(), 1);
      assert.equal(await existingAdmin.getByRole('button').count(), 0);
      const draft = dialog.getByRole('group', { name: 'רמת גישה לאדם חדש' });
      const draftEye = draft.getByRole('img', { name: 'צפייה כלולה תמיד' });
      const draftPencil = draft.getByRole('button', { name: 'הרשאת עריכה' });
      const submit = draft.getByRole('button', { name: 'שיתוף ושמירת גישה' });
      assert.equal(await draftEye.count(), 1, 'view is always on and is not a button');
      assert.equal(await draftPencil.getAttribute('aria-pressed'), 'false');
      await dialog.locator('#groceryInviteEmail').fill('new@example.test');
      await draftPencil.click();
      assert.equal(await draftPencil.getAttribute('aria-pressed'), 'true');
      if (process.env.GROCERY_CAPTURES) {
        await owner.setViewportSize({ width: 390, height: 920 });
        await dialog.locator('.grocery-invite-scroll').evaluate(el => { el.scrollTop = 0; });
        await owner.screenshot({ path: process.env.GROCERY_CAPTURES + '/sharing-actual-dialog.png' });
        await owner.setViewportSize({ width: 320, height: 780 });
      }
      await submit.click();
      await dialog.locator('#groceryInviteCopyBtn').waitFor();
      assert.equal(await dialog.locator('#groceryInviteEmail').inputValue(), '', 'success clears the email field');
      assert.equal(await draftPencil.getAttribute('aria-pressed'), 'false', 'the input row returns to the view baseline');
      assert.equal(await dialog.locator('.grocery-invite-recipient bdi').first().innerText(), 'new@example.test', 'newly shared email moves to the top');
      const roles = dialog.getByRole('group', { name: 'רמת גישה עבור new@example.test' });
      const eye = roles.getByRole('img', { name: 'צפייה כלולה תמיד' });
      const pencil = roles.getByRole('button', { name: 'הרשאת עריכה' });
      const clear = roles.getByRole('button', { name: 'הסרת הגישה לרשימה' });
      assert.equal(await pencil.getAttribute('aria-pressed'), 'true');
      assert.equal(await eye.count(), 1, 'edit keeps the view baseline');
      assert.equal(await clear.getAttribute('aria-pressed'), null, 'X is an action, not a selected role');
      assert.equal(await dialog.getByText('הסרת האדם', { exact: true }).count(), 0);
      assert.equal(await roles.locator('[data-access-icon=none]').count(), 1);
      const roleBounds = await Promise.all([eye, pencil, clear].map(control => control.boundingBox()));
      assert.ok(roleBounds.every(box => box.width >= 44 && box.height >= 44));
      assert.ok(roleBounds.every(box => Math.abs(box.y - roleBounds[0].y) <= 1), 'the role icons stay in one row at 320px');
      if (process.env.GROCERY_CAPTURES) await dialog.locator('#groceryInviteRoster').screenshot({ path: process.env.GROCERY_CAPTURES + '/sharing-recipient-rows.png' });
      await closeAccess.click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await tab(owner, 'ירקנייה').getAttribute('aria-current'), 'true');
      await tab(owner, 'מאפייה').click();
      await icon.click();
      assert.equal(await dialog.getByRole('heading', { name: 'ניהול גישה ל־מאפייה', exact: true }).count(), 1);
      assert.equal(await roles.count(), 0, 'sharing from produce does not grant bakery');
      await dialog.locator('#closeGroceryInviteBtn').click();
      await owner.locator('#openSettingsDrawerBtn').click();
      const settings = owner.locator('#settingsDrawer');
      await settings.waitFor();
      assert.equal(await settings.getByRole('button', { name: /שיתוף/ }).count(), 0);
      assert.equal(await settings.locator('#openGroceryAdminsBtn').count(),0);
      await settings.locator('#manageGroceryConnectionsBtn').click();
      await connections(owner).getByRole('button',{name:/ניהול מנהלים:/}).first().waitFor();
      if (process.env.GROCERY_CAPTURES) {
        await owner.setViewportSize({ width: 390, height: 920 });
        await owner.screenshot({ path: process.env.GROCERY_CAPTURES + '/sharing-settings-list-only.png' });
        await owner.setViewportSize({ width: 320, height: 780 });
      }
      await closeConnections(owner);
      await icon.click();
      await dialog.locator('#groceryInviteEmail').fill('new@example.test');
      await draftPencil.click();
      await submit.click();
      await roles.waitFor();
      await dialog.locator('#closeGroceryInviteBtn').click();
      await tab(owner, 'ירקנייה').click();
      await icon.click();
      await pencil.click();
      await dialog.getByText('הגישה עודכנה.', { exact: true }).waitFor();
      assert.equal(await pencil.getAttribute('aria-pressed'), 'false');
      assert.equal(await eye.count(), 1, 'removing editing preserves view');
      await pencil.click();
      await dialog.getByText('הגישה עודכנה.', { exact: true }).waitFor();
      assert.equal(await pencil.getAttribute('aria-pressed'), 'true');
      await clear.click();
      await dialog.getByText('הגישה עודכנה.', { exact: true }).waitFor();
      assert.equal(await roles.count(), 0, 'X removes the person from the active shared roster');
      const inactive = dialog.locator('.grocery-invite-inactive');
      await inactive.locator('summary').click();
      await inactive.getByText('new@example.test', { exact: true }).waitFor();
      assert.equal(await inactive.locator('.grocery-invite-recipient').filter({ hasText: 'new@example.test' }).getAttribute('data-member-status'), 'editor');
      await dialog.locator('#closeGroceryInviteBtn').click();
      await tab(owner, 'מאפייה').click();
      await icon.click();
      assert.equal(await pencil.getAttribute('aria-pressed'), 'true', 'the other list retains its separate role');
      await clear.click();
      await dialog.getByText('הגישה עודכנה.', { exact: true }).waitFor();
      assert.equal(await roles.count(), 0);
      await inactive.locator('summary').click();
      const revoked = inactive.locator('.grocery-invite-recipient').filter({ hasText: 'new@example.test' });
      await revoked.waitFor();
      assert.equal(await revoked.getByRole('button').count(), 0, 'the recipient remains without any destructive remove control');
      assert.equal(await revoked.getAttribute('data-member-status'), 'viewer', 'the last edit revoke derives viewer status');
    } finally { await owner.close(); }
  });

  await t.test('owner can appoint and revoke an admin without changing explicit grants', async () => {
    const owner = await scenarioPage('owner', 320);
    try {
      await owner.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await row(owner, 'לחם').waitFor();
      await openConnections(owner);
      await connections(owner).getByRole('button',{name:/ניהול מנהלים:/}).first().click();
      const dialog = owner.locator('#groceryAdminsDialog');
      await dialog.getByText(/פרויקט:/).waitFor();
      const input = dialog.locator('#groceryAdminEmail');
      const save = dialog.getByRole('button', { name: 'מינוי למנהל' });
      await input.fill('guest@example.test');
      owner.once('dialog', confirmation => confirmation.dismiss());
      await save.click();
      assert.equal(await dialog.getByText('guest@example.test', { exact: true }).count(), 0);
      owner.once('dialog', confirmation => confirmation.accept());
      await save.click();
      await dialog.getByText('הרשאת המנהל עודכנה.', { exact: true }).waitFor();
      assert.equal(await input.inputValue(), '');
      const revoke = dialog.getByRole('button', { name: 'הסרת הרשאת מנהל עבור guest@example.test' });
      await revoke.waitFor();
      const compact = dialog.locator('.grocery-admin-row').filter({ hasText: 'guest@example.test' });
      const email = compact.locator('bdi');
      assert.equal(await compact.getByText('מנהל', { exact: true }).count(), 0);
      assert.equal(await revoke.locator('svg[aria-hidden=true] path').count(), 1);
      assert.equal(await email.evaluate(el => getComputedStyle(el).whiteSpace), 'nowrap');
      await owner.waitForFunction(() => document.querySelector('.grocery-admin-remove').getBoundingClientRect().width >= 43.99);
      const [emailBox, removeBox] = await Promise.all([email.boundingBox(), revoke.boundingBox()]);
      assert.ok(removeBox.width >= 43.99 && removeBox.height >= 43.99, '44px touch target');
      assert.ok(removeBox.x + removeBox.width <= emailBox.x, 'trash is on the left in RTL');
      assert.ok(Math.abs(emailBox.y + emailBox.height / 2 - removeBox.y - removeBox.height / 2) < 2, 'email and trash stay on one row');
      assert.equal(await dialog.getByText('fixture@example.test', { exact: true }).count(), 0, 'the protected owner is not a removable admin');
      if (process.env.GROCERY_CAPTURES) {
        await owner.screenshot({ path: process.env.GROCERY_CAPTURES + '/sharing-admin-grants.png' });
      }
      await dialog.locator('#closeGroceryAdminsBtn').click();
      await closeConnections(owner);
      await owner.locator('#manageShoppingAccessBtn').click();
      const sharing = owner.locator('#groceryInviteDialog');
      const admin = sharing.locator('[data-member-status=admin]').filter({ hasText: 'guest@example.test' });
      await admin.getByText('מנהל', { exact: true }).waitFor();
      assert.equal(await admin.getByRole('button').count(), 0);
      await sharing.locator('#closeGroceryInviteBtn').click();
      await openConnections(owner);
      await connections(owner).getByRole('button',{name:/ניהול מנהלים:/}).first().click();
      owner.once('dialog', confirmation => confirmation.accept());
      await revoke.click();
      await revoke.waitFor({ state: 'detached' });
      await dialog.locator('#closeGroceryAdminsBtn').click();
      await closeConnections(owner);
      await tab(owner, 'ירקנייה').click();
      await owner.locator('#manageShoppingAccessBtn').click();
      const guest = sharing.getByRole('group', { name: 'רמת גישה עבור guest@example.test' });
      await guest.waitFor();
      assert.equal(await guest.getByRole('button', { name: 'הרשאת עריכה' }).getAttribute('aria-pressed'), 'false');
    } finally { await owner.close(); }
  });

  await t.test('admin can manage grocery; demotion drops access outside explicit grants', async () => {
    const admin = await scenarioPage('admin');
    try {
      await row(admin, 'לחם').waitFor();
      assert.equal(await admin.locator('#manageShoppingAccessBtn').isVisible(), true);
      assert.equal(await admin.locator('#newShoppingListBtn').isEnabled(), true);
      await goDrawer(admin,'catalog');
      assert.equal(await admin.locator('#openAddCatalogProductBtn').isEnabled(), true);
      await admin.evaluate(() => window.__fixtureMember({ role: 'shared', lists: { 'list-produce': 'view' } }));
      await tab(admin,'ירקנייה').click();
      await row(admin, 'מלפפונים').waitFor();
      assert.equal(await admin.locator('#shoppingListTabs .grocery-open-list').count(), 1);
      for (const id of ['navTabCatalogBtn', 'manageShoppingAccessBtn', 'newShoppingListBtn', 'openGroceryAdminsBtn'])
        assert.equal(await admin.locator('#' + id).isVisible(), false, id);
    } finally { await admin.close(); }
  });

  await t.test('a guest can add a separate owned project and switch back without mixing lists, catalog, or writes', async () => {
    const guest = await scenarioPage('editor', 390);
    try {
      await tab(guest, 'ירקנייה').click();
      await row(guest, 'מלפפונים').waitFor();
      const button = guest.locator('#openSettingsDrawerBtn');
      const strip = guest.locator('#shoppingListTabs');
      const list = (project, id) => strip.locator(`[data-list-key="${project}:${id}"]`);
      assert.equal(await guest.locator('#groceryWorkspaceSelect, #groceryHouseholds').count(),0);
      await button.click();
      assert.equal(await guest.locator('#openFirebaseConfigBtn, #addGroceryWorkspaceBtn').count(),0);
      await guest.locator('#manageGroceryConnectionsBtn').click();
      const manager=guest.locator('#groceryConnectionsPage');
      const modal=guest.locator('#groceryConnectionsAdd');
      const setup=guest.locator('#firebaseSetupModal');
      const config=projectId=>({projectId,apiKey:'A_FAKE_KEY_FOR_WORKSPACE_TEST_ONLY',appId:'1:123456:web:abc123'});
      await manager.getByRole('heading',{name:'ניהול חיבורים'}).waitFor();
      assert.equal(await guest.locator('dialog[open]').count(),0);
      assert.equal(await guest.locator('main.app-main').first().isVisible(),false);
      await manager.getByRole('button',{name:'הוספת חיבור'}).click();
      await modal.getByRole('button',{name:/להקים פרויקט חדש/}).click();
      await modal.getByRole('link',{name:'פתיחת מדריך ההקמה'}).waitFor();
      await modal.locator('textarea').fill(JSON.stringify(config('owner-workspace')));
      await modal.getByRole('button',{name:'הוספת פרויקט'}).click();
      const ownerConnection=manager.locator('li[data-project="owner-workspace"]');
      await ownerConnection.getByText('לא מחובר',{exact:true}).waitFor();
      await ownerConnection.getByRole('button',{name:/התחברות עם Google/}).click();
      await submitSignIn(guest);
      await manager.locator('[data-own]').getByText('owner-workspace',{exact:true}).waitFor();
      await ownerConnection.locator('.connection-quantity').getByText(/רשימ/,{exact:false}).waitFor();
      assert.equal(await guest.evaluate(()=>JSON.parse(localStorage.getItem('grocery_workspaces_v1')).active),'fixture-project');
      await ownerConnection.getByText('fixture@example.test',{exact:true}).waitFor();
      const shield=ownerConnection.locator('[data-admin-project]');
      await shield.getByText('0',{exact:true}).waitFor();
      assert.equal(await manager.locator('li[data-project="fixture-project"] [data-admin-project]').count(),0);
      await shield.click();
      const admins=guest.locator('#groceryAdminsDialog');
      await admins.getByText('פרויקט: owner-workspace',{exact:true}).waitFor();
      await admins.getByText('אין מנהלים נוספים.',{exact:true}).waitFor();
      await admins.locator('#groceryAdminEmail').fill('project-manager@example.test');
      guest.once('dialog',confirmation=>confirmation.accept());
      await admins.getByRole('button',{name:'מינוי למנהל'}).click();
      await admins.getByText('project-manager@example.test',{exact:true}).waitFor();
      await admins.locator('#closeGroceryAdminsBtn').click();
      await shield.getByText('1',{exact:true}).waitFor();
      assert.equal(await guest.evaluate(()=>JSON.parse(localStorage.getItem('grocery_workspaces_v1')).active),'fixture-project');
      assert.deepEqual(await guest.evaluate(()=>window.__fixtureProjectWrites.map(({project,path,id})=>[project,path,id])),[['owner-workspace','grocery_access_members','project-manager@example.test']]);
      if(process.env.GROCERY_CAPTURES)await guest.screenshot({path:process.env.GROCERY_CAPTURES+'/makolet-dedicated-connections-web.png'});
      await manager.getByRole('button',{name:'חזרה לרשימות הקניות'}).click();await manager.waitFor({state:'hidden'});
      await showOverview(guest);
      await list('owner-workspace','supermarket').click();
      await row(guest, 'אורז אישי').waitFor();
      assert.equal(await list('owner-workspace','supermarket').getAttribute('aria-current'),'true');
      if (process.env.GROCERY_CAPTURES) {
        await guest.setViewportSize({ width: 390, height: 844 });
        await guest.waitForFunction(() => !document.querySelector('#saveToast')?.matches(':popover-open'));
        await guest.screenshot({path:process.env.GROCERY_CAPTURES + '/grocery-workspace-personal.png'});
      }
      await row(guest, 'אורז אישי').getByRole('button', { name: 'הגדל כמות' }).click();
      await row(guest, 'אורז אישי').getByText('5', {exact:true}).waitFor();
      assert.deepEqual(await guest.evaluate(() => window.__fixtureProjectWrites.filter(write=>write.path!=='grocery_access_members').map(write => write.project)), ['owner-workspace']);
      await goDrawer(guest,'catalog');
      await guest.getByText('קמח אישי', {exact:true}).waitFor();
      const link = new URL(pageUrl);
      link.hash = new URLSearchParams({'firebase-setup':JSON.stringify(config('invited-workspace'))});
      await guest.evaluate(url => { location.hash = new URL(url).hash; }, link.href);
      await setup.waitFor();
      await setup.locator('#saveFirebaseSetupBtn').click();
      await signedOut(guest).waitFor();
      await guest.locator('#familyConnectionBtn').click();
      await list('invited-workspace','supermarket').click();
      await row(guest, 'פסטה משותפת').waitFor();
      assert.equal(await guest.locator('#navTabCatalogBtn').isEnabled(),true,'a separate owned catalog stays available');
      assert.equal(await guest.getByText('קמח אישי', {exact:true}).count(), 0, 'no personal catalog data beside the shared list');
      if (process.env.GROCERY_CAPTURES) {
        await guest.waitForFunction(() => !document.querySelector('#saveToast')?.matches(':popover-open'));
        await guest.screenshot({path:process.env.GROCERY_CAPTURES + '/grocery-workspace-shared.png'});
      }
      await showOverview(guest);
      for (const [project,id] of [['fixture-project','list-produce'],['owner-workspace','supermarket'],['invited-workspace','supermarket']]) await list(project,id).waitFor();
      assert.equal(await strip.locator('[data-list-key$=":supermarket"]').count(),2);
      assert.equal(await guest.locator('#groceryWorkspaceSelect, #groceryHouseholds').count(),0);
      assert.equal(await list('owner-workspace','supermarket').locator('..').locator('.shopping-list-sharer').isVisible(),false);
      await showOverview(guest);
      for (const [project,id] of [['fixture-project','list-produce'],['invited-workspace','supermarket']]) {
        assert.equal(await list(project,id).locator('..').locator('.shopping-list-sharer').isVisible(),true);
        assert.match(await list(project,id).locator('..').locator('.shopping-list-sharer').getAttribute('title'), /רשימה ששותפה איתי/);
      }
      if (process.env.GROCERY_HOUSEHOLDS_WEB_SCREENSHOT) await strip.screenshot({path:process.env.GROCERY_HOUSEHOLDS_WEB_SCREENSHOT});
      await list('fixture-project','list-produce').click();
      await row(guest, 'מלפפונים').waitFor();
      assert.equal(await tab(guest,'ירקנייה').getAttribute('aria-current'),'true');
      assert.equal(await row(guest, 'פסטה משותפת').count(), 0);
      await row(guest, 'מלפפונים').getByRole('button', { name: 'הגדל כמות' }).click();
      await row(guest, 'מלפפונים').getByText('3', {exact:true}).waitFor();
      assert.deepEqual(await guest.evaluate(() => window.__fixtureProjectWrites.filter(write=>write.path!=='grocery_access_members').map(write => write.project)), ['owner-workspace','fixture-project']);
      await showOverview(guest);await list('owner-workspace','supermarket').click();
      await row(guest, 'אורז אישי').getByText('5', {exact:true}).waitFor();
      assert.deepEqual(await guest.evaluate(() => JSON.parse(localStorage.getItem('grocery_workspaces_v1')).entries.map(entry => entry.config.projectId)),
        ['fixture-project','owner-workspace','invited-workspace']);
      assert.equal(await guest.evaluate(() => window.__fixtureProjectReads.some(read => read.project === 'invited-workspace' && read.path === 'grocery_product_catalog')),false);
    } finally { await guest.evaluate(() => localStorage.removeItem('grocery_workspaces_v1')); await guest.close(); }
  });

  await t.test('two project catalogs are distinct and the cart writes only to the chosen catalog list',async()=>{
    const p=await scenarioPage('owner',390);
    try{
      await openConnections(p);
      await connections(p).getByRole('button',{name:'הוספת חיבור'}).click();
      const add=p.locator('#groceryConnectionsAdd');await add.getByRole('button',{name:/להקים פרויקט חדש/}).click();
      await add.locator('textarea').fill(JSON.stringify({projectId:'owner-workspace',apiKey:'A_FAKE_KEY_FOR_WORKSPACE_TEST_ONLY',appId:'1:123456:web:abc123'}));
      await add.getByRole('button',{name:'הוספת פרויקט'}).click();
      await connections(p).locator('[data-project="owner-workspace"]').getByRole('button',{name:/התחברות עם Google/}).click();
      await submitSignIn(p);
      await connections(p).locator('[data-own] [data-project="owner-workspace"]').waitFor();
      await closeConnections(p);await goDrawer(p,'catalog');
      const chooser=p.locator('#catalogSpacePage');
      await chooser.locator('[data-catalog-space="fixture-project"]').waitFor();
      await chooser.locator('[data-catalog-space="owner-workspace"]').waitFor();
      assert.equal(await chooser.locator('[data-catalog-space]').count(),2);
      if(process.env.GROCERY_CAPTURES)await p.screenshot({path:`${process.env.GROCERY_CAPTURES}/makolet-catalog-web-picker.png`});
      await chooser.locator('[data-catalog-space="owner-workspace"]').click();
      await p.locator('#catalogSelectedSpace').getByText('owner-workspace',{exact:true}).waitFor();
      const item=p.locator('.catalog-product-row').filter({hasText:'קמח אישי'});
      await item.waitFor();assert.equal(await p.locator('.catalog-product-row').getByText('תפוחים',{exact:true}).count(),0);
      const header=p.locator('#groceryStickyTop'), search=p.locator('#catalogStickySearch');
      await p.locator('.catalog-product-row').nth(30).waitFor();
      await p.evaluate(()=>scrollTo({top:120,behavior:'instant'}));
      const measured=await p.evaluate(()=>({scroll:scrollY,max:document.scrollingElement.scrollHeight-innerHeight,cat:document.getElementById('catalogCategoriesContainer').getBoundingClientRect().height,drawer:document.getElementById('settingsDrawer').open,overflow:getComputedStyle(document.documentElement).overflow}));
      assert.ok(measured.scroll>=120,JSON.stringify(measured));
      const a=await header.boundingBox(),q=await search.boundingBox();
      await p.evaluate(()=>scrollTo({top:290,behavior:'instant'}));
      await p.waitForFunction(()=>scrollY>=290);
      const b=await header.boundingBox(),r=await search.boundingBox();assert.ok(Math.abs(b.y-a.y)<2,JSON.stringify({a,b}));assert.ok(Math.abs(r.y-q.y)<2,JSON.stringify({q,r}));
      await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
      const writes=p.evaluate(()=>window.__fixtureProjectWrites??[]);
      await item.getByRole('button',{name:'לאיזו רשימה להוסיף קמח אישי'}).click();
      const popup=p.locator('#catalogListPicker');
      await popup.getByRole('button',{name:'קניות נוספות',exact:true}).waitFor();
      assert.equal(await popup.getByRole('button',{name:'ירקנייה',exact:true}).count(),0);
      assert.equal(await p.locator('dialog[open]').count(),0);
      assert.deepEqual(await writes,[]);
      if(process.env.GROCERY_CAPTURES)await p.screenshot({path:`${process.env.GROCERY_CAPTURES}/makolet-catalog-web-popover.png`});
      await popup.getByRole('button',{name:'קניות נוספות',exact:true}).click();
      await p.waitForFunction(()=>window.__fixtureProjectWrites?.length===1);
      const [write]=await p.evaluate(()=>window.__fixtureProjectWrites);
      assert.equal(write.project,'owner-workspace');assert.equal(write.path,'grocery_list_groups/grocery_shopping_list/lists/list-spare/items');
      assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('grocery_workspaces_v1')).active),'fixture-project');
      await p.locator('#catalogChangeSpaceBtn').click();await chooser.locator('[data-catalog-space="fixture-project"]').click();
      await p.locator('.catalog-product-row').getByText('תפוחים',{exact:true}).waitFor();
      assert.equal(await p.locator('.catalog-product-row').getByText('קמח אישי',{exact:true}).count(),0);
    }finally{await p.evaluate(()=>localStorage.removeItem('grocery_workspaces_v1'));await p.close();}
  });

  await t.test('owned rows reveal icon-only rename and delete with top-positioned confirmations',async()=>{
    const owner=await scenarioPage('owner-profile',320,false,true);
    const shot=async name=>{if(process.env.MAKOLET_LIST_CAPTURES)await owner.screenshot({path:`${process.env.MAKOLET_LIST_CAPTURES}/makolet-115-web-${name}.png`,animations:'disabled'});};
    try{
      const list=tab(owner,'ירקנייה');await list.waitFor();
      const center=await list.boundingBox(), touch=await context.newCDPSession(owner);
      const y=Math.round(center.y+center.height/2), x=Math.round(center.x+34);
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(const delta of [24,55,95,137,165])await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+delta,y}]});
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await owner.waitForFunction(el=>el.closest('.grocery-list-swipe').scrollLeft < -70,await list.elementHandle());
      assert.equal(await owner.locator('#groceryBackBtn').isVisible(),false,'a swipe does not open the list');
      await touch.detach();
      const rename=owner.getByRole('button',{name:'עריכת שם: ירקנייה',exact:true});
      const remove=owner.getByRole('button',{name:'מחיקת רשימה: ירקנייה',exact:true});
      assert.equal(await rename.innerText(),'');assert.equal(await remove.innerText(),'');
      await shot('actions-320');
      await rename.click();await owner.locator('#groceryRenameListDialog').waitFor();
      const field=owner.locator('#groceryRenameListName');assert.equal(await field.inputValue(),'ירקנייה');await shot('rename-320');
      const top=(await owner.locator('#groceryRenameListDialog').boundingBox()).y;
      await owner.setViewportSize({width:320,height:490});assert.ok(Math.abs((await owner.locator('#groceryRenameListDialog').boundingBox()).y-top)<=2);
      await field.fill('מאפייה');await owner.locator('#groceryRenameListSave').click();
      await owner.getByText('כבר קיימת רשימה בשם זה.',{exact:true}).waitFor();
      await field.fill('ירקנייה לשבוע');await owner.locator('#groceryRenameListSave').click();
      const renamed=tab(owner,'ירקנייה לשבוע');await renamed.waitFor();
      assert.equal(await renamed.getAttribute('data-list-id'),'list-produce');
      await renamed.focus();await renamed.press('Shift+F10');
      await owner.getByRole('button',{name:'מחיקת רשימה: ירקנייה לשבוע',exact:true}).click();
      await owner.getByRole('heading',{name:'למחוק את "ירקנייה לשבוע"?',exact:true}).waitFor();
      assert.ok((await owner.locator('#confirmDeleteModal').boundingBox()).y<=25);await shot('delete-320');
      await owner.locator('#confirmDeleteCancelBtn').click();assert.equal(await renamed.count(),1);
      await renamed.click();await row(owner,'מלפפונים').waitFor();
    }finally{await owner.close();}
  });

  await t.test('overview opens rows and sharing separately, persists reversible hiding, and honors revocation',async()=>{
    for(const width of [390,320]){
      const guest=await scenarioPage('editor',width,false,true);
      const list=tab(guest,'ירקנייה'), share=guest.getByRole('button',{name:'פרטי שיתוף של ירקנייה'});
      const drawer=guest.locator('#openSettingsDrawerBtn'), hidden=guest.locator('#navHiddenListsBtn');
      const shot=async name=>{if(process.env.GROCERY_TEST_SCREENSHOTS)await guest.screenshot({path:`${process.env.GROCERY_TEST_SCREENSHOTS}/overview-${width}-${name}.png`,animations:'disabled'});};
      try{
        await guest.emulateMedia({colorScheme:'dark'});
        await list.waitFor();
        assert.equal(await guest.locator('.bottom-nav,#groceryBackBtn:visible,#openAddShoppingItemBtn:visible').count(),0);
        assert.equal(await guest.evaluate(()=>document.documentElement.scrollWidth),width);
        await shot('overview');
        await share.click();await guest.locator('#groceryShareDetails').waitFor();
        assert.equal(await guest.locator('#groceryBackBtn').isVisible(),false);
        await guest.locator('#groceryShareDetailsRole').getByText('עריכה',{exact:true}).waitFor();
        await shot('sharing');
        await guest.locator('#groceryHideThisList').click();
        await guest.locator('#groceryHideConfirm').getByText(/ההרשאות אצל אחרים לא ישתנו/).waitFor();
        assert.ok((await guest.locator('#groceryHideConfirm').boundingBox()).y<=25);
        if(process.env.MAKOLET_LIST_CAPTURES)await guest.screenshot({path:`${process.env.MAKOLET_LIST_CAPTURES}/makolet-115-web-hide-${width}.png`,animations:'disabled'});
        await guest.locator('#groceryHideCancel').click();await list.waitFor();
        await list.focus();await list.press('Shift+F10');
        const hideIcon=guest.getByRole('button',{name:'הסתרת רשימה: ירקנייה'});
        assert.equal(await hideIcon.innerText(),'');await hideIcon.click();
        await guest.locator('#groceryHideConfirmBtn').click();await list.waitFor({state:'detached'});
        await guest.locator('#groceryUndoHide').click();await list.waitFor();
        await share.click();await guest.locator('#groceryHideThisList').click();await guest.locator('#groceryHideConfirmBtn').click();
        await guest.reload();await drawer.click();await hidden.waitFor();
        assert.equal(await guest.locator('#groceryHiddenCount').innerText(),'1');
        await shot('drawer');await hidden.click();
        const restore=guest.getByRole('button',{name:'החזרה לתצוגה: ירקנייה'});await restore.waitFor();
        await shot('hidden');await restore.click();await restore.waitFor({state:'detached'});
        await guest.locator('#groceryBackBtn').click();await drawer.click();
        assert.equal(await hidden.isVisible(),false);
        await guest.locator('#closeSettingsDrawerBtn').click();await list.click();
        await row(guest,'מלפפונים').waitFor();await shot('list');
        await guest.locator('#groceryBackBtn').click();await share.click();await guest.locator('#groceryHideThisList').click();await guest.locator('#groceryHideConfirmBtn').click();
        await guest.evaluate(()=>window.__fixtureMember({role:'shared',lists:{}}));
        await guest.waitForFunction(()=>document.getElementById('navHiddenListsBtn').hidden);
        assert.equal(await guest.locator('#groceryHiddenRows [data-restore-key]').count(),0);
      }finally{
        await guest.evaluate(()=>localStorage.removeItem('grocery.hidden-lists.v1'));
        await guest.close();
      }
    }
  });

  await t.test('one unchecked sign-in consent scopes Google photos to that project, never the old roster', async () => {
    const profile = await scenarioPage('owner-profile', 390);
    try {
      await row(profile,'לחם').waitFor();
      await tab(profile,'ירקנייה').click(); await row(profile,'מלפפונים').waitFor();
      await profile.locator('#manageShoppingAccessBtn').click();
      assert.equal(await profile.locator('#groceryInviteRoster img').count(),0);
      await profile.locator('#closeGroceryInviteBtn').click();
      await openConnections(profile);
      await connections(profile).getByRole('button',{name:/התנתקות:/}).first().click();
      await startSignIn(profile);
      const checkbox=profile.locator('#groceryConnectionSign').getByRole('checkbox',{name:/להציג את תמונת Google/});
      await checkbox.waitFor(); assert.equal(await checkbox.isChecked(),false);
      assert.deepEqual(await profile.evaluate(()=>window.__fixtureWrites),undefined);
      await checkbox.check(); await submitSignIn(profile);
      await profile.waitForFunction(()=>window.__fixtureWrites?.some(x=>x.path==='grocery_sharer_photos'&&x.type==='added'));
      await connections(profile).getByRole('button',{name:/התנתקות:/}).first().click();
      await startSignIn(profile);await checkbox.waitFor();assert.equal(await checkbox.isChecked(),false);
      await submitSignIn(profile);
      await profile.waitForFunction(()=>window.__fixtureWrites?.some(x=>x.path==='grocery_sharer_photos'&&x.type==='removed'));
      assert.deepEqual(await profile.evaluate(()=>window.__fixtureWrites.map(({id,type})=>[id,type])),[['fixture','added'],['fixture','removed']]);
    }finally{await profile.close();}
  });

  await t.test('manager trash is on the strip’s detail row, confirms the name, removes just the list and its items', async () => {
    const profile=await scenarioPage('owner-profile',390);
    try {
      await row(profile,'לחם').waitFor();
      const trash=profile.locator('#deleteShoppingListBtn');
      assert.equal(await trash.isVisible(),false);
      await tab(profile,'ירקנייה').click(); await row(profile,'מלפפונים').waitFor();
      const aligned=await profile.evaluate(()=>{
        const m=document.querySelector('#openSettingsDrawerBtn').getBoundingClientRect(), t=document.querySelector('#shoppingListTabs').getBoundingClientRect(), n=document.querySelector('#activeShoppingListTitle').getBoundingClientRect();
        return t.width===0 && Math.abs((m.top+m.bottom)-(n.top+n.bottom))<=3;
      }); assert.equal(aligned,true);
      if(process.env.MAKOLET_RELEASE_LAYOUT)await profile.screenshot({path:process.env.MAKOLET_RELEASE_LAYOUT});
      await trash.click(); await profile.getByRole('heading',{name:'למחוק את "ירקנייה"?'}).waitFor();
      if(process.env.MAKOLET_RELEASE_CONFIRM)await profile.screenshot({path:process.env.MAKOLET_RELEASE_CONFIRM});
      await profile.locator('#confirmDeleteCancelBtn').click(); await row(profile,'מלפפונים').waitFor();
      await trash.click(); await profile.locator('#confirmDeleteYesBtn').click();
      await tab(profile,'ירקנייה').waitFor({state:'detached'});
      await profile.locator('#shoppingListSwitcher').waitFor();await tab(profile,'סופר').click(); await row(profile,'לחם').waitFor();
      await profile.waitForFunction(()=>window.__fixtureWrites?.some(x=>x.path.endsWith('/list-produce/items')&&x.type==='removed'));
      assert.equal(await tab(profile,'מאפייה').count(),1);
    } finally { await profile.close(); }
  });

  await t.test('an owner can create a list, reject duplicate names, and move focus with the list tabs', async () => {
    const owner = await scenarioPage('owner');
    try {
      await row(owner,'לחם').waitFor();
      const editor = owner.locator('#newShoppingListDialog');
      const input = editor.locator('#newShoppingListName');
      const submit = editor.locator('#submitNewShoppingListBtn');
      await showOverview(owner);await owner.locator('#newShoppingListBtn').click();
      await input.fill('סופר');
      await submit.click();
      await editor.getByText('יש לבחור שם אחר לרשימה.', {exact:true}).waitFor();
      await input.fill('קניות לשבוע');
      await submit.click();
      await owner.waitForFunction(()=>document.querySelector('#activeShoppingListTitle').textContent==='קניות לשבוע');
      await showOverview(owner);await owner.locator('#newShoppingListBtn').click();
      await input.fill('קניות לשבוע');
      await submit.click();
      await editor.getByText('כבר קיימת רשימה בשם זה.', {exact:true}).waitFor();
      await editor.locator('#cancelNewShoppingListBtn').click();
      await tab(owner,'קניות לשבוע').focus();
      await tab(owner,'קניות לשבוע').press('Enter');
      await owner.locator('#groceryBackBtn').click();
      assert.equal(await tab(owner,'קניות לשבוע').evaluate(el=>el===document.activeElement),true);
      await owner.evaluate(() => window.__fixtureMember({role:'shared',lists:{'list-produce':'view'}}));
      await tab(owner,'ירקנייה').click();
      await row(owner, 'מלפפונים').waitFor();
      assert.equal(await tab(owner, 'קניות לשבוע').count(),0,'new lists are not implicitly shared');
    } finally { await owner.close(); }
  });

  await t.test('catalog owners can add, detect duplicates, edit and delete; shopping autocomplete works by keyboard', async () => {
    const owner = await scenarioPage('owner');
    try {
      await row(owner, 'לחם').waitFor();
      await goDrawer(owner,'catalog');
      await owner.getByText('תפוחים', {exact:true}).waitFor();
      await owner.locator('#openAddCatalogProductBtn').click();
      const form = owner.locator('#catalogFormModal');
      const name = form.locator('#catalogNameInput');
      const category = form.locator('#catalogCategoryInput');
      const save = form.locator('#catalogFormSubmitBtn');
      await name.fill('תפוחים'); await save.click();
      await form.getByText(/כבר קיים בקטלוג/).waitFor();
      await name.fill('עגבניות שרי'); await category.fill('ירקות'); await save.click();
      await owner.getByRole('button',{name:'ערוך את עגבניות שרי'}).click();
      await name.fill('עגבניות אדומות'); await category.fill('ללא קטגוריה'); await save.click();
      await owner.getByText('עגבניות אדומות', {exact:true}).waitFor();
      await goDrawer(owner,'shopping');
      await owner.locator('#openAddShoppingItemBtn').click();
      const item = owner.locator('#itemNameInput');
      await item.fill('עגב');
      await owner.getByRole('option',{name:/עגבניות אדומות/}).waitFor();
      await item.press('ArrowDown');
      await item.press('ArrowUp');
      await item.press('Enter');
      assert.equal(await item.inputValue(),'עגבניות אדומות');
      await item.fill('תפ');
      await owner.getByRole('option',{name:/תפוחים/}).waitFor();
      await item.press('Escape');
      assert.equal(await owner.locator('#catalogSuggestionsBox').isVisible(),false);
      await owner.locator('#shoppingFormModal').getByRole('button',{name:/סגור/}).click();
      await goDrawer(owner,'catalog');
      await owner.getByRole('button',{name:'הסר את עגבניות אדומות מהקטלוג'}).click();
      await owner.locator('#confirmDeleteYesBtn').click();
      await owner.getByText('עגבניות אדומות', {exact:true}).waitFor({state:'detached'});
    } finally { await owner.close(); }
  });

  await t.test('failed item writes roll back on screen and retry the same row', async () => {
    const owner = await scenarioPage('owner');
    try {
      const bread = row(owner,'לחם');
      await bread.waitFor();
      const check = bread.locator('.row-checkbox');
      const banner = owner.locator('#globalErrorBanner');
      const retry = banner.locator('#globalRetryBtn');
      await owner.evaluate(() => { window.__fixtureFailNextWrite = true; });
      await check.click();
      await banner.waitFor();
      assert.equal(await check.isChecked(), false);
      await retry.click();
      await owner.waitForFunction(() => document.querySelector('.shopping-row[data-id=bread] input')?.checked === true);
      assert.equal(await banner.isVisible(), false);
      const eggs = row(owner,'ביצים');
      await owner.evaluate(() => { window.__fixtureFailNextWrite = true; });
      await eggs.getByRole('button',{name:'הגדל כמות'}).click();
      await banner.waitFor();
      assert.equal(await eggs.locator('.row-qty-val').innerText(),'2');
      await retry.click();
      await eggs.getByText('3',{exact:true}).waitFor();
      assert.equal(await banner.isVisible(), false);
    } finally { await owner.close(); }
  });

  await t.test('fast setup displays one region-specific script including Google and domain', async () => {
    const p=await scenarioPage('owner');
    try {
      await p.setViewportSize({width:1280,height:910});
      await p.goto(new URL('setup.html',pageUrl).href);
      assert.equal(await p.locator('#copyCloudSetup').isDisabled(),true);
      await p.locator('#cloudShellRegion').selectOption('europe-west1');
      const script=p.locator('#cloudSetupText');await script.waitFor();
      assert.match(await script.inputValue(),/location='europe-west1'/);
      assert.match(await script.inputValue(),/firebase deploy --only firestore:rules/);
      assert.match(await script.inputValue(),/billingEnabled/);
      assert.match(await script.inputValue(),/firebase deploy --only auth/);
      assert.match(await script.inputValue(),/updateMask=authorizedDomains/);
      assert.equal(await p.locator('[data-copy-rules], #wizardControls').count(),0);
      if(process.env.GROCERY_CAPTURES)await p.screenshot({path:`${process.env.GROCERY_CAPTURES}/makolet-fast-setup.png`,animations:'disabled',fullPage:true});
    } finally {await p.close();}
  });

  await t.test('fast setup accepts public Web config and removes stale connection links', async () => {
    const page = await scenarioPage('owner');
    try {
      await page.goto(new URL('setup.html',pageUrl).href);
      const field=page.locator('#webConfig'), check=page.locator('#configForm button'), link=page.locator('#openSetup');
      await field.waitFor();
      assert.equal(await link.isVisible(),false);
      await field.fill('{"private_key":"example only"}');await check.click();
      await page.locator('#configFeedback').getByText(/בלי סודות/).waitFor();
      await field.fill('const firebaseConfig = { apiKey: "A_FAKE_CLIENT_KEY_FOR_TEST_ONLY", projectId: "wizard-project", appId: "1:123456:web:abc123", authDomain: "wizard-project.firebaseapp.com" };');
      await check.click();
      await page.locator('#configFeedback').getByText(/wizard-project/).waitFor();
      const href=await link.getAttribute('href');
      const fromLink=JSON.parse(new URLSearchParams(new URL(href).hash.slice(1)).get('firebase-setup'));
      assert.equal(fromLink.projectId,'wizard-project');
      const both={version:1,config:fromLink,collections:{shopping:'grocery_shopping_list',catalog:'grocery_product_catalog'},native:{appId:'1:123456:android:ab123',apiKey:'A_FAKE_ANDROID_KEY_FOR_TEST_ONLY'}};
      await field.fill(JSON.stringify(both));await check.click();
      await page.locator('#configFeedback').getByText(/wizard-project/).waitFor();
      const connection=JSON.parse(new URLSearchParams(new URL(await link.getAttribute('href')).hash.slice(1)).get('firebase-setup'));
      assert.deepEqual(connection,both);
      both.native.appId='1:99999:android:ab123';await field.fill(JSON.stringify(both));await check.click();
      await page.locator('#configFeedback').getByText(/אינן מאותו פרויקט/).waitFor();
      assert.equal(await link.isVisible(),false);
      await field.fill('');assert.equal(await link.isVisible(),false);
    } finally {await page.close();}
  });

  assert.deepEqual(errors, []);
  coverage.push(...await page.coverage.stopJSCoverage());
  reportCoverage(t, coverage, pageUrl);
  if (process.env.GROCERY_BROWSER_COVERAGE_PATH) await writeFile(process.env.GROCERY_BROWSER_COVERAGE_PATH, JSON.stringify({ pageUrl, coverage }));
});
