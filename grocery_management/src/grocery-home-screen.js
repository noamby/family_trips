const LIGHT_CHROME = '#f6f8fa';
const DARK_CHROME = '#0d141c';

export function configureHomeScreen(win) {
  const root = win.document.documentElement;
  const standalone = win.matchMedia('(display-mode: standalone)');
  const syncMode = () => root.toggleAttribute('data-grocery-standalone', win.navigator.standalone === true || standalone.matches);
  syncMode();
  if (standalone.addEventListener) standalone.addEventListener('change', syncMode);
  else standalone.addListener?.(syncMode);
  win.addEventListener('pageshow', syncMode);

  // Safari may shrink the visual viewport when the software keyboard appears.
  const viewport = win.visualViewport;
  if (viewport) {
    const syncHeight = () => {
      if (Math.abs(viewport.scale - 1) < .05 && viewport.height > 0)
        root.style.setProperty('--grocery-visual-height', `${Math.floor(viewport.height)}px`);
      else root.style.removeProperty('--grocery-visual-height');
    };
    syncHeight();
    viewport.addEventListener('resize', syncHeight, { passive:true });
    win.addEventListener('pageshow', syncHeight);
  }

  // Without JavaScript the two tags still follow the system theme.
  const chromeTags = [...win.document.querySelectorAll('meta[name="theme-color"]')];
  const syncChrome = () => {
    for (const tag of chromeTags) {
      const dark = root.dataset.theme === 'dark' || (root.dataset.theme !== 'light' && tag.getAttribute('media')?.includes('dark'));
      tag.content = dark ? DARK_CHROME : LIGHT_CHROME;
    }
  };
  syncChrome();
  new win.MutationObserver(syncChrome).observe(root, { attributes:true, attributeFilter:['data-theme'] });
}

export function invitedWorkspacePayload(raw, currentHref, fragment = 'firebase-setup') {
  const text = String(raw ?? '').trim();
  if (text.length < 10 || text.length > 8192) throw new Error('Invalid Makolet invite');
  const app = new URL('./', currentHref);
  const candidate = new URL(text);
  if (candidate.origin !== app.origin || candidate.username || candidate.password ||
      ![app.pathname, `${app.pathname}index.html`].includes(candidate.pathname)) throw new Error('Invalid Makolet invite');
  const candidates = new URLSearchParams(candidate.hash.slice(1)).getAll(fragment);
  if (candidates.length !== 1 || !candidates[0] || candidates[0].length > 900) throw new Error('Invalid Makolet invite');
  return candidates[0];
}

export function homeScreenAuthMessage(code) {
  if (code === 'waiting') return 'השלימו את הכניסה בחלון Google. אם החיבור לא מופיע אחרי החזרה למכולת, אפשר לפתוח את קישור ההזמנה בספארי ולהשתמש שם.';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request')
    return 'הכניסה לא הושלמה. אפשר לנסות שוב, או לפתוח את קישור ההזמנה בספארי.';
  if (['auth/popup-blocked','auth/web-storage-unsupported','auth/network-request-failed'].includes(code))
    return 'הכניסה לא הושלמה מתוך מסך הבית. אפשר לנסות שוב או לפתוח את קישור ההזמנה בספארי ולהשתמש שם. הכניסה בספארי לא בהכרח מחברת את האפליקציה במסך הבית.';
  return '';
}
