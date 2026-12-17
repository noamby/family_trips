import assert from 'node:assert/strict';
import test from 'node:test';
import {createTripCloudLifecycle} from '../src/rv-cloud-lifecycle.js';
import {createPartnerChecklists} from '../src/partner-checklists.js';
const auth = (email, uid='sample-person') => ({uid,email,emailVerified:true,provider:'google.com'});
const grant = email => ({email,role:'member',rvAccess:true});
const acknowledged = {fromCache:false,hasPendingWrites:false};

function fixture() {
  const authWatches=[], memberWatches=[], checklistCalls=[];
  const cleanup = record => () => {record.stopped=true;};
  const app = createTripCloudLifecycle({
    checklist: {disconnect(){checklistCalls.push(['clear']);},connect(id,access){checklistCalls.push([id,access]);return true;}},
    watchIdentity(project,next){const entry={project,next};authWatches.push(entry);return cleanup(entry);},
    watchMembership(project,email,next,fail){const entry={project,email,next,fail};memberWatches.push(entry);return cleanup(entry);},
  });
  const opened = () => checklistCalls.filter(([type])=>type!=='clear').map(([id])=>id);
  return {app,authWatches,memberWatches,checklistCalls,opened};
}

test('browsing without project or identity leaves checklist storage disconnected; cached grants are not enough',()=>{
  const {app,authWatches,memberWatches,opened,checklistCalls}=fixture();
  assert.equal(app.selectTrip('first'),false);
  app.configure('fixture-project');
  authWatches[0].next(null);
  authWatches[0].next({...auth('person@example.test'),emailVerified:false});
  assert.equal(memberWatches.length,0);
  authWatches[0].next(auth('Person@example.test'));
  assert.equal(memberWatches[0].email,'person@example.test');
  for (const meta of [{fromCache:true,hasPendingWrites:false},{fromCache:false,hasPendingWrites:true}, undefined]) memberWatches[0].next(grant('person@example.test'),meta);
  assert.deepEqual(opened(),[]);
  memberWatches[0].next(grant('different@example.test'),acknowledged);
  assert.deepEqual(opened(),[]);
  memberWatches[0].next(grant('person@example.test'),acknowledged);
  assert.deepEqual(opened(),['first']);
  app.selectTrip('second');
  assert.deepEqual(opened(),['first','second']);
  memberWatches[0].next({email:'person@example.test',role:'member',rvAccess:false},acknowledged);
  assert.deepEqual(checklistCalls.at(-1),['clear']);
  assert.equal(app.selectTrip('third'),false);
  assert.deepEqual(opened(),['first','second']);
});

test('v2 Grocery roles keep RV access only when the separate verified flag is true',()=>{
  const {app,authWatches,memberWatches,checklistCalls,opened}=fixture();
  app.selectTrip('first'); app.configure('fixture-project');
  const email='person@example.test';
  authWatches[0].next(auth(email));
  const member=memberWatches[0];
  const admin={email,role:'admin',grantVersion:2,listCollection:'grocery_shopping_list',lists:{}};
  member.next(admin,acknowledged);
  member.next({...admin,rvAccess:false},acknowledged);
  member.next({...admin,rvAccess:true,grantVersion:3},acknowledged);
  member.next({...admin,rvAccess:true},{fromCache:true,hasPendingWrites:false});
  assert.deepEqual(opened(),[]);
  member.next({...admin,rvAccess:true},acknowledged);
  assert.deepEqual(opened(),['first']);
  member.next({...admin,role:'shared',rvAccess:true},acknowledged);
  assert.deepEqual(opened(),['first']);
  member.next({...admin,role:'shared',rvAccess:false},acknowledged);
  assert.deepEqual(checklistCalls.at(-1),['clear']);
});

test('late auth or grant callbacks cannot leak checklist state across account or project changes',()=>{
  const {app,authWatches,memberWatches,checklistCalls,opened}=fixture();
  app.selectTrip('first');
  app.configure('fixture-project');
  authWatches[0].next(auth('first@example.test'));
  memberWatches[0].next(grant('first@example.test'),acknowledged);
  app.configure('other-fixture-project');
  assert.deepEqual(checklistCalls.at(-1),['clear']);
  assert.equal(memberWatches[0].stopped,true);
  assert.equal(authWatches[0].stopped,true);
  app.selectTrip('second');
  authWatches[0].next(auth('first@example.test'));
  memberWatches[0].next(grant('first@example.test'),acknowledged);
  assert.deepEqual(opened(),['first']);
  authWatches[1].next(auth('second@example.test'));
  assert.equal(memberWatches[1].project,'other-fixture-project');
  memberWatches[1].next({email:'second@example.test',role:'owner',authUid:'another-owner'},acknowledged);
  assert.deepEqual(opened(),['first']);
  memberWatches[1].next(grant('second@example.test'),acknowledged);
  assert.deepEqual(opened(),['first','second']);
  authWatches[1].next(null);
  memberWatches[1].next(grant('second@example.test'),acknowledged);
  assert.deepEqual(checklistCalls.at(-1),['clear']);
  assert.equal(app.selectTrip('third'),false);
});

test('authorized owner uses the same verified UID binding and observer errors fail closed',()=>{
  const {app,authWatches,memberWatches,checklistCalls,opened}=fixture();
  app.selectTrip('first');
  app.configure('fixture-project');
  authWatches[0].next(auth('owner@example.test','owner-fixture'));
  memberWatches[0].next({email:'owner@example.test', role:'owner', authUid:'owner-fixture'},acknowledged);
  assert.deepEqual(opened(),['first']);
  memberWatches[0].fail(new Error('synthetic permission error'));
  assert.deepEqual(checklistCalls.at(-1),['clear']);
  assert.equal(app.selectTrip('second'),false);
  memberWatches[0].next({email:'owner@example.test', role:'owner', authUid:'owner-fixture'},acknowledged);
  assert.deepEqual(opened(),['first']);
});

test('revocation during an in-flight save clears checklist and discards old success or snapshots',async()=>{
  const rendered=[], statuses=[], saves=[];
  let identity, membership, incoming, settle;
  const checklist=createPartnerChecklists({
    listen(path, next){incoming=next; return ()=>{};},
    write(path, body){saves.push([path, body]); return new Promise(resolve=>{settle=resolve;});},
    render(...state){rendered.push(structuredClone(state));},
    status(value){statuses.push(value);},
  });
  const app=createTripCloudLifecycle({
    checklist,
    watchIdentity(project,next){identity=next;return ()=>{};},
    watchMembership(project,email,next){membership=next;return ()=>{};},
  });
  app.selectTrip('first');
  app.configure('fixture-project');
  identity(auth('person@example.test'));
  membership(grant('person@example.test'),acknowledged);
  incoming({},acknowledged);
  const saving=checklist.toggle('gear_0_0_A_0');
  assert.deepEqual(saves,[[['rv_trip_checklists','first'],{checklist:{gear_0_0_A_0:true}}]]);
  membership({email:'person@example.test',role:'member',rvAccess:false},acknowledged);
  settle();
  incoming({gear_0_0_A_0:true},acknowledged);
  assert.equal(await saving,false);
  assert.deepEqual(rendered.at(-1),[{},false]);
  assert.equal(statuses.includes('saved'),false);
  assert.equal(await checklist.toggle('gear_0_0_A_0'),false);
  assert.equal(saves.length,1);
});
