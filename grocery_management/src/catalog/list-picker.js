const listIcon='<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M9 5h11M9 12h11M9 19h11M4 5h.01M4 12h.01M4 19h.01"/></svg>';

// Nonmodal and anchored to the pressed cart. It holds only current, writable
// destination summaries; the caller verifies the selected destination again.
export function createCatalogListPicker(doc,{getChoices,onChoose}){
  const win=doc.defaultView,panel=doc.createElement('div');
  panel.id='catalogListPicker';panel.className='catalog-list-picker';panel.hidden=true;
  panel.setAttribute('role','group');panel.setAttribute('aria-labelledby','catalogListPrompt');
  const native=typeof panel.showPopover==='function';if(native)panel.setAttribute('popover','manual');
  const title=doc.createElement('strong'),options=doc.createElement('div');title.id='catalogListPrompt';
  panel.append(title,options);doc.body.append(panel);
  let anchor=null;
  function close(focus=false){
    if(!anchor)return;
    const previous=anchor;anchor=null;previous.setAttribute('aria-expanded','false');
    if(native&&panel.matches(':popover-open'))panel.hidePopover();
    panel.hidden=true;options.replaceChildren();
    if(focus&&previous.isConnected&&!previous.disabled)previous.focus({preventScroll:true});
  }
  function place(){
    if(!anchor)return;
    if(!anchor.isConnected||anchor.disabled||anchor.getClientRects().length===0){close();return;}
    const line=anchor.getBoundingClientRect(), sticky=doc.getElementById('groceryStickyTop')?.getBoundingClientRect().bottom??0;
    const vv=win.visualViewport, x=vv?.offsetLeft??0,y=vv?.offsetTop??0,w=vv?.width??win.innerWidth,h=vv?.height??win.innerHeight;
    const minTop=Math.max(y+6,sticky+5), maxBottom=y+h-6;
    if(line.bottom<=minTop||line.top>=maxBottom){close();return;}
    const below=maxBottom-line.bottom-8,above=line.top-minTop-8;
    const onTop=below<Math.min(panel.scrollHeight,210)&&above>below;
    panel.style.maxHeight=`${Math.max(0,onTop?above:below)}px`;
    if((onTop?above:below)<56){close();return;}
    const width=panel.offsetWidth, height=panel.offsetHeight;
    panel.style.left=`${Math.max(x+6,Math.min(line.left-2,x+w-width-6))}px`;
    panel.style.top=`${onTop?line.top-height-8:line.bottom+8}px`;
  }
  function open(product,button){
    if(anchor===button){close();return;}
    close();
    const choices=getChoices();
    if(!product||!choices.length||!button.isConnected||button.disabled)return;
    anchor=button;title.textContent=`להוסיף ${product.name} לרשימה:`;
    for(const choice of choices){
      const option=doc.createElement('button'), label=doc.createElement('bdi');
      option.type='button';option.dataset.catalogDestination=choice.key;
      option.innerHTML=listIcon;label.textContent=choice.name;option.append(label);
      if(choice.detail){const detail=doc.createElement('small');detail.textContent=choice.detail;option.append(detail);}
      option.addEventListener('click',()=>{close(true);void onChoose(product,choice);});
      options.append(option);
    }
    button.setAttribute('aria-expanded','true');panel.hidden=false;
    if(native)panel.showPopover();
    place();if(anchor)options.firstElementChild?.focus({preventScroll:true});
  }
  doc.addEventListener('pointerdown',e=>{if(anchor&&!panel.contains(e.target)&&!anchor.contains(e.target))close();},true);
  doc.addEventListener('keydown',e=>{
    if(!anchor)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return;}
    const buttons=[...options.children],index=buttons.indexOf(doc.activeElement);
    if(index<0||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();
    const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(index+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;
    buttons[next]?.focus();
  },true);
  doc.addEventListener('focusin',e=>{if(anchor&&!panel.contains(e.target)&&!anchor.contains(e.target))close();});
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)close();});
  win.addEventListener('resize',place);win.addEventListener('scroll',place,{capture:true,passive:true});
  win.visualViewport?.addEventListener('resize',place);
  return {open,close};
}
