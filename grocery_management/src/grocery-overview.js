import { applyShoppingCount, renderListSharer } from './connections/households.js';
import { isListId } from './sharing/access.js';

const STORAGE = 'grocery.hidden-lists.v1';
const editIcon='m4 16-1 5 5-1L21 7l-4-4L4 16ZM15 5l4 4';
const trashIcon='M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3';
const hideIcon='M3 3l18 18M10 5h2c6 0 10 7 10 7a19 19 0 0 1-3 4m-3 2c-1 1-3 1-4 1-6 0-10-7-10-7a17 17 0 0 1 4-4';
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

export function installGroceryOverview({doc, onOpen, onNavigate, onPreviewChange=()=>{}, closeDrawer, onRename=()=>{}, onDelete=()=>{}}) {
  const visible=doc.getElementById('shoppingListTabs'), hidden=doc.getElementById('groceryHiddenRows');
  const drawerHidden=doc.getElementById('navHiddenListsBtn'), hiddenNotice=doc.getElementById('groceryHiddenNotice');
  const dialog=doc.getElementById('groceryShareDetails'), title=doc.getElementById('groceryShareDetailsTitle');
  const hide=doc.getElementById('groceryHideThisList'), undo=doc.getElementById('groceryUndoHide');
  const hideConfirm=doc.getElementById('groceryHideConfirm'), hideConfirmTitle=doc.getElementById('groceryHideConfirmTitle');
  const rename=doc.getElementById('groceryRenameListDialog'), renameForm=doc.getElementById('groceryRenameListForm');
  const preferences=hiddenListPreferences(()=>doc.defaultView.localStorage);
  let latest=new Map(), active=null, signature, focusedShare=null, undoEntry=null, pendingHide=null, pendingRename=null, timer=null;
  const element=(tag,className,text)=>{const node=doc.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
  const shareDetails=entry=>{
    const name=entry?.sharer?.displayName;
    return name?`שותף איתי על ידי ${name}`:'רשימה ששותפה איתי. שם השולח לא זמין.';
  };
  const identity=entry=>JSON.stringify([entry?.projectId??null,entry?.accountKey??null,entry?.listId??null,Boolean(entry?.own)]);
  function freshFor(ref) {
    const entry=ref&&latest.get(ref.key);
    return entry && identity(entry)===ref.identity ? entry : null;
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
    const ref={key,identity:identity(latest.get(key))};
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
        const ref={key,identity:identity(entry)};
        const hiddenEntry=preferences.isHidden(entry), row=element('div','grocery-list-card');
        row.setAttribute('role','listitem');row.dataset.cardKey=key;
        const surface=hiddenEntry?row:element('div','grocery-list-row-surface');
        if(!entry.own){
          const avatar=element('button','grocery-overview-sharer'); avatar.type='button';avatar.dataset.shareKey=key;
          avatar.setAttribute('aria-label',`פרטי שיתוף של ${entry.name}`);
          const slot=element('span','shopping-list-sharer');avatar.append(slot);renderListSharer(slot,entry);
          avatar.addEventListener('click',()=>{if(freshFor(ref))details(key);});
          if(hiddenEntry){avatar.disabled=true;avatar.removeAttribute('aria-label');}
          surface.append(avatar);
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
          open.addEventListener('click',()=>{
            if(Math.abs(row.scrollLeft)>22)row.scrollTo({left:0,behavior:'instant'});
            const fresh=freshFor(ref);if(fresh&&!preferences.isHidden(fresh))onOpen(key);
          });
          surface.append(open);row.append(surface);
          const actions=[];
          const addAction=(type,label,icon,run)=>{
            const action=element('button',`grocery-list-swipe-action grocery-list-swipe-${type}`);
            action.type='button';action.dataset.actionKey=key;action.dataset.actionType=type;
            action.setAttribute('aria-label',`${label}: ${entry.name}`);action.title=label;action.append(svg(doc,icon));
            action.addEventListener('focus',()=>action.scrollIntoView({block:'nearest',inline:'nearest'}));
            action.addEventListener('click',()=>{const fresh=freshFor(ref);if(fresh)run(fresh);row.scrollTo({left:0,behavior:'instant'});});
            actions.push(action);
          };
          if(entry.canDelete)addAction('delete','מחיקת רשימה',trashIcon,fresh=>{if(fresh.canDelete)onDelete(key,fresh);});
          if(entry.canRename)addAction('rename','עריכת שם',editIcon,fresh=>{if(fresh.canRename)showRename(ref,fresh);});
          if(!entry.own&&scoped(entry))addAction('hide','הסתרת רשימה',hideIcon,()=>showHide(ref));
          if(actions.length){
            row.classList.add('grocery-list-swipe');
            const tray=element('div','grocery-list-swipe-actions');tray.append(...actions);row.append(tray);
            row.addEventListener('scroll',()=>surface.style.setProperty('--slide',`${Math.max(0,Math.round(Math.abs(row.scrollLeft))-8)}px`),{passive:true});
            row.addEventListener('keydown',event=>{
              if(event.key==='Escape'&&Math.abs(row.scrollLeft)>22){event.preventDefault();row.scrollTo({left:0,behavior:'instant'});open.focus({preventScroll:true});}
              else if((event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))&&event.target===open){event.preventDefault();actions[0].focus();}
            });
            open.addEventListener('contextmenu',event=>{event.preventDefault();actions[0].focus();});
          }
          visibleRows.push(row);
        }
      }
      visible.replaceChildren(...visibleRows); hidden.replaceChildren(...hiddenRows);
      drawerHidden.hidden=!hiddenRows.length;
      doc.getElementById('groceryHiddenCount').textContent=String(hiddenRows.length);
      doc.getElementById('groceryHiddenEmpty').hidden=!!hiddenRows.length;
      doc.getElementById('groceryOverviewEmpty').hidden=!!visibleRows.length;
      if(focus?.listKey||focus?.shareKey||focus?.restoreKey||focus?.actionKey){
        const field=focus.listKey?'listKey':focus.shareKey?'shareKey':focus.restoreKey?'restoreKey':'actionKey';
        [...doc.querySelectorAll('[data-list-key],[data-share-key],[data-restore-key],[data-action-key]')].find(el=>el.dataset[field]===focus[field]&&el.dataset.actionType===focus.actionType)?.focus({preventScroll:true});
      }
    }
    if(dialog.open&&focusedShare)paintDetails(focusedShare);
    if(hideConfirm.open&&!freshFor(pendingHide))hideConfirm.close();
    if(rename.open&&!freshFor(pendingRename))rename.close();
    if(undoEntry && !freshFor(undoEntry)){undoEntry=null;hiddenNotice.hidden=true;}
  }
  drawerHidden.addEventListener('click',()=>{closeDrawer();onNavigate('hidden');});
  doc.getElementById('groceryShareDetailsClose').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{focusedShare=null;});
  function showHide(ref){
    const entry=freshFor(ref);
    if(!entry||!scoped(entry)||preferences.isHidden(entry))return;
    if(dialog.open)dialog.close();
    pendingHide=ref;hideConfirmTitle.textContent=`להסתיר את \"${entry.name}\"?`;
    hideConfirm.showModal();
  }
  hide.addEventListener('click',()=>showHide(focusedShare));
  doc.getElementById('groceryHideCancel').addEventListener('click',()=>hideConfirm.close());
  hideConfirm.addEventListener('close',()=>{pendingHide=null;});
  doc.getElementById('groceryHideConfirmBtn').addEventListener('click',()=>{
    const ref=pendingHide,entry=freshFor(ref);
    if(!preferences.set(entry,true))return;
    hideConfirm.close();undoEntry=ref;hiddenNotice.hidden=false;
    render(latest,active);onNavigate('overview');onPreviewChange();
    clearTimeout(timer);timer=setTimeout(()=>{undoEntry=null;hiddenNotice.hidden=true;},9000);
  });
  function showRename(ref,entry){
    pendingRename={...ref,name:entry.name};
    doc.getElementById('groceryRenameListName').value=entry.name;
    doc.getElementById('groceryRenameListError').textContent='';
    rename.showModal();
  }
  doc.getElementById('groceryRenameListCancel').addEventListener('click',()=>rename.close());
  rename.addEventListener('close',()=>{pendingRename=null;});
  renameForm.addEventListener('submit',async event=>{
    event.preventDefault();
    const ref=pendingRename, entry=freshFor(ref), field=doc.getElementById('groceryRenameListName');
    const submit=doc.getElementById('groceryRenameListSave'), error=doc.getElementById('groceryRenameListError');
    if(submit.disabled)return;
    if(!entry?.canRename||entry.name!==ref.name){error.textContent='הרשימה השתנתה. פתחו מחדש את עריכת השם.';return;}
    submit.disabled=true;error.textContent='';
    try{await onRename(ref.key,entry,field.value);if(rename.open)rename.close();}
    catch(e){if(rename.open)error.textContent=e?.message||'לא ניתן לשמור את השם.';}
    finally{submit.disabled=false;}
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
  const e=id=>doc.getElementById(id), list=view==='list', catalog=view==='catalog', catalogPick=view==='catalog-pick', overview=view==='overview', hidden=view==='hidden';
  e('tabShoppingList').classList.toggle('hidden',!list);
  e('tabProductCatalog').classList.toggle('hidden',!catalog);
  const catalogPage=e('catalogSpacePage');if(catalogPage)catalogPage.hidden=!catalogPick;
  e('shoppingListSwitcher').hidden=!overview;
  e('groceryHiddenLists').hidden=!hidden;
  e('groceryBackBtn').hidden=!(list||hidden);
  e('groceryHeaderTools').hidden=!list||!canOpen;
  e('activeShoppingListTitle').hidden=!list;
  e('groceryMainTitle').hidden=list;
  e('groceryMainTitle').textContent=hidden?'רשימות מוסתרות':catalog?'קטלוג מוצרים':catalogPick?'בחירת קטלוג':'רשימות קניות';
  e('newShoppingListBtn').hidden=!overview||!canCreate;
  e('catalogThumbActions').classList.toggle('hidden',!catalog);
  const catalogHeader=e('groceryStickyTop');
  if(catalogHeader){
    catalogHeader.toggleAttribute('data-catalog',catalog);
    e('catalogStickySearch').hidden=!catalog;
    e('catalogCountBadge').hidden=!catalog;
  }
  for(const [id,enabled] of [['navTabShoppingBtn',overview||list],['navTabCatalogBtn',catalog||catalogPick],['navHiddenListsBtn',hidden]])
    e(id).setAttribute('aria-current',enabled?'page':'false');
}
