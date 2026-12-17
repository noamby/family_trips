// This wizard has no Firebase credentials or SDK. It only prepares links and instructions.
const expected = ['apiKey','projectId','authDomain','appId'];
export function parseWebConfig(input) {
  const source=String(input??'').trim();
  if(!source || source.length>8192 || /private[\s_-]*key|service[\s_-]*account|refresh[\s_-]*token|BEGIN\s+[\w ]*PRIVATE KEY|client[\s_-]*secret|password/i.test(source)) throw new Error('מותר להדביק רק תצורת Web, בלי סודות או פרטי חשבון שירות.');
  let parsed;
  try { parsed=JSON.parse(source); } catch {
    // Accept the quoted properties in Firebase Console's usual Web JS snippet, without evaluating it.
    const block=source.match(/^(?:const\s+firebaseConfig\s*=\s*)?(\{[^{}]+\})\s*;?$/s)?.[1] ?? source.match(/\bconst\s+firebaseConfig\s*=\s*(\{[^{}]+\})\s*;/s)?.[1];
    if(!block) throw new Error('הדביקו את האובייקט firebaseConfig ממסוף Firebase.');
    parsed=Object.create(null);
    const pattern=/(?:^|[,{])\s*([A-Za-z][\w]*)\s*:\s*(['"])([^'"\r\n]{1,200})\2\s*(?=[,}])/g;
    for(const [,key,,value] of block.matchAll(pattern)) {
      if(Object.hasOwn(parsed,key)) throw new Error('יש שדה כפול בתצורה. העתיקו אותה מחדש.');
      parsed[key]=value;
    }
  }
  if(!parsed || typeof parsed!=='object' || Array.isArray(parsed) || !expected.every(k=>typeof parsed[k]==='string')) throw new Error('חסרים פרטי פרויקט Web. העתיקו את כל תצורת firebaseConfig.');
  const {apiKey,projectId,authDomain,appId}=parsed;
  if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)||!(/^[A-Za-z0-9_-]{20,128}$/.test(apiKey))||!(/^1:\d{1,20}:web:[a-f0-9]{4,80}$/i.test(appId))||authDomain!==`${projectId}.firebaseapp.com`) throw new Error('פרטי הפרויקט או דומיין ההתחברות אינם תואמים. העתיקו את תצורת ה-Web של הפרויקט החדש.');
  return {apiKey,projectId,authDomain,appId};
}

if(typeof document!=='undefined') {
  const $=id=>document.getElementById(id);
  const cards=[...$('wizardSteps').children];
  const nav=$('wizardControls'), prev=$('wizardBack'), next=$('wizardNext'), input=$('webConfig');
  const projectLinks=[...document.querySelectorAll('a[href^="https://console.firebase.google.com/project/_/"]')].map(a=>[a,a.href]);
  let step=0, config=null;
  function render(focus=false) {
    cards.forEach((card,i)=>card.hidden=i!==step);
    prev.disabled=step===0;
    next.disabled=step===cards.length-1||(step===0&&!config);
    $('wizardStep').textContent=`שלב ${step+1} מתוך ${cards.length}`;
    $('wizardMeter').value=step+1;
    if(focus) {
      const title=cards[step].querySelector('h2');title.tabIndex=-1;title.focus();
    }
  }
  function assign(value) {
    config=value;
    for(const [a,original] of projectLinks) a.href=value?original.replace('/project/_/',`/project/${value.projectId}/`):original;
    const link=$('openSetup');
    if(value) {
      const url=new URL('./',location.href);
      url.hash=new URLSearchParams({'firebase-setup':JSON.stringify(value)}).toString();
      link.href=url.href;
    } else link.removeAttribute('href');
    $('openSetupBlock').hidden=!value;
    $('wizardConnectHint').hidden=!value;
    render();
  }
  input.addEventListener('input',()=>{if(config)assign(null);$('configFeedback').textContent='';});
  $('configForm').addEventListener('submit',e=>{
    e.preventDefault();
    try {
      const value=parseWebConfig(input.value);assign(value);
      const id=document.createElement('bdi');id.textContent=value.projectId;
      $('configFeedback').replaceChildren('התצורה נבדקה במכשיר הזה. ודאו שזה הפרויקט החדש: ',id,'.');
    } catch(err) {assign(null);$('configFeedback').textContent=err.message;input.focus();}
  });
  prev.addEventListener('click',()=>{if(step>0){step--;render(true);}});
  next.addEventListener('click',()=>{if(step<cards.length-1&&(step!==0||config)){step++;render(true);}});
  $('studioHost').textContent=location.hostname;
  for(const button of document.querySelectorAll('[data-copy-rules]')) {
    const files={bootstrap:'./firestore.new-family-bootstrap.rules.txt',final:'./firestore.new-family-sharing-v2.rules.txt'};
    button.hidden=false;
    button.addEventListener('click',async()=>{
      const feedback=button.nextElementSibling;
      try {
        const r=await fetch(files[button.dataset.copyRules],{credentials:'same-origin'});
        if(!r.ok) throw new Error();
        const rules=await r.text();
        if(!rules.startsWith("rules_version = '2';")) throw new Error();
        await navigator.clipboard.writeText(rules);
        feedback.textContent='הכללים הועתקו. בדקו את שם הפרויקט במסוף לפני ההדבקה והפרסום.';
      } catch {feedback.textContent='לא ניתן להעתיק אוטומטית. פתחו את קובץ הכללים שמופיע בשלב הזה והעתיקו משם.';}
    });
  }
  render();
  $('wizardSteps').hidden=false;$('wizardProgress').hidden=false;$('configForm').hidden=false;nav.hidden=false;
}
