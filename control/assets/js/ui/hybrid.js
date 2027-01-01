import {esc,icon} from '../core/utils.js';
import {intent,quickLinks} from './menu-intent.js';
const norm=s=>s.normalize('NFKC').replace(/\s/g,'').toLocaleLowerCase('ko');
// Name and former name take priority over keyword and description matches.
function matchRank(item,q){
 const label=norm(item.label),previous=norm(item.previousLabel||'');
 if(label===q)return 0;
 if(previous===q)return 1;
 if(label.includes(q))return 2;
 if(previous.includes(q))return 3;
 if(norm(item.keywords||'').includes(q))return 4;
 return norm(item.description||'').includes(q)?5:-1;
}
let controller,header;
export function renderHeader({groups,current,context,active,directoryAllowed,hash,user,badges,ready}){
 const meta=document.querySelector('#app .foot-meta');
 const app=document.getElementById('app'),main=app?.querySelector('.main');
 if(!main||!groups.length){controller?.abort();header=null;if(meta)app?.querySelector('.sidebar-foot')?.append(meta);app?.classList.remove('hybrid');main?.querySelector('.mm-head')?.remove();return;}
 controller?.abort();controller=new AbortController();
 const {signal}=controller;
 const all=groups.flatMap(g=>g.items),ids=new Set(all.map(i=>i.id));
 const topics=groups.filter(g=>g.items.some(i=>i.kind!=='h'));
 const help=all.find(i=>i.kind==='h');
 const quick=quickLinks.filter(i=>ids.has(i.id)&&ids.has(i.permission));
 const alerts=all.filter(i=>badges[i.id]>0&&ready(i.id));
 const key='mm.shortcuts.v1.'+user;
 let favorites=new Set();
 try{if(user)favorites=new Set(JSON.parse(localStorage.getItem(key)||'[]').filter(i=>ids.has(i)));}catch{}
 const root=main.querySelector('.mm-head')||document.createElement('header');
 // Keep the search input attached during data refreshes, including IME composition.
 const reuse=user&&header?.root===root&&header.user===user&&header.active===active;
 if(!reuse){
  header={root,user,active,composing:false};
  root.className='mm-head';
  root.innerHTML=`<div class="mm-tools"><a class="mm-brand" data-link><img src="assets/logo.png" alt="M&M통운"><b>통합관제</b></a>
 <label>${icon('search')}<input type="search" autocomplete="off" placeholder="업무 메뉴 검색" aria-label="업무 메뉴 검색" aria-controls="mm-results" aria-expanded="false"></label>
 <button type="button" data-topic="pins" aria-label="즐겨찾기" title="즐겨찾기">★<span> 즐겨찾기</span></button>
 <button type="button" data-topic="alerts"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 17h16l-2-4V9a6 6 0 00-12 0v4zM10 20q2 2 4 0"/></svg></button>
 </div><nav aria-label="업무 영역"></nav>
  <div id="mm-results" hidden></div><div class="mm-week"></div>`;
  if(!root.isConnected)main.prepend(root);
  app.classList.add('hybrid');
 }
 const view=header,tools=root.querySelector('.mm-tools'),alertsButton=tools.querySelector('[data-topic="alerts"]');
 tools.querySelector('.mm-brand').setAttribute('href',hash(all[0]));
 const total=alerts.reduce((n,i)=>n+badges[i.id],0);
 alertsButton.setAttribute('aria-label','알림 '+total+'건');
 let badge=alertsButton.querySelector('b');
 if(total){
  if(!badge){badge=document.createElement('b');alertsButton.append(badge);}
  badge.textContent=total;
 }else badge?.remove();
 let guide=tools.querySelector('[data-guide]');
 if(help){
  if(!guide){
   guide=document.createElement('a');guide.dataset.link='';guide.dataset.guide='';
   guide.textContent='업무 안내';alertsButton.after(guide);
  }
  guide.setAttribute('href',hash(help));
 }else guide?.remove();
 if(meta&&meta.parentElement!==tools)tools.append(meta);
 const nav=topics.map((g,j)=>'<button type="button" data-topic="'+j+'" '+(g===context?.group&&context.item.kind!=='h'?'class="on"':'')+'>'+esc(g.group)+'</button>').join('')+
  (directoryAllowed?'<a href="#/work-menu" data-link>전체 메뉴 ›</a>':'');
 if(nav!==view.nav){root.querySelector('nav').innerHTML=nav;view.nav=nav;}
 const search=tools.querySelector('input'),panel=root.querySelector('#mm-results');
 const restoreSearch=reuse&&search.getAttribute('aria-expanded')==='true';
 const focus=panel.contains(document.activeElement)?document.activeElement:null;
 const buttons=[...root.querySelectorAll('[data-topic]')];
 buttons.forEach(b=>{b.setAttribute('aria-expanded','false');b.setAttribute('aria-controls',panel.id);});
 let open='',trigger,direct=false;
 const close=()=>{open='';panel.hidden=true;panel.replaceChildren();for(const el of [...buttons,search])el.setAttribute('aria-expanded','false');};
 function entry(i,shortcut=false){
  const selected=favorites.has(i.id);
  let target=hash(i);
  if(shortcut){
   const params=new URLSearchParams(i.hash.split('?')[1]);
   const day=new URLSearchParams(hash(all.find(a=>a.id===i.id)).split('?')[1]).get('date')||current.params.get('date');
   if(day&&/^\d{4}-\d\d-\d\d$/.test(day)&&['board','formation'].includes(i.id))params.set('date',day);
   target='#/'+i.id+'?'+params;
  }
  return `<div class="mm-choice"><a href="${esc(target)}" data-link ${active===i.id&&!shortcut?'aria-current="page"':''}>${intent(i.kind)} ${esc(shortcut?i.title:i.label)}${!shortcut&&alerts.includes(i)?' · '+badges[i.id]:''}</a>${shortcut?'':'<button type="button" aria-label="'+esc(i.label)+' 즐겨찾기" aria-pressed="'+selected+'" data-pin="'+esc(i.id)+'">'+(selected?'★':'☆')+'</button>'}</div>`;
 }
 function show(which,el){
  close();open=which;trigger=el;el.setAttribute('aria-expanded','true');panel.hidden=false;
  const q=norm(search.value);
  let headings=[];
  if(which==='pins')headings=[['즐겨찾기',all.filter(i=>favorites.has(i.id))]];
  else if(which==='alerts')headings=[['불러온 자료 중 확인 필요',alerts]];
  else if(which==='search'){
   const ranked=all.map(item=>({item,rank:matchRank(item,q)})).filter(m=>m.rank>=0).sort((a,b)=>a.rank-b.rank);
   const matches=ranked.map(m=>m.item);
   headings=[['메뉴 검색',matches.filter(i=>i.kind!=='h')],['업무 안내',matches.filter(i=>i.kind==='h')],['바로가기',quick.filter(i=>norm(i.title+i.label).includes(q)),true]];
   const best=ranked[0],first=headings[0][1][0]||headings[1][1][0];
   const uniqueName=best&&best.rank<=3&&best.rank!==ranked[1]?.rank&&first===best.item;
   direct=uniqueName||matches.length+headings[2][1].length===1;
  }else headings=topics[Number(which)].tasks.map(t=>[t.label,t.items.filter(i=>i.kind!=='h')]);
  panel.innerHTML=headings.filter(([,items])=>items.length).map(([label,items,shortcut])=>'<section><strong>'+esc(label)+'</strong><div>'+items.map(i=>entry(i,shortcut)).join('')+'</div></section>').join('')||'<p role="status">'+(which==='pins'?'메뉴 옆 별표를 눌러 자주 쓰는 업무를 추가하세요.':which==='alerts'?'현재 불러온 자료에 표시할 알림이 없습니다. 각 업무에서 최신 상태를 확인하세요.':'일치하는 메뉴가 없습니다. 이전 메뉴명이나 짧은 단어로 검색하세요.')+'</p>';
 }
 root.onclick=e=>{
  const topic=e.target.closest('[data-topic]'),pin=e.target.closest('[data-pin]');
  if(topic){if(open===topic.dataset.topic)close();else show(topic.dataset.topic,topic);}
  if(pin){
   const id=pin.dataset.pin;
   if(favorites.has(id))favorites.delete(id);else favorites.add(id);
   try{if(user)localStorage.setItem(key,JSON.stringify([...favorites]));}catch{}
   pin.setAttribute('aria-pressed',String(favorites.has(id)));pin.textContent=favorites.has(id)?'★':'☆';
   if(open==='pins'){show(open,trigger);trigger.focus();}
  }
  if(e.target.closest('a'))close();
 };
 search.onfocus=search.oninput=search.onclick=()=>show('search',search);
 search.addEventListener('compositionstart',()=>{view.composing=true;},{signal});
 search.addEventListener('compositionend',()=>{view.composing=false;},{signal});
 root.onkeydown=e=>{
  if(e.isComposing||e.keyCode===229||view.composing)return;
  if(e.key==='Escape'&&open){e.preventDefault();trigger?.focus();close();}
  if(e.key==='ArrowDown'&&open&&!panel.contains(e.target)){e.preventDefault();panel.querySelector('a')?.focus();}
  if(e.key==='Enter'&&e.target===search&&open==='search'){
   e.preventDefault();
   if(e.repeat||!norm(search.value))return;
   const first=panel.querySelector('a');
   if(direct)first?.click();else first?.focus();
  }
 };
 if(restoreSearch){
  show('search',search);
  if(focus){
   const replacement=[...panel.querySelectorAll('a,[data-pin]')].find(el=>focus.matches('a')?
    el.matches('a')&&el.href===focus.href:el.dataset.pin===focus.dataset.pin);
   (replacement||search).focus({preventScroll:true});
  }
 }else close();
 for(const event of ['pointerdown','focusin'])document.addEventListener(event,e=>{if(open&&!root.contains(e.target))close();},{signal});
 // weeklyAlerts inserts its own slot and ignores detached results from older requests.
 const weekly=root.querySelector('.mm-week');
 weekly.replaceChildren();
 return weekly;
}
