import test from 'node:test';
import assert from 'node:assert/strict';
import { readWorkspaceRegistry, WORKSPACES_KEY, LEGACY_CONFIG_KEY, LEGACY_COLLECTIONS_KEY } from '../../shared/firebase-workspace-registry.js';
import { findTripProject, saveTripProject, TRIP_CONFIG_KEY, SELECTED_TRIP_PROJECT } from '../src/trip-family-config.js';
const config = (projectId='family-fixture') => ({projectId,apiKey:'synthetic_key_with_20_chars',authDomain:`${projectId}.firebaseapp.com`,appId:'1:42:web:face'});
const shopping='supermarket_grocery_v1_shopping_list', catalog='supermarket_grocery_v1_catalog';
const state=(rows={})=>{const m=new Map(Object.entries(rows));return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};};

test('trips reads the same legacy or multi-project configs without changing grocery storage',()=>{
 const legacy=state({[LEGACY_CONFIG_KEY]:JSON.stringify(config()),[LEGACY_COLLECTIONS_KEY]:JSON.stringify({shopping,catalog})});
 assert.deepEqual(readWorkspaceRegistry(legacy),{version:1,active:'family-fixture',entries:[{config:config(),collections:{shopping,catalog},source:'previous'}]});
 assert.deepEqual(findTripProject(legacy,'family-fixture'),config());
 const registry={version:1,active:'another-project',entries:[{config:config(),collections:{shopping,catalog},source:'previous'},{config:config('another-project'),collections:{shopping,catalog},source:'manual'}]};
 legacy.setItem(WORKSPACES_KEY,JSON.stringify(registry));
 assert.deepEqual(readWorkspaceRegistry(legacy),registry);
 assert.deepEqual(findTripProject(legacy),config('another-project'));
 assert.deepEqual(findTripProject(legacy,'family-fixture'),config());
 const replacement=config('trip-manual-project');
 assert.deepEqual(saveTripProject(legacy,JSON.stringify(replacement)),replacement);
 assert.deepEqual(findTripProject(legacy),replacement);
 assert.deepEqual(findTripProject(legacy,'family-fixture'),config());
 assert.equal(legacy.getItem(SELECTED_TRIP_PROJECT),replacement.projectId);
 assert.equal(legacy.getItem(WORKSPACES_KEY),JSON.stringify(registry));
 assert.equal(legacy.getItem(LEGACY_CONFIG_KEY),JSON.stringify(config()));
});

test('new trip setup accepts only valid web config and keeps rejected input out of storage',()=>{
 const s=state();assert.equal(findTripProject(s),null);
 for(const raw of ['bad json',JSON.stringify({...config(),authDomain:'example.test'}),JSON.stringify({...config(),type:'service_account',private_key:'fixture-only'})]) assert.throws(()=>saveTripProject(s,raw));
 assert.equal(s.getItem(TRIP_CONFIG_KEY),null);assert.equal(s.getItem(SELECTED_TRIP_PROJECT),null);
});
