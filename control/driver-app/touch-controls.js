// Use the same form values and submission handlers for touch and keyboard input.
const paths = {
  truck:'M2 6h12v11H2z M14 10h4l4 4v3h-8 M7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4 M18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  shield:'M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z M8 12l3 3 5-6',
  list:'M8 5H5v16h14V5h-3 M9 3h6v4H9z M8 13l2 2 5-5',
  money:'M4 4h16v17l-3-2-3 2-3-2-3 2-4-2z M8 8h8 M8 12h6',
  bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4z M10 20q2 3 4 0',
  plan:'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h6',
  scan:'M3 9V4h5 M16 4h5v5 M21 15v5h-5 M8 20H3v-5 M5 12h14',
  tool:'M14 4a6 6 0 0 0-7 8L3 17a2.4 2.4 0 0 0 4 3l5-6a6 6 0 0 0 8-8l-4 4-3-3 3-4z',
  camera:'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 0-8 0 4 4 0 0 0 8 0',
  menu:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  ok:'M3 12l6 6L21 6', warn:'M12 3L2 21h20z M12 9v5 M12 17v.5',
  stop:'M5 5l14 14 M19 5L5 19', unknown:'M9 8a3 3 0 1 1 5 2.4c-1.6 1.1-2 1.8-2 3.6 M12 18v.5',
  dot:'M18 12a6 6 0 1 0-12 0 6 6 0 0 0 12 0', calendar:'M3 5h18v16H3z M7 2v6 M17 2v6 M3 10h18 M8 15h2',
};
export function icon(name){
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
}
const marks={O:'ok',good:'ok',pass:'ok','△':'warn',warn:'warn',issue:'warn',urgent:'warn',X:'stop',fail:'stop',stop:'stop',unknown:'unknown',na:'dot'};
function button(label, glyph){
  const b=document.createElement('button');
  b.type='button';
  if(glyph)b.innerHTML=icon(glyph);
  b.append(document.createTextNode(label));
  return b;
}
function commit(control,value){
  control.value=value;
  for(const event of ['input','change'])control.dispatchEvent(new Event(event,{bubbles:true}));
}
function field(control){
  const label=control.closest('label'),box=document.createElement('div');
  box.className='touch-field';
  const caption=document.createElement('span');
  caption.className='field-caption';
  caption.textContent=label.firstChild.textContent.trim();
  box.append(caption);
  label.before(box);
  const tail=[...label.children].filter(el=>el!==control);
  box.append(control);
  for(const el of tail){el.setAttribute('aria-label',el.getAttribute('aria-label')||el.placeholder||caption.textContent);box.append(el);}
  label.remove();
  control.hidden=true;
  const group=document.createElement('div');
  group.setAttribute('role','group');
  group.setAttribute('aria-label',control.getAttribute('aria-label')||caption.textContent);
  control.after(group);
  control.addEventListener('invalid',e=>{e.preventDefault();group.querySelector('button:not(:disabled)')?.focus();});
  return group;
}
function choices(control,group){
  group.className='choice-grid';
  const options=[...control.options].filter(o=>o.value||(!control.required&&!control.hasAttribute('data-status')));
  for(const option of options){
    const glyph=marks[option.value]||(control.name==='vehicle'||control.id==='ocr-vehicle'?'truck':control.id==='ocr-provider'?'scan':'dot');
    const b=button(option.text.replace(/^[○△X] /,''),glyph);
    b.className='choice-tile'; b.dataset.tone=glyph; b.dataset.value=option.value;
    b.setAttribute('aria-pressed',String(option.selected));
    b.disabled=control.disabled||option.disabled;
    b.onclick=()=>{
      if(control.matches(':disabled'))return;
      for(const other of group.children)other.setAttribute('aria-pressed',String(other===b));
      commit(control,option.value);
    };
    group.append(b);
  }
  if(!options.length)group.textContent='연결된 차량 없음';
}
const two=n=>String(n).padStart(2,'0');
const kstToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
function calendar(control,group){
  group.className='touch-calendar';
  const monthly=control.type==='month',opener=button('','calendar'),panel=document.createElement('div');
  const current=document.createElement('span');opener.append(current);opener.className='calendar-open';panel.hidden=true;
  const label=()=>{current.textContent=control.value||'날짜 선택';opener.setAttribute('aria-expanded',String(!panel.hidden));};
  const inRange=value=>(!control.min||value>=control.min)&&(!control.max||value<=control.max);
  const pick=value=>{panel.hidden=true;commit(control,value);label();if(opener.isConnected)opener.focus();};
  let year,month;
  function draw(){
    panel.replaceChildren();
    const bar=document.createElement('div');bar.className='calendar-bar';
    const title=document.createElement('strong');title.textContent=year+'년'+(monthly?'':' '+month+'월');
    function shift(delta){
      const date=new Date(year+(monthly?delta:0),month-1+(monthly?0:delta),1);
      return [date.getFullYear(),date.getMonth()+1];
    }
    function nav(delta){
      const b=button(delta<0?'‹':'›');b.setAttribute('aria-label',(delta<0?'이전 ':'다음 ')+(monthly?'해':'달'));
      const [y,m]=shift(delta),prefix=monthly?String(y):y+'-'+two(m);
      b.disabled=!!((control.min&&prefix<control.min.slice(0,prefix.length))||(control.max&&prefix>control.max.slice(0,prefix.length)));
      b.onclick=()=>{[year,month]=[y,m];draw();panel.querySelector(delta<0?'button:first-child':'button:last-child')?.focus();};return b;
    }
    bar.append(nav(-1),title,nav(1));panel.append(bar);
    const grid=document.createElement('div');grid.className=monthly?'month-grid':'day-grid';
    if(!monthly){
      for(const d of '일월화수목금토'){const span=document.createElement('small');span.textContent=d;grid.append(span);}
      for(let i=0;i<new Date(year,month-1,1).getDay();i++)grid.append(document.createElement('span'));
    }
    const count=monthly?12:new Date(year,month,0).getDate();
    for(let n=1;n<=count;n++){
      const value=year+'-'+two(monthly?n:month)+(monthly?'':'-'+two(n)),b=button(String(n)+(monthly?'월':''));
      b.disabled=!inRange(value);b.setAttribute('aria-label',value);b.setAttribute('aria-pressed',String(value===control.value));b.onclick=()=>pick(value);grid.append(b);
    }
    panel.append(grid);
    if(!control.required&&control.dataset.key){const clear=button('날짜 지우기');clear.onclick=()=>pick('');panel.append(clear);}
    if(!monthly&&control.dataset.key){const years=document.createElement('div');years.className='year-jump';for(const offset of [-10,-1,1,10]){const b=button((offset>0?'+':'')+offset+'년');b.onclick=()=>{year+=offset;draw();};years.append(b);}panel.append(years);}
  }
  opener.onclick=()=>{panel.hidden=!panel.hidden;if(!panel.hidden){[year,month]=(control.value||kstToday()).split('-').map(Number);draw();}label();};
  panel.onkeydown=e=>{if(e.key==='Escape'){panel.hidden=true;label();opener.focus();}};
  control.addEventListener('touch-date-sync',label);
  group.append(opener,panel);label();
}
export function touchFields(root){
  for(const c of root.querySelectorAll('label select:not([hidden]),label input[type=date]:not([hidden]),label input[type=month]:not([hidden])')){
    const group=field(c);
    if(c.tagName==='SELECT')choices(c,group);else calendar(c,group);
  }
}
