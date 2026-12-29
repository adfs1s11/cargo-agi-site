import {mountInspection} from './tesla-inspection.js';
import {lastDigits,readButton,stopVoice} from '../core/voice-tools.js?v=voice1';
import {esc} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';

const vinPattern=/^[A-HJ-NPR-Z0-9]{17}$/;
const cameraIcon='<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/></svg>';
const zoneButton=(zone,selected)=>'<button type="button" class="btn" data-zone="'+zone+'" aria-pressed="'+(selected===zone)+'">'+zone+'</button>';

export function mountAgentYard(host,request=args=>workspaceRpc('mm_agent_yard',args),sync=args=>workspaceRpc('mm_yard_refresh',args,{timeoutMs:10000})){
 host.innerHTML='<div class="role-card"><button class="btn btn-primary yard-camera" type="button" data-camera>'+cameraIcon+' QR 실시간 촬영</button><div data-live hidden><div class="yard-preview"><video muted playsinline autoplay></video><span aria-hidden="true"></span></div><button class="btn" type="button" data-stop>촬영 닫기</button></div><button class="btn" type="button" data-album>사진에서 QR 읽기</button><input data-photo type="file" accept="image/*" hidden><details><summary>차대번호 직접 입력</summary><form><label>차대번호 17자리<input autocomplete="off" autocapitalize="characters" maxlength="17" required></label><button class="btn" type="submit">차량 확인</button></form></details></div><p role="status" aria-live="polite"></p><div data-match></div><div data-picker></div>';
 const q=s=>host.querySelector(s),status=q('[role=status]'),match=q('[data-match]'),picker=q('[data-picker]');
 let qrRead=false,seq=0,vin='',orders=[],order=null,zone='',ten='',saving=false;
 const live=q('[data-live]'),video=q('video'),camera=q('[data-camera]');
 const canvas=document.createElement('canvas');
 let closeCamera=()=>{};
 const current=n=>seq===n&&host.isConnected;
 const panel=document.createElement('section');
 panel.className='role-card yard-sync';panel.hidden=true;
 picker.after(panel);
 const inspection=mountInspection(host,{
   clear:(message='')=>{reset(message);q('form').reset();},
   open:raw=>lookup(raw,reset('')),draw
 });
 const kst=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 const workDay=offset=>{
  const date=new Date(kst()+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()+offset);
  return date.toISOString().slice(0,10);
 };
 const time=t=>t?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t)):'기록 없음';
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 function retryPanel(n,raw,message=''){
  if(!current(n))return;
  const readByQR=qrRead;panel.hidden=false;
  const next=inspection.nextDay();
  const later=next>workDay(1);
  panel.innerHTML='<b>배차가 안 보이나요?</b><p>'+(later?'다음 근무일 '+esc(next)+' 배차도 조회합니다. 다음 근무일 시트는 자동으로 갱신됩니다.':'구글시트의 운송일을 선택하세요. 갱신 후 같은 차대번호를 다시 찾습니다.')+'</p>'+
   '<div class="yard-days"><button type="button" class="btn btn-primary" data-sync="0">오늘 갱신</button><button type="button" class="btn btn-primary" data-sync="1">내일 갱신</button></div>'+
   '<p role="status" data-progress></p><button type="button" class="btn" data-again>같은 차량 다시 조회</button><p>계속 없으면 배차 담당자에게 운송일과 차대번호 끝 7자리를 알려주세요.</p>';
  const note=panel.querySelector('[data-progress]');
  const here=()=>current(n)&&note.isConnected;
  note.textContent=message;
  if(later){
   panel.querySelector('[data-again]').textContent='다음 근무일 '+next.slice(5).replace('-','/')+' 포함 · 다시 조회';
  }
  panel.querySelector('[data-again]').onclick=()=>{if(here())lookup(raw,reset(''),'',readByQR);};
  for(const button of panel.querySelectorAll('[data-sync]')){
   const offset=Number(button.dataset.sync),day=workDay(offset);
   button.textContent=(offset?'내일':'오늘')+' '+day.slice(5).replace('-','/')+' 갱신';
   button.onclick=async()=>{
    if(!here()||button.disabled)return;
    if(day!==workDay(offset)){retryPanel(n,raw,'날짜가 변경됐습니다. 다시 선택하세요.');return;}
    panel.querySelectorAll('button').forEach(b=>b.disabled=true);
    note.textContent='배차 갱신 요청 중…';
    try{
     let job=await sync({p_day:day,p_start:true});
     const until=Date.now()+45000;
     while(here()&&job.status==='running'&&Date.now()<until){
      note.textContent=day+' · '+(job.reused?'서버 대조 진행 중':'갱신 진행 중')+' · 마지막 성공 '+time(job.last);
      await wait(3000);
      if(!here())return;
      job=await sync({p_day:day,p_start:false});
     }
     if(!here())return;
     if(job.day!==day||day!==workDay(offset)){retryPanel(n,raw,'운송일을 다시 확인하세요.');return;}
     if(job.status==='verified'){
      const msg=(job.reused?'최근 갱신 결과 사용':'대조 완료')+' · '+time(job.last)+(job.wait>0?' · '+job.wait+'초 후 새 요청 가능':'');
      await lookup(raw,reset('같은 차량 재조회 중…'),msg,readByQR);return;
     }
     const reasons={running:'대조 중입니다. 잠시 후 같은 차량을 다시 조회하세요.',disabled:'자동 연결이 꺼져 있습니다. 관리자에게 알려주세요.',failed:'갱신하지 못했습니다. 기존 배차는 유지됩니다.',no_tab:'해당 운송일의 시트 탭이 없습니다.',busy:'서버에서 대조 중입니다. 잠시 후 다시 시도하세요.'};
     note.textContent=(reasons[job.status]||'갱신 상태를 확인하세요.')+' · 마지막 성공 '+time(job.last)+(job.wait>0?' · '+job.wait+'초 후 재요청 가능':'');
    }catch{if(here())note.textContent='갱신 상태를 확인하지 못했습니다. 연결과 로그인을 확인한 뒤 같은 차량을 다시 조회하세요.';}
    finally{if(here())panel.querySelectorAll('button').forEach(b=>b.disabled=false);}
   };
  }
 }
 function reset(message){
  stopVoice();
  panel.hidden=true;panel.replaceChildren();
  closeCamera();
  seq++;qrRead=false;vin='';orders=[];order=null;zone='';ten='';match.replaceChildren();picker.replaceChildren();status.textContent=message;
  return seq;
 }
 function select(row){
  order=row;zone='';ten='';
  match.innerHTML='<div class="role-card"><b>'+esc(row.model||'상품차량')+(row.round?' · 재출고 -'+esc(row.round):'')+' · '+esc(vin)+'</b><p>'+esc(row.origin||'출발지 미입력')+' → '+esc(row.destination||'도착지 미입력')+'</p><p>배차 '+esc(row.day)+(row.arrival?' · 도착 '+esc(row.arrival):'')+'</p><strong>현재 위치 '+esc(row.position||'미등록')+'</strong></div>';
  status.textContent=(qrRead?'QR 확인':'수기 조회 · QR 미확인')+' · 차량 위치를 선택하세요.';draw();
  match.firstElementChild.append(readButton(()=>[row.model,lastDigits(vin),row.day,
   '출발지 '+(row.origin||'미입력'),'도착지 '+(row.destination||'미입력'),row.arrival&&'도착 '+row.arrival,
   '현재 위치 '+(row.position||'미등록'),status.textContent].filter(Boolean).join('. '),'차량 정보 듣기'));
 }
 async function lookup(raw,n,feedback='',scanned=false){
  if(!current(n))return;
  qrRead=scanned;vin=raw.trim().toUpperCase();
  if(!vinPattern.test(vin)){status.textContent='차대번호 17자리를 확인하세요.';return;}
  if(inspection.edit(vin,match,status,picker))return;
  status.textContent='배차판에서 차량 확인 중…';
  try{
   const rows=await request({p_vin:vin});if(!current(n))return;
   orders=rows;
   if(!orders.length){status.textContent='오늘·내일 및 테슬라 다음 운송일에서 일치하는 배차를 찾지 못했습니다. · 끝번호 '+vin.slice(-7);retryPanel(n,vin,feedback);return;}
   if(orders.length===1){select(orders[0]);return;}
   status.textContent='일치하는 배차가 여러 건입니다. 운송일과 도착지를 선택하세요.';
   match.innerHTML=orders.map((r,i)=>'<button class="btn" data-order="'+i+'">'+esc(r.day)+(r.round?' · 재출고 -'+esc(r.round):'')+' · '+esc(r.origin||'미입력')+' → '+esc(r.destination||'미입력')+'</button>').join('');
  }catch(e){if(current(n)){status.textContent=e.message||'조회에 실패했습니다. 다시 시도하세요.';if(e.message?.includes('최근 구글시트에서 빠진 배차'))retryPanel(n,vin,feedback);}}
 }
 function draw(){
  const digits=Array.from({length:10},(_,i)=>'<button class="btn" type="button" data-digit="'+i+'" '+(ten==='0'&&i===0?'disabled':'')+'>'+i+'</button>').join('');
  picker.innerHTML='<section class="role-card"><h3>차량 위치</h3><p>번호 구역</p><div class="yard-keys">'+[...'ABCDEF'].map(z=>zoneButton(z,zone)).join('')+'</div><p>W 구역 · 누르면 ‘앞’으로 '+(inspection.active()?'입력':'저장')+'</p><div class="yard-keys">'+[...'ABCDEFG'].map(z=>zoneButton('W'+z,zone)).join('')+'</div>'+
   (zone?'<h3>'+zone+(ten===''?' · 번호 첫째 자리':('-'+ten+'□ · 둘째 자리'))+'</h3><p>'+(ten===''?'01~99 중 첫째 자리를 누르세요.':inspection.active()?'둘째 자리 선택 후 검수 저장을 누르세요.':'둘째 자리를 누르면 위치가 저장됩니다.')+'</p><div class="yard-keys">'+digits+'</div>':'')+'</section>';
 }
 async function save(position){
  if(inspection.fill(position))return;
  if(saving||!order)return;saving=true;
  const n=seq;host.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);status.textContent=position+' 저장 중…';
  try{
   const res=await request({p_vin:vin,p_day:order.day,p_order:order.id,p_revision:order.revision,p_position:position,...(qrRead&&/^(LRW|7SA|5YJ|XP7|7G2)/.test(vin)?{p_qr:true}:{})});
   if(!current(n))return;
   if(res?.position!==position)throw Error('저장 결과를 확인할 수 없습니다.');
   reset('배차판에 '+position+' 저장 완료 · 다음 차량의 QR을 촬영하세요.');q('form').reset();
  }catch(e){if(current(n))reset((e.message||'저장 결과 확인 필요')+' 차대번호를 다시 확인하세요.');}
  finally{saving=false;host.querySelectorAll('.ti button,.ti input,.ti select').forEach(el=>el.disabled=false);camera.disabled=false;q('[data-album]').disabled=false;q('[data-photo]').disabled=false;q('form input').disabled=false;q('form button').disabled=false;}
 }
 const scanner=()=>import('../../../driver-app/port-work.js?v=20261208-yard-scan-r2');
 camera.onclick=async()=>{
  if(saving||!inspection.allowReset())return;
  const n=reset('카메라를 여는 중…');
  let stream,timer,stopped=false;
  const observer=new MutationObserver(()=>{if(!video.isConnected)stop();});
  function stop(){
   if(stopped)return;stopped=true;clearTimeout(timer);observer.disconnect();
   window.removeEventListener('pagehide',stop);document.removeEventListener('visibilitychange',background);
   stream?.getTracks().forEach(track=>track.stop());video.srcObject=null;
   live.hidden=true;camera.hidden=false;closeCamera=()=>{};
  }
  function cancel(){stop();if(current(n))status.textContent='다시 촬영하거나 사진을 선택하세요.';}
  function background(){if(document.hidden)cancel();}
  closeCamera=stop;live.hidden=false;camera.hidden=true;q('[data-stop]').onclick=cancel;
  observer.observe(document.body,{childList:true,subtree:true});
  window.addEventListener('pagehide',stop);document.addEventListener('visibilitychange',background);
  try{
   if(!navigator.mediaDevices?.getUserMedia)throw Error('unavailable');
   stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}});
   if(stopped||!current(n)){stream.getTracks().forEach(track=>track.stop());return;}
   video.srcObject=stream;await video.play();
   const {scanYardFrame}=await scanner();
   if(stopped||!current(n))return;
   status.textContent='네모 안에 차량 한 대의 QR을 맞추세요. 인식되면 차량을 확인합니다.';
   async function frame(){
    if(stopped||!current(n))return;
    try{
     const vins=await scanYardFrame(video,canvas,undefined,true);if(stopped||!current(n))return;
     if(vins.length===1){stop();await lookup(vins[0],n,'',true);return;}
     if(vins.length>1)status.textContent='여러 차량이 보입니다. 한 대의 QR만 맞추세요.';
     timer=setTimeout(frame,350);
    }catch{if(!stopped&&current(n)){stop();status.textContent='카메라 영상을 읽지 못했습니다. 사진에서 QR 읽기를 이용하세요.';}}
   }
   await frame();
  }catch(e){
   if(stopped||!current(n))return;stop();
   status.textContent=e.name==='NotAllowedError'?'카메라 권한을 허용하거나 사진에서 QR 읽기를 선택하세요.':'카메라를 열 수 없습니다. 사진에서 QR 읽기를 선택하세요.';
  }
 };
 q('[data-album]').onclick=()=>{if(!saving&&inspection.allowReset()){reset('사진을 선택하세요.');q('[data-photo]').click();}};
 q('[data-photo]').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file||saving)return;
  const n=reset('QR 판독 중…');q('form').reset();
  try{
   const {scanPortPhoto}=await scanner();
   const vins=await scanPortPhoto(file,undefined,true);if(!current(n))return;
   if(vins.length!==1){status.textContent=vins.length?'차량 QR이 여러 개입니다. 한 대만 촬영하세요.':'사진에서 차대번호를 읽지 못했습니다. QR을 가까이 촬영하거나 17자리를 입력하세요.';return;}
   await lookup(vins[0],n,'',true);
  }catch(e){if(current(n))status.textContent=e.message||'사진을 읽을 수 없습니다.';}
 };
 q('form input').oninput=()=>{if(!inspection.active())reset('');};
 q('form').onsubmit=e=>{e.preventDefault();if(!saving&&inspection.allowReset())lookup(q('form input').value,reset(''));};
 match.onclick=e=>{const b=e.target.closest('[data-order]');if(b&&!saving)select(orders[Number(b.dataset.order)]);};
 picker.onclick=e=>{
  const b=e.target.closest('button');if(!b||saving||(!order&&!inspection.active()))return;
  if(b.dataset.zone?.startsWith('W')){save(b.dataset.zone+' 앞');return;}
  if(b.dataset.zone){zone=b.dataset.zone;ten='';draw();return;}
  if(b.dataset.digit!==undefined){if(ten===''){ten=b.dataset.digit;draw();}else save(zone+'-'+ten+b.dataset.digit);}
 };
}
