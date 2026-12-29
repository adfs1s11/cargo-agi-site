// The assistant is a sibling of the route view. Closing it never re-renders the portal.
export function installStaffAssistant({profile,request,logout,home}) {
 const app=document.getElementById('app'), narrow=matchMedia('(max-width: 1099px)');
 const trigger=document.createElement('button'), dock=document.createElement('aside');
 trigger.type='button';trigger.className='sc-launch';
 trigger.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-8l-6 4v-4a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z"/><path d="M7 9h10M7 13h6"/></svg><span>업무 챗봇</span>';
 trigger.setAttribute('aria-controls','staff-assistant');
 trigger.setAttribute('aria-expanded','false');
 dock.id='staff-assistant';dock.hidden=true;dock.tabIndex=-1;
 dock.setAttribute('aria-label','직원 업무 챗봇');
 app.append(dock);
 if(['kgm_closing','field_inspector'].includes(profile.role)){
  trigger.classList.add('sc-special');app.append(trigger);
 }else document.querySelector('.topbar-user').prepend(trigger);
 let panel,loading=false,release,priorHash=location.hash;
 function layout(){
  const visible=!dock.hidden,full=visible&&narrow.matches;
  document.body.classList.toggle('sc-full',full);
  document.body.classList.toggle('sc-side',visible&&!full);
  trigger.setAttribute('aria-expanded',String(visible));
  if(!narrow.matches)release?.();
 }
 function close(){
  if(dock.hidden)return;
  panel?.pause();
  dock.hidden=true;layout();release?.();
  if(trigger.isConnected)trigger.focus({preventScroll:true});
 }
 async function open(){
  if(!dock.hidden||loading)return;
  dock.hidden=false;layout();
  dock.focus({preventScroll:true});
  if(panel){panel.resume();return}
  loading=true;
  dock.innerHTML='<div class="sc-prepare"><span role="status">업무 챗봇을 불러오고 있습니다…</span><button type="button">업무 화면으로</button></div>';
  dock.querySelector('button').onclick=close;
  try{
   const {mountStaffChat}=await import('./staff-chat.js');
   if(dock.isConnected&&!dock.hidden)panel=mountStaffChat(dock,{profile,request,logout,back:close});
  }catch{
   const line=dock.querySelector('[role=status]');
   if(line)line.textContent='챗봇을 불러오지 못했습니다. 연결을 확인한 뒤 다시 열어 주세요.';
  }finally{loading=false}
 }
 trigger.onclick=()=>dock.hidden?open():close();
 dock.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing){e.preventDefault();close()}
  e.stopPropagation();
 });
 narrow.addEventListener('change',layout);
 function alias(){
  if(!/^#\/staff-chat(?:\?|$)/.test(location.hash))return false;
  history.replaceState(history.state,'',priorHash&&!/^#\/staff-chat(?:\?|$)/.test(priorHash)?priorHash:home);
  priorHash=location.hash;open();return true;
 }
 window.addEventListener('hashchange',e=>{
  if(alias()){e.stopImmediatePropagation();return}
  priorHash=location.hash;
  if(narrow.matches)close();
 });
 window.addEventListener('workspace-auth-expired',()=>{panel?.clear();close()});
 // Old QR codes open the same dock. On small screens defer workspace reads until needed.
 if(alias()&&narrow.matches)return new Promise(resolve=>{release=()=>{release=null;resolve()}});
}
