const glyphs={cloud:'M8 18h10a4 4 0 0 0 .6-7.9A6 6 0 0 0 7 8a5 5 0 0 0 1 10Z',local:'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 15h2',left:'m14 6-6 6 6 6'};
const icon=(kind,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${glyphs[kind]}"/></svg>`;
// Never auto-open a catalog while another connection is still being checked.
export function installCatalogSpaces(doc,{getState,show,onChoose}){
  const list=doc.getElementById('catalogSpaceChoices'),note=doc.getElementById('catalogSpaceStatus');
  const change=doc.getElementById('catalogChangeSpaceBtn'),label=doc.getElementById('catalogSelectedSpace');
  let waiting=false,signature='',timer;
  function sync(){
    const {spaces,pending}=getState();
    change.hidden=spaces.length<2;
    if(!waiting)return;
    const next=JSON.stringify([spaces.map(({key,name,detail})=>[key,name,detail]),Boolean(pending)]);
    if(next!==signature){
      signature=next;
      list.replaceChildren(...spaces.map(space=>{
        const button=doc.createElement('button'),name=doc.createElement('bdi'),identity=doc.createElement('span'),detail=doc.createElement('small');
        button.type='button';button.dataset.catalogSpace=space.key;button.className='catalog-space-choice';
        const local=space.key==='local';button.classList.toggle('catalog-space-local',local);
        button.innerHTML=`<span class="catalog-space-icon">${icon(local?'local':'cloud')}</span>`;
        name.textContent=space.name;identity.className='catalog-space-identity';identity.append(name);
        detail.textContent=local?'לא משויך לפרויקט Firebase':space.key;if(!local)detail.dir='ltr';identity.append(detail);button.append(identity);
        const tag=doc.createElement('small');tag.className='catalog-space-tag';tag.textContent=local?'מקומי':'Firebase';button.append(tag);button.insertAdjacentHTML('beforeend',icon('left',15));
        button.addEventListener('click',()=>choose(space.key));return button;
      }));
      note.textContent=pending?'בודק קטלוגים שמחוברים למכולת…':spaces.length?'בחרו את הפרויקט שממנו תרצו לפתוח את הקטלוג.':'אין קטלוג זמין. בדקו את החיבורים והגישה דרך התפריט.';
    }
    if(!pending&&spaces.length===1)choose(spaces[0].key);
  }
  function choose(key){
    const current=getState().spaces.find(space=>space.key===key);
    if(!current||!waiting)return false;
    waiting=false;clearTimeout(timer);label.textContent=current.name;onChoose(current);return true;
  }
  function open(){waiting=true;signature='';show();sync();clearTimeout(timer);
    // An unavailable check is not proof that there is only one catalog.
    if(waiting)timer=setTimeout(()=>{if(waiting&&getState().pending)note.textContent='לא כל החיבורים נטענו. בחרו קטלוג זמין או בדקו את החיבורים.';},6500);
  }
  function close(){waiting=false;clearTimeout(timer);list.replaceChildren();signature='';}
  change.addEventListener('click',open);
  return {open,sync,close};
}
