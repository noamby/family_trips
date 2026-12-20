import assert from 'node:assert/strict';
import test from 'node:test';
import { createHouseholdDirectory, googleAvatarUrl, householdEntries, remainingFromTotals, applyShoppingCount } from '../src/connections/households.js';
import { decodeSetupWorkspace, encodeSetupWorkspace } from '../src/connections/workspaces.js';

const project = id=>({id,shopping:'grocery_shopping_list',catalog:'grocery_product_catalog'});
const rows=[{id:'supermarket',name:'wrong default label'},{id:'list-produce',name:'ירקות'}];
test('same list ID is project-qualified, and a later update from a closed project is ignored',()=>{
  let published=[];
  const directory=createHouseholdDirectory(rows=>{published=rows;});
  const a=directory.open(project('home-alpha')), b=directory.open(project('home-bravo'));
  a.update({owner:true},rows);b.update({owner:false,lists:{supermarket:'view'}},rows);
  assert.deepEqual(published.map(x=>[x.projectId,x.listId,x.role]),[['home-alpha','supermarket','write'],['home-alpha','list-produce','write'],['home-bravo','supermarket','view']]);
  a.close();a.update({owner:true},rows);
  assert.equal(published.length,1);
  assert.deepEqual(householdEntries({...project('home-bravo'),catalog:'arbitrary'}, {owner:true},rows),[]);
});
test('Google photo URLs never allow other hosts, redirects, credentials or tokens',()=>{
  assert.equal(googleAvatarUrl('https://lh3.googleusercontent.com/a-/photo_id=s96-c'),'https://lh3.googleusercontent.com/a-/photo_id=s96-c');
  for(const url of ['https://lh3.googleusercontent.com.evil.test/a/photo','https://lh3.googleusercontent.com/a/photo?token=x','https://evil@lh3.googleusercontent.com/a/photo','http://lh3.googleusercontent.com/a/photo','https://lh3.googleusercontent.com/redirect','javascript:alert(1)']) assert.equal(googleAvatarUrl(url),'');
});
test('household link carries optional public Android config and a label without trusting its fields for auth',()=>{
  const config={projectId:'home-alpha',apiKey:'A_FAKE_WEB_KEY_ONLY_NOT_A_SECRET',appId:'1:123:web:abcd'};
  const setup=encodeSetupWorkspace({config,collections:{shopping:'grocery_shopping_list',catalog:'grocery_product_catalog'},label:'בית',native:{appId:'1:123:android:abcd',apiKey:'A_FAKE_ANDROID_KEY_NOT_A_SECRET',privateKey:'excluded'}});
  assert.equal(setup.version,1);assert.equal(decodeSetupWorkspace(setup).label,'בית');
  assert.deepEqual(Object.keys(setup.native),['appId','apiKey']);
  assert.throws(()=>decodeSetupWorkspace({...setup,native:{...setup.native,appId:'1:1:web:abcd'}}));
});

test('remaining badges distinguish zero from a pending or unavailable count',()=>{
  assert.equal(remainingFromTotals(14,3),11);
  assert.equal(remainingFromTotals(4,4),0);
  for(const args of [[3,4],[NaN,0],[4,-1],['4',1]])assert.equal(remainingFromTotals(...args),null);
  const badge={dataset:{}};
  assert.equal(applyShoppingCount(badge,0),'0 לקנייה');
  assert.deepEqual([badge.dataset.countState,badge.textContent],['ready','0']);
  applyShoppingCount(badge,undefined);assert.deepEqual([badge.dataset.countState,badge.textContent],['loading','…']);
  applyShoppingCount(badge,null);assert.deepEqual([badge.dataset.countState,badge.textContent],['unavailable','·']);
});
