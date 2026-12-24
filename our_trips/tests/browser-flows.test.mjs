// From the repository root with Node 22 or later:
// npm install --prefix our_trips/tests --no-save --package-lock=false playwright@1.66.0
// our_trips/tests/node_modules/.bin/playwright install chromium
// node --test our_trips/tests/browser-flows.test.mjs
// CHROME_BIN optionally selects a system Chromium.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import test from 'node:test';
import { chromium } from 'playwright';

const appPath = '/family_trips/our_trips/';
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const gear = 'gear_0_0_A_0';
const thinTailwind = `window.tailwind = {}; const style = document.createElement('style');style.textContent='.hidden{display:none!important}.flex{display:flex}.flex-col{flex-direction:column}.translate-y-full{transform:translateY(100%)}.opacity-0{opacity:0}.pointer-events-none{pointer-events:none}.pointer-events-auto{pointer-events:auto}.overflow-y-auto{overflow-y:auto}';document.head.appendChild(style);`;
const firebase = {
  'firebase-app.js': `export const initializeApp = (options, name) => ({ options, name });`,
  'firebase-auth.js': `
    export const browserLocalPersistence = {}, indexedDBLocalPersistence = {}, browserPopupRedirectResolver = {};
    export const initializeAuth = app => ({ app });
    export class GoogleAuthProvider { setCustomParameters() {} }
    export function onIdTokenChanged(auth, next) {
      auth.notify = next;
      const send = () => {
        const profile = window.__fixtureProfile ?? JSON.parse(sessionStorage.getItem('test-google-profile'));
        auth.currentUser = profile ? { ...profile, getIdTokenResult: async () => ({ signInProvider: profile.provider || 'google.com' }) } : null;
        auth.notify?.(auth.currentUser);
      };
      window.__testGoogleAccount = profile => { window.__fixtureProfile = profile; sessionStorage.setItem('test-google-profile', JSON.stringify(profile)); send(); };
      queueMicrotask(send);
      return () => { auth.notify = null; };
    }
    export const signInWithPopup = async auth => window.__testGoogleAccount(window.__signInAs);
  `,
  'firebase-firestore.js': `
    export const getFirestore = app => ({ app });
    export const doc = (db, ...path) => ({ db, path });
    const rpc = async (ref, action, body) => {
      const res = await fetch('/family_trips/our_trips/_fixture_rpc', { method: 'POST', body: JSON.stringify({ project: ref.db.app.options.projectId, path: ref.path, action, body }) });
      if (!res.ok) throw new Error('Synthetic error');
      return res.json();
    };
    const snapshot = (data, metadata = { fromCache:false, hasPendingWrites:false }) => ({ data: () => data || undefined, metadata });
    export function onSnapshot(ref, options, next, fail) {
      let closed = false;
      (window.__listeners ??= []).push({ path: ref.path, deliver: (data, metadata) => next(snapshot(data, metadata)) });
      rpc(ref, 'listen').then(result => { if (!closed) next(snapshot(result)); }, error => { if (!closed) fail(error); });
      return () => { closed = true; (window.__closed ??= []).push(ref.path); };
    }
    export const getDocFromServer = async ref => snapshot(await rpc(ref, 'get'));
    export const updateDoc = async (ref, body) => { await rpc(ref, 'update', body); };
    export async function setDoc(ref, body) {
      const result = await rpc(ref, 'write', body);
      for (const item of window.__listeners || []) if (item.path.join('/') === ref.path.join('/')) item.deliver(result);
    }
  `,
};

// Separate JSON fixtures are served by the local test server, not published.
const legacyId = 'euro-rv-2027';
const realManifest = JSON.parse(readFileSync(new URL('../trips/index.json', import.meta.url), 'utf8'));
const realTrip = JSON.parse(readFileSync(new URL('../trips/euro-rv-2027.json', import.meta.url), 'utf8'));
const italy=JSON.parse(readFileSync(new URL('../trips/italy-2026.json', import.meta.url),'utf8'));
const fixtureOption = (title, lat, lng, type) => ({
  title, lat, lng, type, desc: 'Synthetic activity', tags: ['Fixture'], wikiTopics: [],
  mapLink: 'https://example.test/activity',
  logistics: { travelTime: '10m', rvAccess: 'Fixture access', strollerOrCarrier: 'Fixture gear', packingList: ['Water'] },
  gfEats: [{ name: 'Fixture picnic', lat, lng, type: 'Picnic', note: 'Synthetic only', mapLink: 'https://example.test/food' }],
});
const day = (dayLabel, title, lat, lng, globalIndex) => ({
  dayLabel, globalIndex,
  optionA: fixtureOption(title, lat, lng, 'Nature'),
  optionB: fixtureOption(`${title} museum`, lat, lng, 'Action'),
});
const camp = (id, shortName, lat, lng, days) => ({
  id, shortName, title: `${shortName} fixture`, days,
  campSite: { name: `${shortName} campground`, lat, lng, mapLink: 'https://example.test/camp',
    hospital: { name: `${shortName} clinic`, address: '1 Fixture Way', mapLink: 'https://example.test/clinic' } },
});
const shortTrip = [camp('arctic', 'Tromsø', 69.65, 18.96, [day('First morning', 'Harbor walk & lookout <outdoors>', 69.65, 18.96, 0)])];
const longTrip = ['Kobe', 'Nara', 'Kyoto', 'Otsu', 'Kanazawa'].map((name, i) => {
  const days = [day(`Stage ${i + 1}`, `${name} morning`, 34.7 + i * 0.5, 135.2 + i * 0.3, i)];
  if (i === 4) days.push(day('Final afternoon', 'Garden visit', 36.57, 136.65, 5));
  return camp(`jp-${i}`, name, days[0].optionA.lat, days[0].optionA.lng, days);
});
const itinerary = (id, title, dateLabel, camps) => ({ version: 2, mediaSync: true, id, title, dateLabel, camps });
const incompleteCamps = structuredClone(shortTrip);
delete incompleteCamps[0].days[0].optionA;
shortTrip[0].days[0].optionA.wikiTopics.push('Fixture common topic');
longTrip[0].days[0].optionA.wikiTopics.push('Fixture common topic');
const mediaTrip = structuredClone(shortTrip);
mediaTrip[0].days[0].optionA.wikiTopics = ['Fixture landscape', 'Fixture missing', 'Fixture broken'];
mediaTrip[0].days[0].optionB.wikiTopics = ['Fixture landscape'];
const noHospital = structuredClone(shortTrip);
delete noHospital[0].campSite.hospital;
const tripFixtures = new Map([
  [legacyId, realTrip],
  [italy.id, italy],
  ['short-trip', itinerary('short-trip', 'Arctic Weekend', 'Feb 3–4', shortTrip)],
  ['long-trip', itinerary('long-trip', 'Japan Round Trip', 'Oct 5–20', longTrip)],
  ['media-trip', itinerary('media-trip', 'Media Fixture', 'Feb 3–4', mediaTrip)],
  ['no-hospital', itinerary('no-hospital', 'Trip Without a Clinic', 'Feb 3–4', noHospital)],
  ['missing-activity', itinerary('missing-activity', 'Missing Activity', 'Feb 3–4', incompleteCamps)],
  ['bad-wrapper', { camps: shortTrip }],
  ['empty-trip', itinerary('empty-trip', 'Empty Itinerary', 'Feb 3–4', [])],
  ['malformed', null],
]);
const testManifest = { ...realManifest, trips: [...tripFixtures].map(([id, trip]) => ({ id, label: trip?.title || id })) };

const plannerTitle = page => page.locator('#content-area h2').first();
const checklist = page => page.locator('#content-area button[data-itemkey]').first();
const sourceConfig = { projectId: 'family-fixture', apiKey: 'synthetic_key_with_20_chars' };
const owner = { uid: 'owner-fixture', email: 'owner@example.test', emailVerified: true };
const member = { uid: 'member-fixture', email: 'member@example.test', emailVerified: true };

await test('RV app and sharing flow run against isolated browser and service fixtures', { timeout: 60_000 }, async t => {
  const log = [], blockedGroceryRequests = [], documents = new Map([
    ['grocery_access_members/owner@example.test', { email: owner.email, role: 'owner', authUid: owner.uid }],
    ['grocery_access_members/member@example.test', { email: member.email, role: 'member', access: 'write' }],
  ]);
  const asset = new Set(['src/itineraries.js','src/rv-cloud.js','src/trip-family-config.js','src/rv-cloud-lifecycle.js','src/partner-checklists.js','src/side-menu.js','src/install.js','src/celiac-card.js','src/planner-map.js','src/plan-card.js','src/trip-media-cache.js','styles.css']);
  const server = createServer(async (request, response) => {
    try {
      const target = new URL(request.url, 'http://fixture.test');
      const relative = target.pathname.slice(appPath.length);
      if (request.method === 'POST' && relative === '_fixture_rpc') {
        let raw = ''; for await (const chunk of request) raw += chunk;
        const entry = JSON.parse(raw);
        assert.equal(entry.project, sourceConfig.projectId);
        const key = entry.path.join('/');
        assert.match(key, /^(grocery_access_members\/[a-z-]+@example\.test|rv_trip_checklists\/[a-z0-9-]+)$/);
        log.push(entry);
        const prior = documents.get(key);
        if (entry.action === 'update') documents.set(key, { ...prior, ...entry.body });
        if (entry.action === 'write') documents.set(key, { checklist: { ...prior?.checklist, ...entry.body.checklist } });
        return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(documents.get(key) ?? null));
      }
      if (request.method !== 'GET') return response.writeHead(404).end();
      if (target.pathname === '/family_trips/RV_August_2027/') return response.writeHead(200,{'Content-Type':'text/html'}).end(await readFile(new URL('../../RV_August_2027/index.html',import.meta.url)));
      if (target.pathname.startsWith('/family_trips/grocery_management/')) {
        blockedGroceryRequests.push(target.pathname);
        return response.writeHead(404).end();
      }
      if (['/family_trips/shared/firebase-client.js','/family_trips/shared/firebase-workspace-registry.js'].includes(target.pathname))
        return response.writeHead(200, {'Content-Type':'text/javascript'}).end(await readFile(new URL('../../' + target.pathname.slice('/family_trips/'.length), import.meta.url)));
      if (!target.pathname.startsWith(appPath)) return response.writeHead(404).end();
      if (relative === '') return response.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
      if (asset.has(relative)) return response.writeHead(200, {'Content-Type': relative.endsWith('.css') ? 'text/css' : 'text/javascript'}).end(await readFile(new URL('../' + relative, import.meta.url)));
      if (relative === 'trips/index.json') return response.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify(testManifest));
      const match = /^trips\/([a-z0-9-]+)\.json$/.exec(relative);
      if (match && tripFixtures.has(match[1])) return response.writeHead(200, {'Content-Type':'application/json'}).end(tripFixtures.get(match[1]) ? JSON.stringify(tripFixtures.get(match[1])) : '{ broken JSON');
      return response.writeHead(404).end();
    } catch (err) { response.writeHead(500).end(err.message); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
  t.after(() => browser.close());
  async function context({ seedConfig = true, blockSdk = false, width = 680, media = null } = {}) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
    await ctx.addInitScript(({ config, media }) => {
      if (media) {
        Math.random = () => 0;
      }
      for (const id of ['short-trip','long-trip','no-hospital']) localStorage.setItem(`rv_trip_${id}:rv_sync_completed`,'true');
      localStorage.setItem('rv_sync_completed','true');
      window.__installTest = [];
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
        register(url) { window.__installTest.push(url); return Promise.resolve({ fixture: true }); }
      }});
      if (config) localStorage.setItem('grocery_custom_firebase_config',JSON.stringify(config));
    }, { config: seedConfig ? sourceConfig : null, media });
    await ctx.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.hostname === 'unpkg.com' && url.pathname.endsWith('/leaflet.js')) {
        const leaflet = `
          const sample = window.__mapFixture = {pins: [], centers: [], bounds: [], removed: 0, resized: 0};
          const layer=()=>({addTo(){return this},bindTooltip(title){this.title=title;return this},on(event,fn){this[event]=fn;return this}});
          window.L={
            map:()=>({setView(coords,z){sample.centers.push([coords,z]);return this},fitBounds(box){sample.bounds.push(box)},invalidateSize(){sample.resized++},removeLayer(){sample.removed++}}),
            control:{zoom:layer},tileLayer:layer,marker:(coords,options)=>{const item=Object.assign(layer(),{coords,icon:options.icon.html});sample.pins.push(item);return item;},divIcon:x=>x
          };`;
        return route.fulfill({contentType:'text/javascript',body:leaflet});
      }
      if (url.hostname === 'cdn.tailwindcss.com') return route.fulfill({contentType:'text/javascript',body: process.env.RV_TEST_TAILWIND ? readFileSync(process.env.RV_TEST_TAILWIND,'utf8') : thinTailwind});
      if (!blockSdk && url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/10.14.1/')) {
        const body = firebase[url.pathname.split('/').at(-1)];
        if (body) return route.fulfill({contentType:'text/javascript',body,headers:{'Access-Control-Allow-Origin':'*'}});
      }
      return route.abort();
    });
    const page=await ctx.newPage(); page.setDefaultTimeout(6000);
    const errors=[]; page.on('pageerror', error=>errors.push(error.message));
    return {ctx,page,errors};
  }
  const go = (page, trip) => page.goto(origin+appPath+(trip ? '?trip='+trip : ''));
  const hub = page => page.locator('#nav-btn-hub').click();
  const planner = page => page.locator('#nav-btn-planner').click();
  const config = page => page.locator('#rv-use-family').click();
  const status = page => page.locator('#sync-status-msg');
  async function menu(page) {
    const dialog=page.getByRole('dialog',{name:'Trip menu'});
    if (!await dialog.isVisible()) await page.getByRole('button',{name:'Menu',exact:true}).click();
    await dialog.waitFor();
  }
  async function select(page,id) {
    await menu(page);
    await Promise.all([page.waitForURL(url=>url.searchParams.get('trip')===id),page.locator('#itinerary-select').selectOption(id)]);
    await plannerTitle(page).waitFor();
  }
  async function signIn(page, user) {
    await page.evaluate(user=>{window.__signInAs=user;},user);
    await page.locator('#rv-sign-in').click();
  }
  async function grantUI(page, value) {
    await menu(page);
    const form=page.locator('#rv-share-form');
    await form.locator('input').fill(member.email);
    await form.locator(`button[value="${value}"]`).click();
    await form.getByText(value==='grant' ? 'Access granted to all RV trips.' : 'RV access revoked. Grocery sharing is unchanged.').waitFor();
  }
  async function ready(page) { await status(page).getByText('Connected. Checklist for this trip.', {exact:true}).waitFor({state:'attached'}); }
  async function saved(page) { await status(page).getByText('Saved to this trip.', {exact:true}).waitFor({state:'attached'}); }

  await t.test('RV prepares its own weather and image cache and can refresh it manually', async () => {
    const {ctx,page,errors}=await context({seedConfig:false,blockSdk:true,width:390,media:true});
    const namespace = 'rv_trip_media-trip:';
    const image = 'https://images.example.test/landscape.svg';
    const brokenImage = 'https://images.example.test/broken.svg';
    const wikiCalls = [];
    let releaseWiki;
    const wikiGate = new Promise(resolve => { releaseWiki = resolve; });
    let releaseImages;
    const imageGate = new Promise(resolve => { releaseImages = resolve; });
    try {
      await ctx.route('https://en.wikipedia.org/w/api.php?**', async route => {
        wikiCalls.push(new URL(route.request().url()).searchParams.get('titles'));
        await wikiGate;
        return route.fulfill({json:{query:{pages:{
          1:{title:'Fixture landscape',original:{source:image}},
          2:{title:'Fixture missing'},
          3:{title:'Fixture broken',original:{source:brokenImage}},
        }}},headers:{'Access-Control-Allow-Origin':'*'}});
      });
      await ctx.route(image, async route => {
        await imageGate;
        return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="160"><rect width="360" height="160" fill="#2563eb"/><path d="M0 160L110 45 190 119 250 66 360 160Z" fill="#bfdbfe"/></svg>'});
      });
      await ctx.route(brokenImage, route => route.abort());
      await go(page,'media-trip');
      const percentage = page.locator('#sync-percentage');
      const syncStatus = page.locator('#sync-status-text');
      const indicator = page.locator('#sync-status-indicator');
      const cache = key => page.evaluate(key => localStorage.getItem(key), namespace+key);
      await syncStatus.getByText('Downloading Images...', {exact:true}).waitFor();
      assert.equal(await percentage.innerText(), '10%');
      assert.equal(await cache('rv_sync_completed'), null);
      assert.deepEqual(JSON.parse(await cache('rv_w_0_0')), { temp:18, icon:'fa-sun text-amber-400' });
      assert.match(await indicator.innerText(), /syncing/i);
      if (process.env.RV_TEST_SCREENSHOTS) await page.screenshot({path:process.env.RV_TEST_SCREENSHOTS+'/rv-cache-progress.png',animations:'disabled'});
      releaseWiki();
      // Keep an image pending so the post-query value cannot be hidden by Sync Complete.
      await syncStatus.getByText('Preloading Images...', {exact:true}).waitFor();
      assert.equal(await percentage.innerText(), '100%');
      assert.equal(await page.locator('#sync-progress-bar').evaluate(bar => bar.style.width), '100%');
      assert.equal(await cache('rv_sync_completed'), null);
      releaseImages();
      await syncStatus.getByText('Sync Complete!', {exact:true}).waitFor();
      assert.equal(await percentage.innerText(), '100%');
      assert.equal(await cache('rv_sync_completed'), 'true');
      assert.equal(await cache('rv_img_Fixture landscape'), image);
      assert.equal(await cache('rv_img_Fixture missing'), 'null');
      assert.equal(await page.evaluate(() => localStorage.getItem('rv_img_Fixture landscape')), null);
      await indicator.getByText('Cache Ready', {exact:true}).waitFor();
      await page.waitForFunction(image => [...document.querySelectorAll('#content-area img')].some(img => img.src === image && img.naturalWidth > 0),image);
      await page.reload();
      await indicator.getByText('Cache Ready', {exact:true}).waitFor();
      assert.equal(wikiCalls.length, 1, 'cached launch does not query Wikipedia');
      await hub(page);
      const refresh = page.getByRole('button', {name:'Sync Data', exact:true});
      await refresh.evaluate(button => { button.click(); button.click(); });
      await syncStatus.getByText('Sync Complete!', {exact:true}).waitFor();
      assert.equal(await percentage.innerText(), '100%');
      assert.deepEqual(wikiCalls, Array(2).fill('Fixture landscape|Fixture missing|Fixture broken'));
      assert.deepEqual(errors, []);
    } finally { releaseWiki(); releaseImages(); await ctx.close(); }
  });

  await t.test('Our Trips shows the Italy deck with one or three plans, mapped public locations, and no RV-only options', async () => {
    const {ctx,page,errors}=await context({seedConfig:false,blockSdk:true,width:390});
    try {
      const before=log.length;
      await page.goto(origin+'/family_trips/RV_August_2027/?trip=italy-2026#sample');
      await page.waitForURL(u=>u.pathname===appPath&&u.searchParams.get('trip')==='italy-2026'&&u.hash==='#sample');
      await plannerTitle(page).waitFor();
      assert.equal(await page.title(),'Italy Family Trip | Our Trips');
      assert.equal(await page.locator('#itinerary-date').textContent(),'May 27–Jun 7, 2026');
      assert.equal(await page.locator('#itinerary-transport').textContent(),'Car');
      assert.equal(await page.getByText(/Archived itinerary/).count(),1);
      assert.equal(await page.locator('#toggle-B').isVisible(),false);
      assert.equal(await page.locator('#toggle-C').isVisible(),false);
      assert.equal(await page.locator('#nav-btn-map').isVisible(),true);
      await page.locator('#nav-btn-map').click();
      assert.equal(await page.locator('#tab-map').isVisible(),true);
      const { centers, pins } = await page.evaluate(() => window.__mapFixture);
      assert.deepEqual(centers, [[[45.63, 8.72306], 8]]);
      assert.equal(pins.filter(pin => pin.icon.includes('fa-home')).length, italy.camps.length);
      assert.ok(pins.some(pin => pin.icon.includes('fa-leaf')), 'an Italian activity has a marker');
      await planner(page);
      assert.equal(await page.locator('#content-area a[href=""]').count(),0);
      assert.equal(await page.getByText('RV Access',{exact:true}).count(),0);
      assert.equal(await checklist(page).isDisabled(),true);
      await page.locator('#camp-nav button').nth(1).click();
      await page.locator('#day-nav button').nth(1).click();
      await page.locator('#toggle-C').click();
      assert.match(await plannerTitle(page).textContent(),/Alpacas/);
      assert.match(await checklist(page).getAttribute('data-itemkey'),/_C_/);
      assert.equal(await page.locator('#content-area a').filter({hasText:'Aosta-Pila Gondola'}).count(),1);
      await hub(page);
      assert.equal(await page.getByRole('button',{name:'Flights',exact:true}).isVisible(),false);
      assert.equal(await page.getByRole('button',{name:'RV Specs',exact:true}).isVisible(),false);
      await planner(page); await select(page,legacyId);
      assert.equal(await page.locator('#nav-btn-map').isVisible(),true);
      assert.equal(await page.locator('#toggle-C').isVisible(),false);
      assert.equal(await page.locator('#toggle-B').isVisible(),true);
      assert.equal(log.length,before);
      if(process.env.RV_TEST_SCREENSHOTS) {
        await select(page,'italy-2026');
        await menu(page);
        await page.screenshot({path:process.env.RV_TEST_SCREENSHOTS+'/our-trips-picker.png',animations:'disabled'});
        await page.getByRole('button',{name:'Close menu'}).click();
        await page.locator('#camp-nav button').nth(1).click();
        await page.locator('#day-nav button').nth(1).click();
        await page.locator('#toggle-C').click();
        await page.screenshot({path:process.env.RV_TEST_SCREENSHOTS+'/italy-three-options.png',animations:'disabled'});
      }
      assert.deepEqual(errors,[]);
    } finally {await ctx.close();}
  });

  await t.test('maps the active itinerary and preserves filtering, marker details and map re-entry', async () => {
    const {ctx,page,errors}=await context({seedConfig:false,blockSdk:true});
    try {
      await go(page,'short-trip'); await plannerTitle(page).waitFor();
      await page.locator('#nav-btn-map').click();
      const ink=()=>page.evaluate(()=>({centers:window.__mapFixture.centers,pins:window.__mapFixture.pins.length,removed:window.__mapFixture.removed,resized:window.__mapFixture.resized}));
      const viewed=await ink();
      assert.deepEqual(viewed.centers, [[[shortTrip[0].campSite.lat,shortTrip[0].campSite.lng],8]]);
      assert.equal(viewed.pins>2,true);
      await page.evaluate(()=>window.__mapFixture.pins.find(p=>p.icon.includes('fa-leaf')).click());
      assert.match(await page.locator('#bottom-sheet-content h2').textContent(), /Harbor walk/);
      await page.locator("#drag-handle-area button").click();
      await planner(page); await page.locator('#nav-btn-map').click();
      assert.equal((await ink()).resized,1);
      const before=await ink();
      await page.locator('#map-camp-filters button').first().click();
      const after=await ink();
      assert.equal(after.pins,before.pins);
      assert.equal(after.removed>before.removed,true);
      await select(page,'long-trip');
      await page.locator('#nav-btn-map').click();
      assert.deepEqual((await ink()).centers, [[[longTrip[0].campSite.lat,longTrip[0].campSite.lng],8]]);
      assert.equal(await page.locator('#map-camp-filters button').count(),5);
      assert.deepEqual(errors,[]);
    } finally {await ctx.close();}
  });

  await t.test('Celiac card wording and English reset survive language changes and reopening', async () => {
    const {ctx,page,errors}=await context({seedConfig:false,blockSdk:true});
    try {
      await go(page,'short-trip'); await plannerTitle(page).waitFor(); await hub(page);
      const open=page.getByRole('button',{name:/Celiac Cards/i});
      const title=page.locator('#gf-card-content h4');
      await open.click();
      assert.equal(await title.textContent(),'Strict Celiac Disease');
      assert.match(await page.locator('#gf-card-content p').textContent(),/cross-contamination/);
      await page.locator('#gf-tab-NL').click();
      assert.equal(await title.textContent(),'Strikte Coeliakie');
      assert.match(await page.locator('#gf-card-content p').textContent(),/kruisbesmetting/);
      await page.locator('#gf-tab-DE').click();
      assert.equal(await title.textContent(),'Strenge Zöliakie');
      assert.match(await page.locator('#gf-card-content p').textContent(),/Kreuzkontamination/);
      await page.locator('#gf-modal button[onclick*="forceCloseModal"]').click();
      await open.click();
      assert.equal(await title.textContent(),'Strict Celiac Disease');
      assert.deepEqual(errors,[]);
    } finally {await ctx.close();}
  });

  await t.test('install defaults and attempted worker source remain unchanged at a deep trip URL', async () => {
    const {ctx,page,errors}=await context({seedConfig:false,blockSdk:true});
    try {
      await go(page,'short-trip'); await plannerTitle(page).waitFor();
      await page.waitForFunction(()=>window.__installTest.length===1);
      const result=await page.evaluate(async()=>({
        manifest: await (await fetch(document.querySelector('link[rel="manifest"]').href)).json(),
        worker: await (await fetch(window.__installTest[0])).text(),
      }));
      assert.equal(result.manifest.name,"Our Trips");
      assert.equal(result.manifest.short_name,'Our Trips');
      assert.equal(result.manifest.display,'standalone');
      assert.equal(result.manifest.start_url,page.url());
      assert.equal(result.manifest.icons[0].sizes,'512x512');
      assert.equal(result.manifest.icons[0].type,'image/svg+xml');
      assert.match(result.worker,/skipWaiting/);
      assert.match(result.worker,/clients.claim/);
      assert.match(result.worker,/Offline mode active/);
      assert.deepEqual(errors,[]);
    } finally {await ctx.close();}
  });

  await t.test('Menu opens from every tab, traps and restores focus, and does not reconnect or write', async () => {
    const {ctx,page,errors}=await context({seedConfig:false,blockSdk:true,width:process.env.RV_TEST_SCREENSHOTS ? 390 : 680});
    try {
      const before=log.length;
      await go(page,'short-trip'); await plannerTitle(page).waitFor();
      const opener=page.getByRole('button',{name:'Menu',exact:true});
      const dialog=page.getByRole('dialog',{name:'Trip menu'});
      const close=page.getByRole('button',{name:'Close menu'});
      assert.equal(await dialog.isVisible(),false);
      assert.equal(await page.locator('#rv-app .trip-controls').count(),0);
      assert.equal(await page.locator('#itinerary-select').count(),1);
      assert.equal(await page.locator('#tab-hub #partner-sync-panel').count(),0);
      for (const name of ['planner','map','hub']) {
        await page.locator('#nav-btn-'+name).click();
        await menu(page);
        assert.equal(await opener.getAttribute('aria-expanded'),'true');
        assert.equal(await close.evaluate(el=>el===document.activeElement),true);
        await page.keyboard.press('Tab');
        assert.equal(await dialog.evaluate(el=>el.contains(document.activeElement)),true);
        if(name==='planner' && process.env.RV_TEST_SCREENSHOTS) await page.screenshot({path:process.env.RV_TEST_SCREENSHOTS+'/drawer-guest.png',animations:'disabled'});
        if(name==='planner') await page.keyboard.press('Escape');
        else if(name==='map') {
          const bounds=await dialog.boundingBox();
          if (bounds.x>2) await page.mouse.click(2,100);
          else {
            // Full-width phone drawer has no clickable backdrop. Tap inside without closing.
            await page.mouse.click(2,100);
            assert.equal(await dialog.isVisible(),true);
            await close.click();
          }
        }
        else await close.click();
        await dialog.waitFor({state:'hidden'});
        await page.waitForFunction(()=>document.activeElement?.id==='rv-menu-open' && document.activeElement.getAttribute('aria-expanded')==='false');
        assert.equal(await opener.getAttribute('aria-expanded'),'false');
      }
      await planner(page);
      if(process.env.RV_TEST_SCREENSHOTS) await page.screenshot({path:process.env.RV_TEST_SCREENSHOTS+'/drawer-closed.png',animations:'disabled'});
      await go(page,'unlisted');
      await page.getByRole('alert').getByText(/Open Menu/).waitFor();
      await select(page,'long-trip');
      assert.equal(await page.locator('#camp-nav button').count(),5);
      assert.equal(log.length,before);
      assert.deepEqual(errors,[]);
    } finally {await ctx.close();}
  });

  await t.test('no Firebase required for public trip switching, fields, legacy Flights and validation', async () => {
    const {ctx,page,errors}=await context({seedConfig:false,blockSdk:true,width:process.env.RV_TEST_SCREENSHOTS ? 390 : 680});
    try {
      const before=log.length;
      await go(page);
      await plannerTitle(page).waitFor();
      assert.equal(await page.locator('#itinerary-title').textContent(), realTrip.title);
      assert.equal(await page.locator('#itinerary-date').textContent(), realTrip.dateLabel);
      assert.equal(await checklist(page).isDisabled(),true);
      assert.match(await page.locator('[data-checklist-hint]').first().textContent(), /View only/);
      await hub(page);
      await page.getByRole('button',{name:'Flights',exact:true}).click();
      assert.equal(await page.locator('[data-trip-text="flight.number"]').textContent(),realTrip.flight.number);
      await page.locator('#flight-modal button[onclick*="forceCloseModal"]').click();
      await planner(page);
      await select(page,'short-trip');
      assert.equal(await page.locator('#camp-nav button').count(),1);
      assert.match(await plannerTitle(page).textContent(),/Harbor walk & lookout <outdoors>/);
      assert.equal(await page.locator('outdoors').count(),0);
      assert.match(await page.locator('#emergency-area').textContent(),/Tromsø clinic/);
      await select(page,'long-trip');
      assert.equal(await page.locator('#camp-nav button').count(),5);
      await page.locator('#camp-nav button').last().click();
      await page.locator('#day-nav button').last().click();
      await page.locator('#toggle-B').click();
      assert.match(await plannerTitle(page).textContent(),/Garden visit museum/);
      assert.equal(await checklist(page).isDisabled(),true);
      if (process.env.RV_TEST_SCREENSHOTS) {
        await page.screenshot({path: process.env.RV_TEST_SCREENSHOTS + '/guest-trip.png',animations:'disabled'});
        await checklist(page).scrollIntoViewIfNeeded();
        await page.screenshot({path: process.env.RV_TEST_SCREENSHOTS + '/guest-checklist.png',animations:'disabled'});
      }
      await page.reload();
      await plannerTitle(page).waitFor();
      assert.equal(await page.evaluate(()=>localStorage.getItem('rv_trip_long-trip:rv_app_state')),null);
      assert.equal(log.length,before);
      for (const id of ['empty-trip','missing-activity','malformed','unlisted']) {
        await go(page,id); await page.getByRole('alert').waitFor();
        assert.equal(await plannerTitle(page).count(),0);
      }
      assert.equal(log.length,before);
      assert.deepEqual(errors,[]);
    } finally { await ctx.close(); }
  });

  await t.test('owner can opt in a grocery member once; saves survive reload and stay separate by trip', async () => {
    const alice=await context(), admin=await context();
    try {
      const {page}=alice;
      await go(page,'short-trip'); await plannerTitle(page).waitFor(); await menu(page); await config(page); await signIn(page,member);
      await status(page).getByText(/has not been shared/).waitFor();
      assert.equal(await page.locator('#rv-share-form').isVisible(),false);
      assert.equal(log.some(entry=>entry.path[0]==='rv_trip_checklists'),false);
      const other=admin.page;
      await go(other,'short-trip'); await plannerTitle(other).waitFor(); await menu(other); await config(other); await signIn(other,owner);
      await ready(other);
      assert.equal(documents.has('rv_trip_checklists/short-trip'),false);
      assert.equal(log.some(entry=>entry.action==='write'),false);
      if (process.env.RV_TEST_SCREENSHOTS) {
        await other.setViewportSize({width: 390, height: 844});
        await other.locator('#rv-share-form').scrollIntoViewIfNeeded();
        await other.screenshot({path: process.env.RV_TEST_SCREENSHOTS + '/drawer-owner.png',animations:'disabled'});
      }
      // Switching Grocery to another workspace in another tab does not move this RV project's data.
      const groceryTab = await other.context().newPage();
      await groceryTab.goto(origin + appPath);
      await groceryTab.evaluate(config => {
        const collections = {shopping:'grocery_shopping_list',catalog:'grocery_product_catalog'};
        localStorage.setItem('grocery_workspaces_v1', JSON.stringify({version:1,active:'unrelated-project',entries:[
          {config,collections,source:'previous'},
          {config:{...config,projectId:'unrelated-project',authDomain:'unrelated-project.firebaseapp.com'},collections,source:'manual'},
        ]}));
      }, sourceConfig);
      await groceryTab.close();
      await ready(other);
      await grantUI(other,'grant');
      assert.deepEqual(documents.get('grocery_access_members/member@example.test'), { email: member.email, role:'member', access:'write',rvAccess:true });
      await page.reload(); await plannerTitle(page).waitFor(); await ready(page);
      const first=checklist(page);
      await first.click(); await saved(page);
      assert.match(await first.getAttribute('class'),/checked-item/);
      assert.deepEqual(documents.get('rv_trip_checklists/short-trip'),{checklist:{[gear]:true}});
      await select(page,'long-trip'); await ready(page);
      assert.doesNotMatch(await checklist(page).getAttribute('class'),/checked-item/);
      await checklist(page).click(); await saved(page);
      await checklist(page).click(); await saved(page);
      assert.deepEqual(documents.get('rv_trip_checklists/long-trip'),{checklist:{[gear]:false}});
      await select(page,'short-trip'); await ready(page);
      assert.match(await checklist(page).getAttribute('class'),/checked-item/);
      await select(page,'italy-2026'); await ready(page);
      await page.locator('#camp-nav button').nth(1).click();
      await page.locator('#day-nav button').nth(1).click();
      await page.locator('#toggle-C').click();
      const italyGear = await checklist(page).getAttribute('data-itemkey');
      await checklist(page).click(); await saved(page);
      assert.deepEqual(documents.get('rv_trip_checklists/italy-2026'),{checklist:{[italyGear]:true}});
      assert.deepEqual(documents.get('rv_trip_checklists/short-trip'),{checklist:{[gear]:true}});
      const converted = { email: member.email, role:'admin', grantVersion:2, listCollection:'grocery_shopping_list', lists:{}, rvAccess:true };
      documents.set('grocery_access_members/member@example.test', converted);
      await page.evaluate(data=>window.__listeners.find(item=>item.path[0]==='grocery_access_members').deliver(data), converted);
      assert.equal(await checklist(page).isEnabled(),true);
      await grantUI(other,'revoke');
      await page.evaluate(data=>window.__listeners.find(item=>item.path[0]==='grocery_access_members').deliver(data),{...converted,rvAccess:false});
      assert.equal(await checklist(page).isDisabled(),true);
      assert.doesNotMatch(await checklist(page).getAttribute('class'),/checked-item/);
      await select(page,'long-trip');
      await menu(page); await status(page).getByText(/has not been shared/).waitFor();
      assert.deepEqual(documents.get('grocery_access_members/member@example.test'), {...converted,rvAccess:false});
      assert.deepEqual(alice.errors,[]); assert.deepEqual(admin.errors,[]);
    } finally { await alice.ctx.close(); await admin.ctx.close(); }
  });

  await t.test('fresh trip-only setup works with the grocery route unavailable and preserves existing data', async () => {
    const {ctx,page,errors}=await context({seedConfig:false,width:390});
    try {
      await go(page,'short-trip');await plannerTitle(page).waitFor();await menu(page);
      await config(page);
      const details=page.locator('#rv-connection-setup'), input=page.locator('#rv-project-config');
      await input.waitFor();assert.equal(await details.getAttribute('open'),'');
      await input.fill('{"type":"service_account","private_key":"fixture-only"}');
      await page.getByRole('button',{name:'Save and connect'}).click();
      await page.locator('#rv-config-status').getByText('Could not save', {exact:false}).waitFor();
      assert.equal(await page.evaluate(()=>localStorage.getItem('rv_family_firebase_config_v1')),null);
      await input.fill(JSON.stringify(sourceConfig));
      await page.getByRole('button',{name:'Save and connect'}).click();
      await signIn(page,owner);await ready(page);
      assert.equal(await page.evaluate(()=>localStorage.getItem('grocery_custom_firebase_config')),null);
      assert.equal(await page.evaluate(()=>localStorage.getItem('grocery_workspaces_v1')),null);
      assert.equal(await page.evaluate(()=>localStorage.getItem('rv_cloud_project')),sourceConfig.projectId);
      assert.equal(await input.inputValue(),'');
      if(process.env.RV_TEST_SCREENSHOTS){await details.locator('summary').click();await page.locator('#rv-project-config').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.RV_TEST_SCREENSHOTS+'/trip-family-setup.png',animations:'disabled'});}
      await page.reload();await plannerTitle(page).waitFor();await ready(page);
      assert.deepEqual(blockedGroceryRequests,[]);
      assert.deepEqual(errors,[]);
    } finally { await ctx.close(); }
  });

  await t.test('planner and map cards use the same gear key and keep each view’s layout', async () => {
    const {ctx,page,errors}=await context({width:390});
    try {
      await ctx.addInitScript(() => {
        localStorage.setItem('rv_trip_no-hospital:rv_img_Fixture common topic','https://images.example.test/trip-cover.png');
      });
      await page.route('https://images.example.test/trip-cover.png', route => route.fulfill({
        contentType:'image/png', body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ipU0AAAAASUVORK5CYII=','base64'),
      }));
      await go(page,'no-hospital'); await plannerTitle(page).waitFor();
      await menu(page); await config(page); await signIn(page,owner); await ready(page);
      await page.getByRole('button',{name:'Close menu'}).click();
      const plannerCard=page.locator('#content-area');
      const first=checklist(page);
      assert.equal(await first.getAttribute('data-itemkey'),gear);
      assert.equal(documents.has('rv_trip_checklists/no-hospital'),false);
      assert.doesNotMatch(await first.getAttribute('class'),/checked-item/);
      assert.equal(await plannerCard.getByText('Logistics & Gear',{exact:true}).count(),1);
      assert.equal(await plannerCard.locator('.h-64 img').count(),1);
      assert.match(await plannerTitle(page).textContent(),/<outdoors>/);
      if (process.env.RV_TEST_SCREENSHOTS) await page.screenshot({path:process.env.RV_TEST_SCREENSHOTS+'/plan-card-planner.png',animations:'disabled'});
      await page.locator('#nav-btn-map').click();
      await page.evaluate(()=>window.__mapFixture.pins.find(p=>p.icon.includes('fa-leaf')).click());
      const sheet=page.locator('#bottom-sheet-content');
      const fromMap=sheet.locator('button[data-itemkey]').first();
      assert.equal(await fromMap.getAttribute('data-itemkey'),gear);
      assert.equal((await fromMap.textContent()).trim(),(await first.textContent()).trim());
      assert.doesNotMatch(await fromMap.getAttribute('class'),/checked-item/);
      assert.equal(await sheet.getByText('Logistics & Gear',{exact:true}).count(),0);
      assert.equal(await sheet.locator('.h-48 img').count(),1);
      const before=log.length;
      await fromMap.click(); await saved(page);
      assert.deepEqual(documents.get('rv_trip_checklists/no-hospital'),{checklist:{[gear]:true}});
      assert.match(await fromMap.getAttribute('class'),/checked-item/);
      if (process.env.RV_TEST_SCREENSHOTS) await page.screenshot({path:process.env.RV_TEST_SCREENSHOTS+'/plan-card-map.png',animations:'disabled'});
      await page.locator('#drag-handle-area button').click(); await planner(page);
      assert.match(await first.getAttribute('class'),/checked-item/);
      await first.click(); await saved(page);
      const writes=log.slice(before).filter(entry=>entry.action==='write');
      assert.deepEqual(writes.map(({path,body})=>({path,body})),[true,false].map(value=>({path:['rv_trip_checklists','no-hospital'],body:{checklist:{[gear]:value}}})));
      assert.deepEqual(errors,[]);
    } finally { await ctx.close(); }
  });

});
