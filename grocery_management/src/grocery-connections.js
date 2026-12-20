import {createGroceryAvatar,googleAvatarUrl} from './grocery-households.js';
const paths={
 shield:'M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Zm-3-10 2 2 4-4',
 back:'M4 12h15m-6-6 6 6-6 6',plus:'M12 5v14M5 12h14',close:'m6 6 12 12M18 6 6 18',next:'m14.5 6-6 6 6 6',
 login:'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M3 12h12m-4-4 4 4-4 4',logout:'M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4m0-9h12m-4-4 4 4-4 4',
 home:'m4 10 8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',person:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2',
 cloud:'M7 18h11a4 4 0 0 0 .5-8A6 6 0 0 0 7 8a5 5 0 0 0 0 10Z',link:'M10 13a4 4 0 0 0 6 .5l3-3a4 4 0 1 0-5.7-5.7l-1.1 1.1m1.8 5a4 4 0 0 0-6-.5l-3 3a4 4 0 1 0 5.7 5.7l1.1-1.1',
 book:'M12 20V6M12 6C8 4 6 4 3 5v13c3-1 5-1 9 2M12 6c4-2 6-2 9-1v13c-3-1-5-1-9 2',
};
const icon=name=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
export const projectSharers=lists=>{
  const matches=new Map();let unknown=0;
  for(const entry of lists){
    const sharer=entry.sharer;
    if(!sharer){unknown++;continue;}
    const photo=googleAvatarUrl(sharer.photo), label=sharer.label||'';
    // An initial alone is not proof two lists were shared by the same person.
    const key=photo?`photo:${photo}`:`list:${entry.listId||entry.id||matches.size}`;
    if(!matches.has(key))matches.set(key,{photo,label});
  }
  return {shown:[...matches.values()].slice(0,2),more:Math.max(0,matches.size-2)+unknown};
};
const route='makoletConnectionsV1';
export function installConnectionManager({trigger,drawer,rows,onConnection,onAdd,guideUrl,storage,enter,onOpen,onClose,onAdmins,adminDialogId}){
  const doc=trigger.ownerDocument,win=doc.defaultView;
  const view=doc.createElement('main'), add=doc.createElement('dialog');
  view.id='groceryConnectionsPage';view.hidden=true;view.className='app-main grocery-connections-page';
  view.setAttribute('aria-labelledby','groceryConnectionsTitle');
  add.id='groceryConnectionsAdd';add.className='app-dialog grocery-connections-add';add.setAttribute('aria-labelledby','groceryConnectionAddTitle');
  add.setAttribute('closedby','closerequest');
  view.innerHTML=`<header class="connection-top"><button type="button" data-back aria-label="חזרה לרשימות הקניות">${icon('back')}</button><h1 id="groceryConnectionsTitle" tabindex="-1">ניהול חיבורים</h1><button type="button" data-add aria-haspopup="dialog" aria-controls="groceryConnectionsAdd" aria-label="הוספת חיבור">${icon('plus')}</button></header>
    <div class="connection-content"><div class="connection-intro"><span>פרויקטים במכולת</span><span data-count role="status"></span></div>
    <section data-own class="connection-group connection-own" aria-labelledby="connectionsOwn" hidden><h2 id="connectionsOwn">הפרויקטים שלי</h2><ul></ul></section>
    <section data-shared class="connection-group" aria-labelledby="connectionsShared" hidden><h2 id="connectionsShared">שותפו איתי</h2><ul></ul></section>
    <section data-other class="connection-group" aria-labelledby="connectionsOther" hidden><h2 id="connectionsOther">חיבורים נוספים</h2><ul></ul></section>
    <p data-empty class="connection-note" hidden>אין עדיין פרויקטים שמורים. אפשר להתחיל מכפתור ההוספה.</p>
    <p class="connection-note" data-storage></p><p data-action-error class="form-error-box" role="alert" hidden></p></div>`;
  add.innerHTML=`<header class="connection-add-header"><button type="button" data-choice-back aria-label="חזרה לבחירה" hidden>${icon('back')}</button><h2 id="groceryConnectionAddTitle" tabindex="-1">הוספת חיבור</h2><button type="button" data-close aria-label="סגירה">${icon('close')}</button></header>
    <div class="connection-add-body"><div data-choices><p>מה תרצו לעשות?</p>
    <button type="button" class="connection-choice" data-create>${icon('cloud')}<span><strong>להקים פרויקט חדש</strong><small>לרשימות שלכם</small></span>${icon('next')}</button>
    <button type="button" class="connection-choice" data-share>${icon('link')}<span><strong>להוסיף משיתוף</strong><small>עם קישור הזמנה שקיבלתם</small></span>${icon('next')}</button></div>
    <form data-form hidden><div data-settings-extra><p>המדריך יוצר פרויקט Firebase חדש ומפיק את הגדרות החיבור להדבקה.</p><a data-guide target="_blank" rel="noopener noreferrer">${icon('book')}<span>פתיחת מדריך ההקמה</span>${icon('next')}</a></div>
    <label for="groceryConnectionsConfig" data-field-label></label><textarea id="groceryConnectionsConfig" dir="ltr" rows="3" maxlength="8192" autocomplete="off" spellcheck="false"></textarea>
    <label for="groceryConnectionsInvite" data-invite-label hidden>קישור הזמנה</label><input id="groceryConnectionsInvite" type="url" dir="ltr" placeholder="https://…" maxlength="8192" autocomplete="off" spellcheck="false" hidden>
    <p data-form-error class="form-error-box" role="alert" hidden></p><button type="submit" class="btn-submit-emerald" disabled data-submit></button></form></div>`;
  const shell=doc.querySelector('main.app-main');
  const sign=doc.createElement('dialog');sign.className='app-dialog grocery-connections-add';sign.id='groceryConnectionSign';
  sign.setAttribute('aria-labelledby','groceryConnectionSignTitle');
  sign.innerHTML=`<header class="connection-add-header"><h2 id="groceryConnectionSignTitle" tabindex="-1">התחברות עם Google</h2><button type="button" data-close aria-label="סגירה">${icon('close')}</button></header>
    <form class="connection-add-body"><p data-sign-project></p><label class="connection-photo-choice"><input type="checkbox" autocomplete="off"> להציג את תמונת Google שלי לאנשים ששיתפתי איתם רשימות</label>
    <button type="submit" class="btn-submit-emerald">התחברות עם Google</button></form>`;
  doc.body.append(view,add,sign);
  const $=s=>view.querySelector(s), d=s=>add.querySelector(s);
  const field=d('textarea'),invite=d('input'),form=d('form'),submit=d('[data-submit]'),heading=d('h2');
  d('[data-guide]').href=guideUrl;
  $('[data-storage]').textContent=storage||'';
  let mode='choice', busy=false, pending=null, signTarget=null, signature='', scroll=0;
  const setText=(tag,value)=>{const node=doc.createElement(tag);node.textContent=value;return node;};
  const countText=count=>count===1?'רשימה אחת':`${count} רשימות`;
  function rowNode(row){
    const li=doc.createElement('li');li.className='connection-row';li.dataset.project=row.id;
    const avatars=doc.createElement('div');avatars.className='connection-avatars';
    const copies=projectSharers(row.lists||[]);
    if(row.own||!copies.shown.length){
      const placeholder=doc.createElement('span');placeholder.className='connection-avatar-placeholder';placeholder.innerHTML=icon(row.own?'home':'person');placeholder.setAttribute('aria-hidden','true');avatars.append(placeholder);
    }else{
      copies.shown.forEach(({label,photo})=>{const avatar=createGroceryAvatar(doc,label,photo);avatar.title=label?`המשתף: ${label}`:'תמונת משתף';avatar.removeAttribute('aria-hidden');avatar.setAttribute('aria-label',avatar.title);avatar.setAttribute('role','img');avatars.append(avatar);});
      if(copies.more){const extra=setText('span',`+${copies.more}`);extra.className='connection-avatar-more';extra.title='ברשימות נוספות פרטי המשתף אינם מוצגים כאן';avatars.append(extra);}
    }
    const identity=doc.createElement('span');identity.className='connection-name';identity.append(setText('bdi',row.label||row.id));identity.title=row.id;
    const email=setText('bdi',row.email||'אין חשבון מחובר');email.className='connection-account-email';if(row.email)email.dir='ltr';
    const info=doc.createElement('span');info.className='connection-account-label';info.append(setText('span','Google ·'),email);info.title=row.email||'';identity.append(info);
    const count=setText('span',Number.isSafeInteger(row.count)&&row.count>=0?countText(row.count):row.connected?'מספר לא זמין':'לא מחובר');count.className='connection-quantity';
    li.append(avatars,identity,count);
    if(row.manageAdmins&&onAdmins){
      const verified=Number.isSafeInteger(row.adminCount)&&row.adminCount>=0;
      const admin=doc.createElement('button');admin.type='button';admin.className='connection-admin-action';admin.dataset.adminProject=row.id;
      admin.setAttribute('aria-haspopup','dialog');if(adminDialogId)admin.setAttribute('aria-controls',adminDialogId);
      admin.title=`ניהול מנהלים: ${row.label||row.id}${verified?` (${row.adminCount})`:''}`;
      admin.setAttribute('aria-label',admin.title);admin.innerHTML=icon('shield');admin.append(setText('bdi',verified?String(row.adminCount):'·'));
      admin.disabled=Boolean(row.disabled);
      admin.addEventListener('click',()=>onAdmins(row.id));li.append(admin);
    }
    if(row.action){
      const b=doc.createElement('button');b.type='button';b.className='connection-account-action';b.dataset.connection=row.id;
      b.title=row.action==='logout'?'התנתקות':'התחברות עם Google';b.setAttribute('aria-label',`${b.title}: ${row.label||row.id}`);b.innerHTML=icon(row.action);b.disabled=Boolean(pending||row.disabled);
      b.addEventListener('click',()=>{
        if(row.action!=='login'){void changeAccount(row.id,false);return;}
        signTarget=row.id;sign.querySelector('input').checked=false;sign.querySelector('[data-sign-project]').textContent=`פרויקט: ${row.label||row.id}`;sign.showModal();sign.querySelector('h2').focus({preventScroll:true});
      });li.append(b);
    }
    return li;
  }
  const buttonFor=(attribute,id)=>[...view.querySelectorAll(`[${attribute}]`)].find(button=>button.getAttribute(attribute)===id);
  async function changeAccount(id,login,sharePhoto=false){
    const latest=rows().find(row=>row.id===id);
    if(!latest||pending||latest.disabled||latest.action!==(login?'login':'logout'))return;
    const err=$('[data-action-error]');err.hidden=true;pending=id;paint();
    try{if(await onConnection(id,login,{sharePhoto,onPhotoError:message=>{if(!view.hidden){err.textContent=message;err.hidden=false;}}})===false)throw Error();}
    catch{err.textContent=login?'לא ניתן להתחבר לפרויקט הזה. נסו שוב.':'לא ניתן לאמת שהניתוק נשמר. נסו שוב.';err.hidden=false;}
    finally{pending=null;paint();if(!view.hidden)buttonFor('data-connection',id)?.focus({preventScroll:true});}
  }
  sign.querySelector('[data-close]').addEventListener('click',()=>sign.close());
  sign.addEventListener('close',()=>{const id=signTarget;signTarget=null;sign.querySelector('input').checked=false;if(!view.hidden&&!pending)buttonFor('data-connection',id)?.focus({preventScroll:true});});
  sign.querySelector('form').addEventListener('submit',event=>{event.preventDefault();const id=signTarget,allowed=sign.querySelector('input').checked;sign.close();if(id)void changeAccount(id,true,allowed);});
  function paint(){
    if(view.hidden)return;
    const entries=rows(),next=JSON.stringify([entries,pending]);if(next===signature)return;signature=next;
    const focused=doc.activeElement?.dataset?.connection,focusAdmin=doc.activeElement?.dataset?.adminProject;
    $('[data-count]').textContent=`${entries.filter(row=>row.connected).length} מחוברים מתוך ${entries.length}`;
    $('[data-empty]').hidden=entries.length!==0;
    const sort=(a,b)=>(a.label||a.id).localeCompare(b.label||b.id,'he');
    for(const [section,predicate] of [['own',row=>row.own],['shared',row=>row.shared&&!row.own],['other',row=>!row.own&&!row.shared]]){
      const group=$(`[data-${section}]`), items=entries.filter(predicate).sort(sort);
      group.hidden=!items.length;group.querySelector('ul').replaceChildren(...items.map(rowNode));
    }
    if(focused)buttonFor('data-connection',focused)?.focus({preventScroll:true});
    else if(focusAdmin)buttonFor('data-admin-project',focusAdmin)?.focus({preventScroll:true});
  }
  function pick(next){
    mode=next;const choosing=mode==='choice', settings=mode==='settings';
    heading.textContent=choosing?'הוספת חיבור':settings?'הקמת פרויקט חדש':'הוספה משיתוף';
    d('[data-choices]').hidden=!choosing;d('[data-choice-back]').hidden=choosing;form.hidden=choosing;d('[data-settings-extra]').hidden=!settings;
    d('[data-field-label]').hidden=!settings;d('[data-field-label]').textContent='הגדרות החיבור';
    d('[data-invite-label]').hidden=settings;invite.hidden=settings;field.hidden=!settings;
    field.disabled=!settings;invite.disabled=settings;field.value=invite.value='';submit.disabled=true;
    submit.textContent=settings?'הוספת פרויקט':'הוספת קישור';d('[data-form-error]').hidden=true;
    if(add.open)heading.focus({preventScroll:true});
  }
  function changeScreen(open){
    if(open===!view.hidden)return;
    view.hidden=!open;doc.body.classList.toggle('grocery-connections-open',open);
    if(shell)shell.inert=open;
    if(open){scroll=win.scrollY;if(drawer.open)drawer.close();signature='';$('[data-action-error]').hidden=true;onOpen?.();paint();win.scrollTo(0,0);$('h1').focus({preventScroll:true});}
    else{if(add.open)add.close();if(sign.open)sign.close();onClose?.();win.scrollTo(0,scroll);enter?.focus({preventScroll:true});}
  }
  trigger.addEventListener('click',()=>{if(!win.history.state?.[route])win.history.pushState({...win.history.state,[route]:true},'');changeScreen(true);});
  $('[data-back]').addEventListener('click',()=>{if(win.history.state?.[route])win.history.back();else changeScreen(false);});
  win.addEventListener('popstate',()=>changeScreen(Boolean(win.history.state?.[route])));
  // Restoring a page after a reload should not reopen a stale management screen.
  if(win.history.state?.[route]){const next={...win.history.state};delete next[route];win.history.replaceState(next,'');}
  $('[data-add]').addEventListener('click',()=>{pick('choice');add.showModal();heading.focus({preventScroll:true});});
  d('[data-close]').addEventListener('click',()=>add.close());d('[data-choice-back]').addEventListener('click',()=>pick('choice'));
  d('[data-create]').addEventListener('click',()=>pick('settings'));d('[data-share]').addEventListener('click',()=>pick('link'));
  add.addEventListener('close',()=>{field.value=invite.value='';if(!view.hidden)$('[data-add]').focus({preventScroll:true});});
  for(const input of [field,invite])input.addEventListener('input',()=>{d('[data-form-error]').hidden=true;submit.disabled=busy||!input.value.trim();});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||mode==='choice')return;
    const input=mode==='settings'?field:invite;const value=input.value.trim();if(!value)return;
    const submitMode=mode;busy=true;submit.disabled=true;
    try{await onAdd(submitMode,value);if(add.open&&submitMode===mode)add.close();paint();}
    catch(error){if(add.open&&submitMode===mode){const err=d('[data-form-error]');err.textContent=error?.message||'לא ניתן להוסיף את הפרויקט.';err.hidden=false;input.focus();}}
    finally{busy=false;submit.disabled=!(mode==='settings'?field:invite).value.trim();}
  });
  return {refresh:paint,isOpen:()=>!view.hidden,focusAdmins:id=>{if(!view.hidden)buttonFor('data-admin-project',id)?.focus({preventScroll:true});}};
}
