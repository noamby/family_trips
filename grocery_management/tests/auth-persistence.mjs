import { chromium, devices } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

// All auth assertions use synthetic credentials and all Firestore reads are mocked.
// The only remote requests are the two version-pinned public Firebase SDK assets.
const shell=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../src/grocery-app.js',import.meta.url),'utf8');
const version=source.match(/firebasejs\/([^/]+)\/firebase-auth\.js/)?.[1];
assert.ok(version);
assert.match(source,/persistence: \[browserLocalPersistence, indexedDBLocalPersistence\]/);
async function sdk(name){
 const response=await fetch(`https://www.gstatic.com/firebasejs/${version}/firebase-${name}.js`);
 if(!response.ok)throw new Error(`Firebase SDK ${name} unavailable: ${response.status}`);
 return response.text();
}
const [sdkApp,sdkAuth]=await Promise.all([sdk('app'),sdk('auth')]);
function addFixture(html){
 const instrumented=html.replace('GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut }','GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, signInWithCustomToken }')
   .replace('        state.auth = auth;','        state.auth = auth;\n        window.syntheticSignIn = () => signInWithCustomToken(auth, "synthetic-inspection-only");');
 assert.ok(instrumented.includes('signOut, signInWithCustomToken }')&&instrumented.includes('window.syntheticSignIn'));
 return instrumented;
}
const baseline=source.replace('initializeAuth, browserLocalPersistence, indexedDBLocalPersistence, browserPopupRedirectResolver,\n      GoogleAuthProvider','getAuth, GoogleAuthProvider')
  .replace('initializeAuth(app, {\n          persistence: [browserLocalPersistence, indexedDBLocalPersistence],\n        })','getAuth(app)')
  .replace('signInWithPopup(auth, provider, browserPopupRedirectResolver)', 'signInWithPopup(auth, provider)');
assert.match(baseline,/const auth = getAuth\(app\)/);
const eagerSource=source.replace('persistence: [browserLocalPersistence, indexedDBLocalPersistence],',
  'persistence: [browserLocalPersistence, indexedDBLocalPersistence],\n          popupRedirectResolver: browserPopupRedirectResolver,');
const [oldPage,newPage,eagerPage]=[baseline,source,eagerSource].map(addFixture);
assert.notEqual(eagerPage,newPage);
const demo={projectId:'demo-family-grocery',apiKey:'A_FAKE_CLIENT_KEY_FOR_LOCAL_TEST_ONLY',authDomain:'demo-family-grocery.firebaseapp.com',appId:'1:123456:web:abc123'};
const customKey='grocery_custom_firebase_config';
const now=Math.floor(Date.now()/1000), uid='fixture-browser-person';
const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const idToken=`${b64({alg:'RS256',typ:'JWT'})}.${b64({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now,firebase:{sign_in_provider:'google.com'}})}.not-a-valid-signature`;
const record={uid,emailVerified:true,displayName:'משתמש לדוגמה',email:'household@example.test',providerData:[{providerId:'google.com'}]};
const largeCatalog = Array.from({length:352}, (_, i) => ({id:'p'+i,name:'מוצר סינתטי '+i,category:'קטגוריה '+i%15}));
const largeList = Array.from({length:60}, (_, i) => ({id:'s'+i,name:'מוצר סינתטי '+i,quantity:String(i%4+1),note:i%3===0?'הערת בדיקה': '',checked:i%2===0,createdAt:i+1}));
const mockFirestore=`
const make=(r,...parts)=>({path:[r.path,...parts].filter(Boolean).join('/'),name:r.name||r.app?.name});
export const getFirestore=(app)=>({app}),collection=make,doc=make,query=make,where=()=>({});
export const setDoc=()=>{throw Error('No writes to admission test fixture')}, updateDoc=setDoc, deleteDoc=setDoc, writeBatch=setDoc,runTransaction=setDoc;
const defaults={
 'grocery_shopping_list':[{id:'a',name:'לחם',quantity:'1',createdAt:10},{id:'b',name:'ביצים',quantity:'2',checked:true,createdAt:15}],
 'grocery_product_catalog':[{id:'c',name:'תפוחים',category:'פירות'}],
 'grocery_list_groups/grocery_shopping_list/lists':[{id:'list-fixture',name:'ירקנייה',createdAt:1}],
 'grocery_list_groups/grocery_shopping_list/lists/list-fixture/items':[{id:'a',name:'מלפפונים',quantity:'2',createdAt:10}],
 'legacy-list':[{id:'d',name:'אורז',quantity:'1',createdAt:5}], 'legacy-catalog':[]};
if(window.__largeFixture){defaults.grocery_shopping_list=${JSON.stringify(largeList)};defaults.grocery_product_catalog=${JSON.stringify(largeCatalog)};}
export function onSnapshot(col,_opts,cb,err){(window.__listens??=[]).push([col.name,col.path]);const t=setTimeout(()=>{
 if(window.__fixtureDenied){err(Object.assign(new Error('fixture denied'),{code:'permission-denied'}));return;}
 if (col.path === 'grocery_access_members/household@example.test') { cb({metadata:{fromCache:false},data:()=>({email:'household@example.test',role:'owner',authUid:'fixture-browser-person'})});return; }
 if (col.path === 'grocery_access_members/grocery-policy-v2') { cb({metadata:{fromCache:false},data:()=>window.__largeFixture?{version:2}:undefined});return; }
 const docs=(defaults[col.path]||[]).map(d=>({id:d.id,data:()=>d}));cb({metadata:{fromCache:false},docChanges:()=>docs.map(doc=>({type:'added',doc})),forEach:fn=>docs.forEach(fn)});
},window.__largeFixture?220:30);return()=>clearTimeout(t);}
`;
const server=createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost'),path=url.pathname;
 if(path==='/src/grocery-app.js'){
  const variant=url.searchParams.get('fixture');
  const body=variant==='baseline'?oldPage:variant==='eager'?eagerPage:newPage;
  return res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'}).end(body);
 }
 if(path==='/shared/firebase-client.js'){
  return res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'}).end(readFileSync(new URL('../../shared/firebase-client.js',import.meta.url)));
 }
 if(/^\/src\/[a-z0-9-]+\.(?:js|css)$/.test(path)){
  try {
   const asset=readFileSync(new URL('..'+path,import.meta.url));
   const type=path.endsWith('.css')?'text/css':'text/javascript';
   return res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}).end(asset);
  } catch (error) {
   return res.writeHead(error.code==='ENOENT'?404:500).end();
  }
 }
 const variant=path==='/baseline'?'baseline':path==='/eager'?'eager':'candidate';
 const doc=path==='/inert'?'<title>Inert fixture</title>':shell.replaceAll(/(grocery-app\.js\?v=[^"]+)/g,`$1&amp;fixture=${variant}`);
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(doc);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const profileRoot=mkdtempSync(join(tmpdir(),'grocery-auth-fixture-'));
const screenshotBase=process.env.FIXTURE_SCREENSHOT_BASE;
async function profile(name,width=390,mobile=false,googleDelay=0){
 const startupRequests=[];
 const ctx=await chromium.launchPersistentContext(join(profileRoot,name),{
   executablePath:process.env.CHROME_BIN||undefined,
   ...(mobile?devices['Galaxy S9+']:{deviceScaleFactor:1}), viewport:{width,height:width<500?844:900},
   locale:'he-IL',reducedMotion:mobile?'no-preference':'reduce',serviceWorkers:'block',
 });
 if(mobile) await ctx.addInitScript(()=>{window.__largeFixture=true;});
 await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin===origin)return route.continue();
  if(u.hostname==='apis.google.com'&&u.pathname==='/js/api.js'){
   startupRequests.push('popup-helper');
   if(googleDelay) await new Promise(resolve=>setTimeout(resolve,googleDelay));
   return route.abort();
  }
  if(u.hostname==='identitytoolkit.googleapis.com'){
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(u.pathname.endsWith('accounts:signInWithCustomToken'))return route.fulfill({json:{localId:uid,idToken,refreshToken:'invalid-fixture-refresh',expiresIn:'3600'},headers});
   if(u.pathname.endsWith('accounts:lookup')){
    startupRequests.push('account-lookup');
    return route.fulfill({json:{users:[{localId:uid,email:record.email,emailVerified:true,displayName:record.displayName,createdAt:String(now*1000),lastLoginAt:String(now*1000),providerUserInfo:[{providerId:'google.com',rawId:uid,email:record.email,displayName:record.displayName}]}]},headers});
   }
  }
  if(u.hostname==='www.gstatic.com'&&u.pathname.startsWith(`/firebasejs/${version}/`)){
   const v=u.pathname.split('/').at(-1), content={'firebase-app.js':sdkApp,'firebase-auth.js':sdkAuth,'firebase-firestore.js':mockFirestore}[v];
   if(content)return route.fulfill({body:content,contentType:'text/javascript',headers:{'access-control-allow-origin':'*'}});
  }
  return route.abort();
 });
 const p=ctx.pages()[0]||await ctx.newPage();const errors=[];p.on('pageerror',err=>errors.push(err.message));return {ctx,p,errors,startupRequests};
}
const gate=p=>p.getByRole('heading',{name:'כניסה לרשימת הקניות',exact:true});
async function seed(p,path){await p.goto(origin+'/inert');await p.evaluate(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key:customKey,value:demo});await p.goto(origin+path);await gate(p).waitFor();await p.waitForFunction(()=>typeof window.syntheticSignIn==='function');await p.evaluate(()=>window.syntheticSignIn().then(()=>true));}
async function preflight(p){
 await p.waitForFunction(()=>document.querySelector('#dbStatusText')?.textContent.startsWith('מסונכרן לענן'));
 assert.match(await p.locator('#shoppingListTabs [aria-selected="true"]').innerText(),/סופר/);
 assert.equal(await p.locator('.shopping-row').count(),2);
 assert.ok((await p.evaluate(()=>window.__listens)).some(([,path])=>path==='grocery_shopping_list'));
}
async function eraseAuthIndexedDB(p){await p.goto(origin+'/inert');await p.evaluate(()=>new Promise((ok,bad)=>{const r=indexedDB.deleteDatabase('firebaseLocalStorageDb');r.onsuccess=ok;r.onerror=bad;r.onblocked=()=>bad(Error('IndexedDB still open'));}));}
async function localAuth(p){return p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('firebase:authUser:')));}
try{
 let f=await profile('legacy');try{await seed(f.p,'/baseline');await preflight(f.p);assert.equal(await localAuth(f.p),false);await f.p.reload();await preflight(f.p);assert.deepEqual(f.errors,[]);}finally{await f.ctx.close();}
 f=await profile('legacy');try{await f.p.goto(origin+'/candidate');await preflight(f.p);assert.equal(await localAuth(f.p),true);await eraseAuthIndexedDB(f.p);await f.p.goto(origin+'/candidate');await preflight(f.p);if(screenshotBase){
   await f.p.screenshot({path:`${screenshotBase}-390.png`,fullPage:true});
   await f.p.locator('#openSettingsDrawerBtn').click();
   await f.p.screenshot({path:`${screenshotBase}-auth-390.png`,fullPage:true});
   await f.p.locator('#closeSettingsDrawerBtn').click();
  }assert.deepEqual(f.errors,[]);}finally{await f.ctx.close();}
 f=await profile('negative');try{await seed(f.p,'/baseline');await preflight(f.p);await eraseAuthIndexedDB(f.p);await f.p.goto(origin+'/baseline');await gate(f.p).waitFor();assert.equal(await f.p.evaluate(()=>window.__listens),undefined);assert.deepEqual(f.errors,[]);}finally{await f.ctx.close();}
 f=await profile('fresh');try{await f.p.goto(origin+'/candidate');await f.p.getByRole('heading',{name:'מתחילים עם רשימת קניות משפחתית',exact:true}).waitFor();assert.equal(await f.p.evaluate(()=>window.__listens),undefined);await seed(f.p,'/candidate');await preflight(f.p);await f.p.reload();await preflight(f.p);await f.p.locator('#openSettingsDrawerBtn').click();await f.p.locator('#googleAuthBtn').click();await f.p.locator('#closeSettingsDrawerBtn').click();await gate(f.p).waitFor();await f.p.reload();await gate(f.p).waitFor();assert.equal(await f.p.evaluate(()=>window.__listens),undefined);assert.deepEqual(f.errors,[]);}finally{await f.ctx.close();}
 // Same persisted auth session in each comparison, with assets cold and no production
 // traffic. The delayed Google request simulates a slow or blocked helper, not an
 // estimate of any particular user's network. Firestore snapshots remain synthetic.
 const repetitions=Number(process.env.GROCERY_MOBILE_REPETITIONS)||1;
 const measurement={eager:[],candidate:[]};
 for(let iteration=0;iteration<repetitions;iteration++){
  f=await profile('mobile-'+iteration,360,true,1800);
  try{
   await seed(f.p,'/candidate');
   await f.p.locator('.shopping-row').first().waitFor();
   const cdp=await f.ctx.newCDPSession(f.p);
   await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
   await cdp.send('Network.enable');
   await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
   await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:90000});
   for(const path of (iteration%2===0?['eager','candidate']:['candidate','eager'])){
    await f.p.goto(origin+'/'+path,{waitUntil:'commit'});
    await f.p.locator('.shopping-row').first().waitFor();
    f.startupRequests.length=0;
    await f.p.reload({waitUntil:'commit'});
    await f.p.waitForFunction(()=>document.querySelectorAll('.shopping-row').length===60 && !document.getElementById('appLoadingSplash'));
    const startup=await f.p.evaluate(()=>Math.round(performance.now()));
    assert.ok(f.startupRequests.includes('account-lookup'), 'Both paths must revalidate the persisted Auth account');
    assert.equal(f.startupRequests.includes('popup-helper'),path==='eager','Only eager mobile initialization requests the popup helper before the list loads');
    assert.deepEqual((await f.p.evaluate(()=>window.__listens)).slice(0,3).map(([,path])=>path),[
      'grocery_access_members/household@example.test','grocery_access_members/grocery-policy-v2','grocery_shopping_list',
    ]);
    await f.p.waitForFunction(()=>document.querySelector('#dbStatusText').textContent.startsWith('מסונכרן לענן'));
    const catalog=await f.p.evaluate(async()=>{
      const rows=()=>document.querySelectorAll('.catalog-product-row').length;
      const tab=document.querySelector('#navTabCatalogBtn');
      const start=performance.now();
      tab.click();
      while(rows()!==352 || document.querySelector('#tabProductCatalog').classList.contains('hidden')){
        if(performance.now()-start>5000) throw new Error('Catalog rows did not render');
        await new Promise(requestAnimationFrame);
      }
      await new Promise(requestAnimationFrame);
      return {rows:rows(),nextFrameMs:Math.round(performance.now()-start)};
    });
    measurement[path].push({startupMs:startup,catalog});
   }
   await f.p.goto(origin+'/candidate');
   await f.p.locator('#openSettingsDrawerBtn').click();
   await f.p.locator('#googleAuthBtn').click();
   await f.p.locator('#closeSettingsDrawerBtn').click();
   await gate(f.p).waitFor();
   f.startupRequests.length=0;
   await f.p.locator('#familyConnectionBtn').click();
   await f.p.waitForFunction(()=>document.querySelector('#familyConnectionHelp').textContent.includes('ההתחברות עם Google נכשלה'));
   assert.deepEqual(f.startupRequests,['popup-helper'],'On signed-out tap the app invokes the explicit real SDK popup resolver');
   assert.deepEqual(f.errors,[]);
  }finally{await f.ctx.close();}
 }
 console.log('Mobile reload and first catalog frame (ms, synthetic 60 rows and 352 products): '+JSON.stringify(measurement));
 if(screenshotBase){f=await profile('desktop',1280);try{await seed(f.p,'/candidate');await preflight(f.p);await f.p.screenshot({path:`${screenshotBase}-1280.png`,fullPage:true});}finally{await f.ctx.close();}}
 console.log(`PASS Firebase ${version}: synthetic sign-in, reload and process restart migration; default denied and candidate restored after selective IndexedDB loss; active Supermarket read-only preflight and sign-out after reload.`);
}finally{await new Promise(r=>server.close(r));rmSync(profileRoot,{recursive:true,force:true});}
