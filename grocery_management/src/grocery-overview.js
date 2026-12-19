import { applyShoppingCount, renderListSharer } from './grocery-households.js';
import { isListId } from './grocery-access.js';

const STORAGE = 'grocery.hidden-lists.v1';
const roleText = role => role === 'write' ? 'עריכה' : 'צפייה בלבד';
const svg = (doc, path) => {
  const container=doc.createElementNS('http://www.w3.org/2000/svg','svg'), shape=doc.createElementNS(container.namespaceURI,'path');
  container.setAttribute('viewBox','0 0 24 24');container.setAttribute('aria-hidden','true');shape.setAttribute('d',path);container.append(shape);
  return container;
};
function scoped(entry) {
  if (entry?.own || !entry?.projectId || !entry?.accountKey || !isListId(entry.listId)) return '';
  return JSON.stringify([entry.projectId,entry.accountKey,entry.listId]);
}
export function hiddenListPreferences(getStorage) {
  const read = () => {
    try { const value=JSON.parse(getStorage().getItem(STORAGE)); return new Set(Array.isArray(value)?value.filter(x=>typeof x==='string').slice(-800):[]); }
    catch { return new Set(); }
  };
  let fallback=null;
  const current=()=>new Set(fallback??read());
  return {
    isHidden(entry) { const id=scoped(entry); return !!id&&current().has(id); },
    set(entry, hidden) {
      const id=scoped(entry); if(!id)return false;
      const entries=current(); if(hidden)entries.add(id);else entries.delete(id);
      try { getStorage().setItem(STORAGE,JSON.stringify([...entries].slice(-800))); fallback=null; } catch { fallback=entries; }
      return true;
    },
  };
}

export function installGroceryOverview({doc, onOpen, onNavigate, onPreviewChange=()=>{}, closeDrawer}) {
  const visible=doc.getElementById('shoppingListTabs'), hidden=doc.getElementById('groceryHiddenRows');
  const drawerHidden=doc.getElementById('navHiddenListsBtn'), hiddenNotice=doc.getElementById('groceryHiddenNotice');
  const dialog=doc.getElementById('groceryShareDetails'), title=doc.getElementById('groceryShareDetailsTitle');
  const hide=doc.getElementById('groceryHideThisList'), undo=doc.getElementById('groceryUndoHide');
  const preferences=hiddenListPreferences(()=>doc.defaultView.localStorage);
  let latest=new Map(), active=null, signature, focusedShare=null, undoEntry=null, timer=null;
  const element=(tag,className,text)=>{const node=doc.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
  const shareDetails=entry=>{
    const name=entry?.sharer?.displayName;
    return name?`שותף איתי על ידי ${name}`:'רשימה ששותפה איתי. שם השולח לא זמין.';
  };
  function freshFor(ref) {
    const entry=ref&&latest.get(ref.key);
    return entry && scoped(entry)===ref.scope ? entry : null;
  }
  function paintDetails(ref) {
    const entry=freshFor(ref);
    if(!entry || entry.own || preferences.isHidden(entry)){ if(dialog.open)dialog.close(); return false; }
    title.textContent=`גישה ל${entry.name}`;
    doc.getElementById('groceryShareDetailsActor').textContent=shareDetails(entry);
    doc.getElementById('groceryShareDetailsRole').textContent=roleText(entry.role);
    renderListSharer(doc.getElementById('groceryShareDetailsAvatar'),entry);
    hide.hidden=!scoped(entry);
    return true;
  }
  function details(key) {
    const ref={key,scope:scoped(latest.get(key))};
    if(!paintDetails(ref))return;
    focusedShare=ref;
    if(!dialog.open)dialog.showModal();
  }
  function render(entries, selected) {
    latest=entries; active=selected;
    const sig=JSON.stringify([selected,[...entries], [...entries].filter(([,v])=>preferences.isHidden(v)).map(([k])=>k)]);
    if(sig!==signature){
      signature=sig;
      const focus=doc.activeElement?.dataset;
      const visibleRows=[],hiddenRows=[];
      for(const [key,entry] of entries){
        const ref={key,scope:scoped(entry)};
        const hiddenEntry=preferences.isHidden(entry), row=element('div','grocery-list-card');
        row.setAttribute('role','listitem');row.dataset.cardKey=key;
        if(!entry.own){
          const avatar=element('button','grocery-overview-sharer'); avatar.type='button';avatar.dataset.shareKey=key;
          avatar.setAttribute('aria-label',`פרטי שיתוף של ${entry.name}`);
          const slot=element('span','shopping-list-sharer');avatar.append(slot);renderListSharer(slot,entry);
          avatar.addEventListener('click',()=>{if(freshFor(ref))details(key);});
          if(hiddenEntry){avatar.disabled=true;avatar.removeAttribute('aria-label');}
          row.append(avatar);
        }
        const text=element('span','grocery-overview-text');text.append(element('bdi','grocery-overview-name',entry.name));
        if(!entry.own)text.append(element('span','grocery-overview-role',roleText(entry.role)));
        if(hiddenEntry){
          row.append(text);
          const restore=element('button','grocery-restore-list','החזרה לתצוגה');restore.type='button';restore.dataset.restoreKey=key;
          restore.setAttribute('aria-label',`החזרה לתצוגה: ${entry.name}`);
          restore.addEventListener('click',()=>{
            const fresh=freshFor(ref);if(!fresh||!preferences.isHidden(fresh))return;
            if(preferences.set(fresh,false)){undoEntry=null;hiddenNotice.hidden=true;render(latest,active);onPreviewChange();doc.getElementById('groceryHiddenTitle')?.focus({preventScroll:true});}
          });
          row.append(restore);hiddenRows.push(row);
        }else{
          const open=element('button','grocery-open-list');open.type='button';open.dataset.listKey=key;open.dataset.listId=entry.domListId||entry.listId;
          if(entry.projectId)open.dataset.projectId=entry.projectId;
          open.setAttribute('aria-current',selected===key?'true':'false');
          const pill=element('span','grocery-overview-count'); const countText=applyShoppingCount(pill,entry.count);
          pill.textContent=countText;
          open.setAttribute('aria-label',`${entry.name}, ${countText}${entry.own?'':`, ${roleText(entry.role)}`}`);
          open.append(text,pill,svg(doc,'m14 6-6 6 6 6'));
          open.addEventListener('click',()=>{const fresh=freshFor(ref);if(fresh&&!preferences.isHidden(fresh))onOpen(key);});
          row.append(open);visibleRows.push(row);
        }
      }
      visible.replaceChildren(...visibleRows); hidden.replaceChildren(...hiddenRows);
      drawerHidden.hidden=!hiddenRows.length;
      doc.getElementById('groceryHiddenCount').textContent=String(hiddenRows.length);
      doc.getElementById('groceryHiddenEmpty').hidden=!!hiddenRows.length;
      doc.getElementById('groceryOverviewEmpty').hidden=!!visibleRows.length;
      if(focus?.listKey||focus?.shareKey||focus?.restoreKey){
        const field=focus.listKey?'listKey':focus.shareKey?'shareKey':'restoreKey';
        [...doc.querySelectorAll('[data-list-key],[data-share-key],[data-restore-key]')].find(el=>el.dataset[field]===focus[field])?.focus({preventScroll:true});
      }
    }
    if(dialog.open&&focusedShare)paintDetails(focusedShare);
    if(undoEntry && !freshFor(undoEntry)){undoEntry=null;hiddenNotice.hidden=true;}
  }
  drawerHidden.addEventListener('click',()=>{closeDrawer();onNavigate('hidden');});
  doc.getElementById('groceryShareDetailsClose').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{focusedShare=null;});
  hide.addEventListener('click',()=>{
    const ref=focusedShare,entry=freshFor(ref);
    if(!preferences.set(entry,true))return;
    dialog.close();undoEntry=ref;hiddenNotice.hidden=false;
    render(latest,active);onNavigate('overview');onPreviewChange();
    clearTimeout(timer);timer=setTimeout(()=>{undoEntry=null;hiddenNotice.hidden=true;},9000);
  });
  undo.addEventListener('click',()=>{
    const entry=freshFor(undoEntry);
    if(entry)preferences.set(entry,false);
    undoEntry=null;hiddenNotice.hidden=true;render(latest,active);onPreviewChange();
  });
  doc.defaultView.addEventListener('storage',event=>{if(event.key===STORAGE){signature=undefined;render(latest,active);onPreviewChange();}});
  return {render,isHidden:preferences.isHidden,details};
}

export function applyGroceryScreen(doc,view,{canOpen=true,canCreate=false,writable=false}={}) {
  const e=id=>doc.getElementById(id), list=view==='list', catalog=view==='catalog', overview=view==='overview', hidden=view==='hidden';
  e('tabShoppingList').classList.toggle('hidden',!list);
  e('tabProductCatalog').classList.toggle('hidden',!catalog);
  e('shoppingListSwitcher').hidden=!overview;
  e('groceryHiddenLists').hidden=!hidden;
  e('groceryBackBtn').hidden=!(list||hidden);
  e('groceryHeaderTools').hidden=!list||!canOpen;
  e('activeShoppingListTitle').hidden=!list;
  e('groceryMainTitle').hidden=list;
  e('groceryMainTitle').textContent=hidden?'רשימות מוסתרות':catalog?'קטלוג מוצרים':'רשימות קניות';
  e('newShoppingListBtn').hidden=!overview||!canCreate;
  e('openAddShoppingItemBtn').classList.toggle('hidden',!list||!writable);
  e('catalogThumbActions').classList.toggle('hidden',!catalog);
  for(const [id,enabled] of [['navTabShoppingBtn',overview||list],['navTabCatalogBtn',catalog],['navHiddenListsBtn',hidden]])
    e(id).setAttribute('aria-current',enabled?'page':'false');
}
