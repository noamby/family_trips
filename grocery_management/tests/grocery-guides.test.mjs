import assert from 'node:assert/strict';
import test from 'node:test';
import { ONBOARDING_OFF_KEY, unseenReleaseLessons } from '../src/grocery-guides.js';

test('release lessons use stable IDs across groups and do not use the onboarding preference', () => {
  const prior = [{ id:'release.offline', title:'Offline' }, { id:'release.shortcuts', title:'Shortcuts' }];
  const seen = new Set(['release.offline','overview.swipe',ONBOARDING_OFF_KEY]);
  assert.deepEqual(unseenReleaseLessons(prior,seen), [prior[1]]);
  seen.add(prior[1].id);
  const later = [{ ...prior[1], title:'New wording' }, { id:'release.pins', title:'Pins' }];
  assert.deepEqual(unseenReleaseLessons(later,seen), [later[1]]);
  assert.equal(prior.length,2);
});
