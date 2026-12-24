import { createFirebaseClient } from '../../shared/firebase-client.js';
import { createPartnerChecklists } from './partner-checklists.js';
import { createTripCloudLifecycle, isRvShareCandidate } from './rv-cloud-lifecycle.js';
import { LEGACY_CONFIG_KEY, LEGACY_COLLECTIONS_KEY, WORKSPACES_KEY } from '../../shared/firebase-workspace-registry.js';
import { TRIP_CONFIG_KEY, findTripProject, saveTripProject, SELECTED_TRIP_PROJECT } from './trip-family-config.js';

const selectedKey = SELECTED_TRIP_PROJECT;
const cloudRoot = 'grocery_access_members';
const get = id => document.getElementById(id);
const useFamily = get('rv-use-family');
const signIn = get('rv-sign-in');
const disconnectButton = get('rv-disconnect');
const form = get('rv-share-form');
const contextLine = get('rv-family-context');
const setup = get('rv-connection-setup');
const configForm = get('rv-connection-form');
const configInput = get('rv-project-config');
const configStatus = get('rv-config-status');
const emailInput = get('rv-share-email');
const shareStatus = get('rv-share-status');
const statusLine = get('sync-status-msg');
const cache = new Map();
let connection, epoch = 0, sdk, ownerEpoch = 0, ownerContext;
const status = value => { statusLine.textContent = value; };

function setOwner(candidate) {
  if (ownerContext === candidate) return;
  ++ownerEpoch;
  ownerContext = candidate;
  form.hidden = !candidate;
  shareStatus.textContent = '';
  for (const button of form.querySelectorAll('button')) button.disabled = false;
  if (!candidate) emailInput.value = '';
}

const labels = {
  connecting: 'Loading checklist for this trip…', connected: 'Connected. Checklist for this trip.',
  unavailable: 'Cloud unavailable. View only.', failed: 'Checklist access could not be confirmed. View only.',
  saving: 'Saving checklist…', saved: 'Saved to this trip.', 'write-failed': 'Checklist change was not confirmed.'
};
const checklist = createPartnerChecklists({
  listen(path, next, fail) {
    const c = connection;
    return sdk.firestore.onSnapshot(sdk.firestore.doc(c.db, ...path), { includeMetadataChanges: true },
      snap => next(snap.data()?.checklist, snap.metadata), fail);
  },
  write(path, body) {
    const c = connection;
    return sdk.firestore.setDoc(sdk.firestore.doc(c.db, ...path), body, { merge: true });
  },
  render: window.rvRenderCloudChecklist,
  status(value) { status(labels[value]); },
});

const lifecycle = createTripCloudLifecycle({
  checklist,
  watchIdentity(project, next) {
    const c = connection;
    let version = 0;
    const stop = sdk.auth.onIdTokenChanged(c.auth, user => {
      const token = ++version;
      if (connection !== c || c.config.projectId !== project) return;
      setOwner(null);
      contextLine.textContent = user?.email ? `Project: ${project} · Google: ${user.email}` : `Project: ${project}`;
      signIn.hidden = Boolean(user);
      if (!user) status('Sign in with the Google account authorized for this family project.');
      else status('Checking your family membership…');
      next(null);
      if (!user) return;
      user.getIdTokenResult().then(result => {
        if (token !== version || connection !== c) return;
        next({ uid: user.uid, email: user.email, emailVerified: user.emailVerified, provider: result.signInProvider });
        if (!user.emailVerified || result.signInProvider !== 'google.com') {
          status('A verified Google account is required. View only.');
          signIn.hidden = false;
        }
      }, () => {
        if (token === version && connection === c) status('Google sign-in could not be verified. View only.');
      });
    });
    return () => { ++version; stop(); };
  },
  watchMembership(project, email, next, fail) {
    const c = connection;
    const uid = c.auth.currentUser?.uid;
    let active = true;
    const stop = sdk.firestore.onSnapshot(sdk.firestore.doc(c.db, cloudRoot, email), { includeMetadataChanges: true }, snap => {
      if (!active || connection !== c || c.config.projectId !== project || c.auth.currentUser?.uid !== uid) return;
      const member = snap.data();
      const verified = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
      const owner = verified && member?.email === email && member.role === 'owner' && member.authUid === uid;
      if (owner) {
        if (ownerContext?.connection !== c || ownerContext?.uid !== uid) setOwner({ connection: c, uid });
      } else setOwner(null);
      if (!verified || (!owner && !(isRvShareCandidate(member, email) && member.rvAccess === true))) {
        status(verified ? 'RV checklist access has not been shared with this account. View only.' : 'Waiting for server confirmation. View only.');
        if (verified) signIn.hidden = false;
      } else signIn.hidden = true;
      next(member, snap.metadata);
    }, error => {
      if (!active || connection !== c) return;
      setOwner(null);
      status('Family membership could not be verified. View only.');
      fail(error);
    });
    return () => { active = false; stop(); };
  },
});

function stop(message) {
  ++epoch;
  lifecycle.configure(null);
  connection = undefined;
  contextLine.hidden = true;
  contextLine.textContent = '';
  setOwner(null);
  signIn.hidden = true;
  disconnectButton.hidden = !localStorage.getItem(selectedKey);
  if (message) status(message);
}

async function useProject(config) {
  stop();
  if (!config || !navigator.onLine) { status('Family Firebase unavailable. View only.'); return; }
  const attempt = epoch;
  status('Connecting to your family project…');
  try {
    if (!sdk) {
      const [app, auth, firestore] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js'),
      ]);
      sdk = { app, auth, firestore };
    }
    if (attempt !== epoch) return;
    const name = `groceryApp_${config.projectId}`;
    let client = cache.get(name);
    if (!client) {
      client = createFirebaseClient({ initializeApp: sdk.app.initializeApp, getFirestore: sdk.firestore.getFirestore }, config, name);
      cache.set(name, client);
    }
    if (client.app.options.apiKey !== config.apiKey || client.app.options.appId !== config.appId) {
      status('The family project settings changed. Reload and confirm the project again.');
      return;
    }
    const auth = client.auth ??= sdk.auth.initializeAuth(client.app, {
      persistence: [sdk.auth.browserLocalPersistence, sdk.auth.indexedDBLocalPersistence],
      popupRedirectResolver: sdk.auth.browserPopupRedirectResolver,
    });
    connection = { config, auth, db: client.getDatabase() };
    contextLine.textContent = `Project: ${config.projectId}`;
    contextLine.hidden = false;
    lifecycle.selectTrip(window.rvSelectedTrip());
    lifecycle.configure(config.projectId);
  } catch (_) {
    if (attempt === epoch) stop('Could not connect to your family project. View only.');
  }
}

useFamily.addEventListener('click', () => {
  const config = findTripProject(localStorage);
  if (!config) { stop('Set up a family project first. View only.'); setup.open = true; configInput.focus(); return; }
  localStorage.setItem(selectedKey, config.projectId);
  useProject(config);
});
configForm.addEventListener('submit', event => {
  event.preventDefault();
  configStatus.textContent = '';
  try {
    const config = saveTripProject(localStorage, configInput.value);
    configInput.value = '';
    setup.open = false;
    useFamily.focus();
    void useProject(config);
  } catch (_) {
    configStatus.textContent = 'Could not save this config. Check that it is valid Firebase web app JSON for the existing family project.';
    configInput.focus();
  }
});
signIn.addEventListener('click', async () => {
  const c = connection;
  if (!c) return;
  signIn.disabled = true;
  try {
    const provider = new sdk.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await sdk.auth.signInWithPopup(c.auth, provider);
  } catch (_) {
    if (connection === c) status('Google sign-in did not finish. View only.');
  } finally { signIn.disabled = false; }
});
disconnectButton.addEventListener('click', () => {
  localStorage.removeItem(selectedKey);
  stop('Disconnected from RV checklists. Itineraries remain available.');
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const owner = ownerContext;
  const current = ownerEpoch;
  const email = emailInput.value.trim().toLowerCase();
  if (!owner || !/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(email) || email.length > 254) return;
  const action = event.submitter?.value;
  if (action !== 'grant' && action !== 'revoke') return;
  const enable = action === 'grant';
  const c = owner.connection;
  const ref = sdk.firestore.doc(c.db, cloudRoot, email);
  for (const button of form.querySelectorAll('button')) button.disabled = true;
  shareStatus.textContent = 'Checking membership…';
  try {
    const original = (await sdk.firestore.getDocFromServer(ref)).data();
    if (current !== ownerEpoch || connection !== c) return;
    if (!isRvShareCandidate(original, email)) {
      shareStatus.textContent = 'This account is not an existing family project member.';
      return;
    }
    await sdk.firestore.updateDoc(ref, { rvAccess: enable });
    if (current === ownerEpoch && connection === c) shareStatus.textContent = enable
      ? 'Access granted to all RV trips.' : 'RV access revoked. Grocery sharing is unchanged.';
  } catch (_) {
    if (current === ownerEpoch && connection === c) shareStatus.textContent = 'Change not confirmed. Check access and try again.';
  } finally {
    if (current === ownerEpoch) for (const button of form.querySelectorAll('button')) button.disabled = false;
  }
});

function restore() {
  const selected = localStorage.getItem(selectedKey);
  if (!selected) return;
  const config = findTripProject(localStorage, selected);
  if (config) useProject(config);
  else stop('The saved family project changed. Confirm the active project to connect.');
}

window.rvToggleCloudChecklist = checklist.toggle;
window.addEventListener('offline', () => stop('Offline. Itineraries are view only.'));
window.addEventListener('online', restore);
window.addEventListener('storage', event => {
  if (event.key === selectedKey || event.key === TRIP_CONFIG_KEY || event.key === LEGACY_CONFIG_KEY || event.key === LEGACY_COLLECTIONS_KEY || event.key === WORKSPACES_KEY || event.key === null) {
    if (!localStorage.getItem(selectedKey)) stop('RV checklist connection is off.');
    else {
      const project = localStorage.getItem(selectedKey);
      const config = findTripProject(localStorage, project);
      if (!connection || !config || connection.config.projectId !== project || connection.config.apiKey !== config.apiKey || connection.config.appId !== config.appId) restore();
    }
  }
});
window.addEventListener('pagehide', () => stop());
window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
if (await window.rvItineraryReady) restore();
