import assert from 'node:assert/strict';
import {test} from 'node:test';
import {hiddenListPreferences} from '../src/grocery-overview.js';

const granted={projectId:'fixture-home',listId:'supermarket',accountKey:'uid-first',role:'view',own:false};
test('a hide applies only to the same incoming list, Firebase account and project',()=>{
  const storage=new Map();
  const api={getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)};
  const one=hiddenListPreferences(()=>api), reloaded=hiddenListPreferences(()=>api);
  assert.equal(one.isHidden(granted),false);
  assert.equal(one.set(granted,true),true);
  assert.equal(reloaded.isHidden(granted),true);
  for(const entry of [{...granted,projectId:'fixture-other'},{...granted,listId:'list-test'},
    {...granted,accountKey:'uid-second'},{...granted,own:true},{...granted,accountKey:null}])assert.equal(reloaded.isHidden(entry),false);
  assert.equal(reloaded.set({...granted,own:true},true),false);
  assert.equal(reloaded.set({...granted,accountKey:null},true),false);
  assert.equal(reloaded.set(granted,false),true);
  assert.equal(one.isHidden(granted),false);
});

test('when storage is denied, hiding and restoration still work for the running app',()=>{
  const model=hiddenListPreferences(()=>{throw Error('storage denied');});
  assert.equal(model.set(granted,true),true);
  assert.equal(model.isHidden(granted),true);
  assert.equal(model.set(granted,false),true);
  assert.equal(model.isHidden(granted),false);
});
