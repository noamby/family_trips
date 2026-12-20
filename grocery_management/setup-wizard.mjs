// This wizard only validates public client config and prepares an app link.
import { decodeSetupWorkspace, DEFAULT_COLLECTIONS } from './src/connections/workspaces.js';
import { renderCloudShellScript } from './src/grocery-setup-script.mjs';
export { renderCloudShellScript };
const expected = ['apiKey','projectId','authDomain','appId'];
function assertPublicConfig(source) {
  if(!source || source.length>8192 || /private[\s_-]*key|service[\s_-]*account|refresh[\s_-]*token|BEGIN\s+[\w ]*PRIVATE KEY|client[\s_-]*secret|password/i.test(source)) throw new Error('הדביקו רק את בלוק החיבור, בלי סודות או פרטי חשבון שירות.');
}
export function parseWebConfig(input) {
  const source=String(input??'').trim();
  assertPublicConfig(source);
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

export function parseConnectionBlock(input) {
  const source=String(input??'').trim();
  assertPublicConfig(source);
  let raw;
  try { raw=JSON.parse(source); } catch { return parseWebConfig(source); }
  if (!Object.hasOwn(raw ?? {}, 'version')) return parseWebConfig(source);
  if (raw.version !== 1 || !raw.native || raw.collections?.shopping !== DEFAULT_COLLECTIONS.shopping ||
      raw.collections?.catalog !== DEFAULT_COLLECTIONS.catalog) throw new Error('העתיקו את כל בלוק החיבור שהטרמינל הדפיס.');
  const {config,collections,native}=decodeSetupWorkspace(raw);
  if (!config.appId || config.appId.split(':')[1] !== native.appId.split(':')[1])
    throw new Error('הגדרות ה-Web וה-Android אינן מאותו פרויקט Firebase.');
  return {version:1,config,collections,native};
}

if(typeof document!=='undefined') {
  const $=id=>document.getElementById(id),input=$('webConfig'),link=$('openSetup');
  function showConfig(value) {
    if(value){
      const url=new URL('./',location.href);
      url.hash=new URLSearchParams({'firebase-setup':JSON.stringify(value)}).toString();
      link.href=url.href;
    }else link.removeAttribute('href');
    $('openSetupBlock').hidden=!value;
  }
  input.addEventListener('input',()=>{showConfig(null);$('configFeedback').textContent='';});
  $('configForm').addEventListener('submit',event=>{
    event.preventDefault();
    try{
      const value=parseConnectionBlock(input.value);showConfig(value);
      const id=document.createElement('bdi');id.textContent=(value.config??value).projectId;
      $('configFeedback').replaceChildren('התצורה תקינה. בדקו שזה הפרויקט החדש: ',id,'.');
    }catch(error){showConfig(null);$('configFeedback').textContent=error.message;input.focus();}
  });
  const region=$('cloudShellRegion'),script=$('cloudSetupText'),copy=$('copyCloudSetup'),feedback=$('cloudSetupFeedback');
  let template,loading;
  const show=async()=>{
    copy.disabled=true;script.hidden=true;feedback.textContent='';
    if(!region.value)return;
    try{
      loading??=fetch('./makolet-cloud-setup.sh?v=2',{credentials:'same-origin'}).then(response=>{if(!response.ok)throw Error();return response.text();});
      template??=await loading;
      if(!region.value)return;
      script.value=renderCloudShellScript(template,region.value);script.hidden=false;copy.disabled=false;
    }catch{loading=null;feedback.textContent='טעינת הסקריפט נכשלה. בחרו אזור שוב כדי לנסות לטעון אותו מחדש.';}
  };
  region.addEventListener('change',show);
  copy.addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText(script.value);feedback.textContent='הסקריפט הועתק. הדביקו אותו בטרמינל של Cloud Shell.';}
    catch{script.focus();script.select();feedback.textContent='העתיקו ידנית את הטקסט המסומן.';}
  });
  $('configForm').hidden=false;
}
