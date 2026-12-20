import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ONBOARDING_OFF_KEY } from '../src/grocery-guides.js';

export async function exerciseUsageGuide(page, url, { platform, wizard } = {}) {
  const dialog = page.getByRole('dialog', { name:'מדריך שימוש', exact:true });
  const appMenu = page.locator('#openSettingsDrawerBtn');
  const part = name => page.locator(`[data-guide="${name}"]`);
  const screenshotDir = process.env.GUIDE_SCREENSHOT_DIR;
  async function capture(name) {
    if (!screenshotDir) return;
    await mkdir(screenshotDir, { recursive:true });
    await page.screenshot({ path:join(screenshotDir, `${platform}-${name}.png`), animations:'disabled' });
  }
  const off = () => page.evaluate(key => localStorage.getItem(key), ONBOARDING_OFF_KEY);
  async function openManually() {
    await appMenu.click();
    const drawer = page.locator('#settingsDrawer');
    const entry=drawer.getByRole('button',{name:'מדריכים',exact:true});
    assert.equal(await drawer.getByRole('button',{name:/מדריך שימוש/}).count(),0);
    await capture('menu');
    await entry.click();
    const hub=page.getByRole('dialog',{name:'מדריכים',exact:true});
    await hub.waitFor();
    const firebase=hub.getByRole(wizard?'link':'button',{name:/מדריך Firebase/});
    await firebase.waitFor();
    if(wizard)assert.equal(await firebase.evaluate(a=>a.href),wizard);
    await hub.getByRole('button',{name:/מדריך שימוש/}).click();
    await dialog.waitFor();
    assert.equal(await part('step').textContent(), 'שלב 1 מתוך 3');
    assert.equal(await part('previous').isDisabled(), true);
  }
  async function assertScopedMedia(ext) {
    const media = dialog.locator(`img[src$="${ext}"]`);
    await media.waitFor();
    const result = await media.evaluate(async img => {
      await img.decode();
      const m = img.getBoundingClientRect(), d = img.closest('dialog').getBoundingClientRect();
      return { src:new URL(img.currentSrc).pathname, height:img.naturalHeight, width:img.naturalWidth,
        contains:m.left >= d.left && m.right <= d.right, alt:img.alt };
    });
    assert.ok(result.src.endsWith(ext), result.src);
    assert.deepEqual([result.width, result.height], /\/items(?:[.-])/.test(result.src) ? [320,470] : [520,441]);
    assert.ok(result.contains);
    assert.ok(result.alt);
    return result.alt;
  }
  await page.goto(url);
  await dialog.getByRole('button', { name:'פתיחת המדריך' }).waitFor();
  assert.equal(await dialog.getByRole('link').count(), 0);
  assert.equal(await part('motion').count(), 0);
  await capture('launch');
  await dialog.getByRole('button', { name:'אולי אחר כך' }).click();
  await dialog.waitFor({ state:'hidden' });
  assert.equal(await off(), null);
  await page.reload();
  await part('start').waitFor();
  // Keyboard enters a native modal, can advance, and Escape leaves without saving.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await part('start').evaluate(el => document.activeElement === el), true);
  await page.keyboard.press('Enter');
  assert.equal(await part('lesson').evaluate(el => document.activeElement === el), true);
  await assertScopedMedia('.png'); // Test contexts request reduced motion.
  await page.emulateMedia({reducedMotion:'no-preference'});
  await assertScopedMedia('.gif');
  await part('next').click();
  const itemAlt = await assertScopedMedia('.gif');
  assert.match(itemAlt, /קו חוצה/);
  assert.equal(await part('motion').count(), 0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await assertScopedMedia('.png');
  await capture('items');
  await part('previous').click();
  assert.equal(await part('step').textContent(), 'שלב 1 מתוך 3');
  await part('next').click(); await part('next').click();
  assert.equal(await part('step').textContent(), 'שלב 3 מתוך 3');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await assertScopedMedia('.gif');
  assert.equal(await part('motion').count(), 0);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state:'hidden' });
  assert.equal(await off(), null);
  await page.waitForFunction(() => document.activeElement?.id === 'openSettingsDrawerBtn');
  await openManually();
  await part('next').click(); await part('next').click();
  assert.equal(await off(), null);
  assert.equal(await part('next').textContent(), 'לסיום');
  assert.equal(await part('final').count(), 0);
  await capture('finish');
  await page.evaluate(key => {
    const set = Storage.prototype.setItem;
    window.__restoreGuideStorage = () => { Storage.prototype.setItem = set; delete window.__restoreGuideStorage; };
    Storage.prototype.setItem = function(k, value) {
      if (k === key) throw new DOMException('Test storage unavailable', 'QuotaExceededError');
      return set.call(this, k, value);
    };
  }, ONBOARDING_OFF_KEY);
  await part('next').click(); await dialog.waitFor({ state:'hidden' });
  assert.equal(await off(), null);
  await page.evaluate(() => window.__restoreGuideStorage());
  await page.reload(); await part('start').click();
  await part('next').click(); await part('next').click();
  await part('next').click(); await dialog.waitFor({ state:'hidden' });
  assert.equal(await off(), '1');
  await assertOptedOutAfterFreshLoad(page, url);
  await openManually();
  await part('close').click();
  assert.equal(await off(), '1');
}

export async function assertOptedOutAfterFreshLoad(page, url) {
  await page.goto(url);
  const splash = page.locator('#appLoadingSplash');
  await splash.waitFor({ state:'detached' });
  assert.equal(await page.locator('#groceryUsageGuide').evaluate(dialog => dialog.open), false);
}
