// Usage onboarding and optional release lessons share a viewer, not a preference.
export const ONBOARDING_OFF_KEY = 'grocery.guides.onboarding-off.v1';
const SEEN_RELEASE_KEY = 'grocery.guides.seen-release-lessons.v1';

const onboarding = {
  title: 'מדריך שימוש',
  lessons: [
    { id:'overview.swipe', title:'רשימות קניות', line:'הקישו לפתיחה, או החליקו ימינה כדי לראות את הפעולות שמותרות לכם.',
      alt:'החלקה ימינה חושפת עיפרון ופח ברשימה שבניהולכם, וסמל הסתרה ברשימה שקיבלתם.',
      gif:new URL('./guide-media/lists.gif', import.meta.url).href, still:new URL('./guide-media/lists.png', import.meta.url).href },
    { id:'items.swipe', title:'בתוך רשימה', line:'חפשו פריט בשורה העליונה, סמנו מה שקניתם ונקו את המסומנים כשתסיימו.',
      alt:'בחירה בחיפוש פותחת טופס עם שם הפריט. אחרי סימון העגבניות מופיע קו חוצה בשמן, ולחיצה על המטאטא פותחת אישור ניקוי.',
      gif:new URL('./guide-media/items.gif', import.meta.url).href, still:new URL('./guide-media/items.png', import.meta.url).href },
    { id:'catalog.swipe', title:'קטלוג מוצרים', line:'כשיש הרשאת עריכה, הקישו על מוצר לעריכה או החליקו ימינה כדי לחשוף הסרה.',
      alt:'הקשה פותחת עריכת מוצר והחלקה ימינה חושפת כפתור להסרתו מהקטלוג.',
      gif:new URL('./guide-media/catalog.gif', import.meta.url).href, still:new URL('./guide-media/catalog.png', import.meta.url).href },
  ],
};

// Add release groups here with new, stable lesson IDs. They are listed only in
// Guides, never offered on launch. Existing onboarding IDs and opt-out stay intact.
const releaseGuides = [];
export function unseenReleaseLessons(lessons, seen) {
  return lessons.filter(({ id }) => !seen.has(id));
}

export function installGroceryGuides({ getStorage = () => localStorage } = {}) {
  const drawer = document.getElementById('settingsDrawer');
  const trigger = document.getElementById('openUsageGuideBtn');
  const drawerTrigger = document.getElementById('openSettingsDrawerBtn');
  const releaseMenu = document.getElementById('groceryReleaseGuides');
  const dialog = document.createElement('dialog');
  dialog.id = 'groceryUsageGuide';
  dialog.className = 'app-dialog grocery-guide-dialog';
  dialog.setAttribute('aria-labelledby', 'groceryGuideTitle');
  dialog.innerHTML = `
    <div class="grocery-guide-body">
      <div class="sheet-header grocery-guide-header">
        <h2 id="groceryGuideTitle" class="sheet-title" tabindex="-1"></h2>
        <button type="button" class="close-x-btn" data-guide="close" aria-label="סגירה">✕</button>
      </div>
      <section data-guide="offer" hidden>
        <p>שלוש דוגמאות קצרות לשימוש ברשימות, בפריטים ובקטלוג.</p>
        <div class="grocery-guide-actions">
          <button type="button" class="btn-submit-emerald" data-guide="start">פתיחת המדריך</button>
          <button type="button" class="btn-dialog-neutral" data-guide="later">אולי אחר כך</button>
        </div>
      </section>
      <section data-guide="example" hidden>
        <div class="grocery-guide-stephead">
          <h3 tabindex="-1" data-guide="lesson" aria-describedby="groceryGuideStep"></h3>
          <span id="groceryGuideStep" data-guide="step"></span>
        </div>
        <img data-guide="media" width="520" height="441" />
        <p data-guide="caption"></p>
        <div class="grocery-guide-actions grocery-guide-steps">
          <button type="button" class="btn-dialog-neutral" data-guide="previous">הקודם</button>
          <button type="button" class="btn-submit-emerald" data-guide="next"></button>
        </div>
        <button type="button" class="grocery-guide-quiet" data-guide="motion"></button>
      </section>
      <section data-guide="final" hidden>
        <h3 tabindex="-1" data-guide="done">סיימתם את המדריך</h3>
        <p>אפשר לחזור אליו בכל עת דרך ״מדריכים״ בתפריט הצד.</p>
        <div class="grocery-guide-actions">
          <button type="button" class="btn-submit-emerald" data-guide="finish">סיום</button>
          <button type="button" class="btn-dialog-neutral" data-guide="mute">לא להציג שוב</button>
        </div>
        <p class="grocery-guide-detail" data-guide="scope">הבחירה מכבה רק את ההצגה האוטומטית במכשיר או בדפדפן הזה.</p>
        <p class="grocery-guide-error" data-guide="error" role="alert" hidden></p>
        <button type="button" class="grocery-guide-quiet" data-guide="last">חזרה לדוגמה האחרונה</button>
      </section>
    </div>`;
  document.body.append(dialog);

  const part = key => dialog.querySelector(`[data-guide="${key}"]`);
  const title = dialog.querySelector('#groceryGuideTitle');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let guide = onboarding, lessons = onboarding.lessons, index = 0, mode = '', animationOverride = null;
  let launchHandled = false, returnFocus;

  function readSeen() {
    try {
      const value = JSON.parse(getStorage().getItem(SEEN_RELEASE_KEY) || '[]');
      return new Set(Array.isArray(value) ? value.filter(id => typeof id === 'string') : []);
    } catch { return new Set(); }
  }
  function renderReleaseMenu() {
    releaseMenu.replaceChildren();
    const seen = readSeen();
    for (const entry of releaseGuides) {
      const unseen = unseenReleaseLessons(entry.lessons, seen);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'settings-row grocery-guide-release';
      button.textContent = unseen.length ? `${entry.title} (${unseen.length} חדשים)` : entry.title;
      button.addEventListener('click', () => { drawer.close(); open(entry, unseen.length ? unseen : entry.lessons, 'example'); });
      releaseMenu.append(button);
    }
  }
  function markReleaseStepViewed() {
    if (guide === onboarding) return;
    try {
      const seen = readSeen(); seen.add(lessons[index].id);
      getStorage().setItem(SEEN_RELEASE_KEY, JSON.stringify([...seen]));
      renderReleaseMenu();
    } catch { /* Optional lesson tracking never blocks the viewer. */ }
  }
  function paintMedia() {
    const lesson = lessons[index];
    const animate = animationOverride ?? !motion.matches;
    const media = part('media');
    media.alt = lesson.alt;
    media.src = animate ? lesson.gif : lesson.still;
    part('motion').textContent = animate ? 'הצגת תמונה במקום הנפשה' : 'הפעלת הנפשה';
  }
  function paint(nextMode) {
    mode = nextMode;
    for (const panel of ['offer', 'example', 'final']) part(panel).hidden = panel !== mode;
    part('error').hidden = true;
    if (mode === 'example') {
      const lesson = lessons[index];
      part('lesson').textContent = lesson.title;
      part('step').textContent = `שלב ${index + 1} מתוך ${lessons.length}`;
      part('caption').textContent = lesson.line;
      part('previous').disabled = index === 0;
      part('next').textContent = index + 1 < lessons.length ? 'הבא' : 'לסיום';
      paintMedia();
    } else {
      part('media').removeAttribute('src');
      if (mode === 'final') {
        part('mute').hidden = guide !== onboarding;
        part('scope').hidden = guide !== onboarding;
      }
    }
    dialog.scrollTop = 0;
    const heading = mode === 'offer' ? title : part(mode === 'example' ? 'lesson' : 'done');
    if (dialog.open) heading.focus({ preventScroll: true });
  }
  function open(entry, selected, openingMode) {
    launchHandled = true;
    returnFocus = drawerTrigger;
    guide = entry; lessons = selected; index = 0; animationOverride = null;
    title.textContent = entry.title;
    paint(openingMode);
    if (!dialog.open) dialog.showModal();
    (openingMode === 'example' ? part('lesson') : title).focus({ preventScroll:true });
  }
  function maybeOffer() {
    if (launchHandled) return;
    launchHandled = true;
    if (document.querySelector('dialog[open]')) return;
    try { if (getStorage().getItem(ONBOARDING_OFF_KEY) === '1') return; }
    catch { return; } // Keep manual access if storage is blocked; don't nag on every launch.
    open(onboarding, onboarding.lessons, 'offer');
  }
  function afterSplash({ skip = false } = {}) {
    if (skip) { launchHandled = true; return; }
    const splash = document.getElementById('appLoadingSplash');
    if (!splash || splash.dataset.dismissed) maybeOffer();
    else document.addEventListener('grocery:splash-dismissed', maybeOffer, { once:true });
  }
  trigger.addEventListener('click', () => { drawer.close(); open(onboarding, onboarding.lessons, 'example'); });
  part('start').addEventListener('click', () => paint('example'));
  for (const key of ['close', 'later', 'finish']) part(key).addEventListener('click', () => dialog.close());
  part('previous').addEventListener('click', () => { if (index > 0) { index--; paint('example'); } });
  part('next').addEventListener('click', () => {
    if (mode !== 'example') return;
    markReleaseStepViewed();
    if (index + 1 < lessons.length) { index++; paint('example'); }
    else paint('final');
  });
  part('last').addEventListener('click', () => { index = lessons.length - 1; paint('example'); });
  part('motion').addEventListener('click', () => { animationOverride = !(animationOverride ?? !motion.matches); paintMedia(); });
  motion.addEventListener('change', () => { animationOverride = null; if (dialog.open && mode === 'example') paintMedia(); });
  part('mute').addEventListener('click', () => {
    if (mode !== 'final' || guide !== onboarding) return;
    try { getStorage().setItem(ONBOARDING_OFF_KEY, '1'); dialog.close(); }
    catch {
      const error = part('error');
      error.textContent = 'לא ניתן לשמור את הבחירה במכשיר הזה. אפשר לסיים את המדריך בלי לשמור.';
      error.hidden = false;
    }
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    mode = '';
    part('media').removeAttribute('src');
    if (!document.querySelector('dialog[open]')) returnFocus?.focus({ preventScroll:true });
  });
  paint('offer');
  renderReleaseMenu();
  return { afterSplash };
}
