import {esc,icon} from '../core/utils.js';
import {intent,quickLinks} from './menu-intent.js';
const norm=s=>s.normalize('NFKC').replace(/\s/g,'').toLocaleLowerCase('ko');
let controller;
export function renderHeader({groups,current,context,active,directoryAllowed,hash,user,badges,ready}){
 const meta=document.querySelector('#app .foot-meta');
 const app=document.getElementById('app'),main=app?.querySelector('.main');
 if(!main||!groups.length){controller?.abort();if(meta)app?.querySelector('.sidebar-foot')?.append(meta);app?.classList.remove('hybrid');main?.querySelector('.mm-head')?.remove();return;}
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
 root.className='mm-head';
 root.innerHTML=`<div class="mm-tools"><a class="mm-brand" data-link href="${esc(hash(all[0]))}"><img src="assets/logo.png" alt="M&M통운"><b>통합관제</b></a>
 <label>${icon('search')}<input type="search" autocomplete="off" placeholder="업무 메뉴 검색" aria-label="업무 메뉴 검색" aria-controls="mm-results" aria-expanded="false"></label>
 <button type="button" data-topic="pins" aria-label="즐겨찾기" title="즐겨찾기">★<span> 즐겨찾기</span></button>
 <button type="button" data-topic="alerts" aria-label="알림 ${alerts.reduce((n,i)=>n+badges[i.id],0)}건"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 17h16l-2-4V9a6 6 0 00-12 0v4zM10 20q2 2 4 0"/></svg>${alerts.length?'<b>'+alerts.reduce((n,i)=>n+badges[i.id],0)+'</b>':''}</button>
 ${help?' <a data-link href="'+esc(hash(help))+'">업무 안내</a>':''}</div>
 <nav aria-label="업무 영역">${topics.map((g,j)=>'<button type="button" data-topic="'+j+'" '+(g===context?.group&&context.item.kind!=='h'?'class="on"':'')+'>'+esc(g.group)+'</button>').join('')}
 ${directoryAllowed?'<a href="#/work-menu" data-link>전체 메뉴 ›</a>':''}</nav>
 <div id="mm-results" hidden></div><div class="mm-week"></div>`;
 main.prepend(root);app.classList.add('hybrid');
 if(meta)root.querySelector('.mm-tools').append(meta);
 const search=root.querySelector('input'),panel=root.querySelector('#mm-results');
 const buttons=[...root.querySelectorAll('[data-topic]')];
 buttons.forEach(b=>{b.setAttribute('aria-expanded','false');b.setAttribute('aria-controls',panel.id);});
 let open='',trigger;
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
   const matches=all.filter(i=>norm([i.label,i.keywords,i.description].join('')).includes(q));
   headings=[['메뉴 검색',matches.filter(i=>i.kind!=='h')],['업무 안내',matches.filter(i=>i.kind==='h')],['바로가기',quick.filter(i=>norm(i.title+i.label).includes(q)),true]];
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
 root.onkeydown=e=>{
  if(e.key==='Escape'&&open){e.preventDefault();trigger?.focus();close();}
  if(e.key==='ArrowDown'&&open&&!panel.contains(e.target)){e.preventDefault();panel.querySelector('a')?.focus();}
  if(e.key==='Enter'&&e.target===search&&open==='search'){e.preventDefault();panel.querySelector('a')?.click();}
 };
 for(const event of ['pointerdown','focusin'])document.addEventListener(event,e=>{if(open&&!root.contains(e.target))close();},{signal});
 return root.querySelector('.mm-week');
}
