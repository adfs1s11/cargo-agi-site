import {esc} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';

const vinPattern=/^[A-HJ-NPR-Z0-9]{17}$/;
const cameraIcon='<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/></svg>';
const zoneButton=(zone,selected)=>'<button type="button" class="btn" data-zone="'+zone+'" aria-pressed="'+(selected===zone)+'">'+zone+'</button>';

export function mountAgentYard(host,request=args=>workspaceRpc('mm_agent_yard',args)){
 host.innerHTML='<div class="role-card"><button class="btn btn-primary yard-camera" type="button" data-camera>'+cameraIcon+' QR 촬영</button><input data-photo type="file" accept="image/*" capture="environment" hidden><details><summary>차대번호 직접 입력</summary><form><label>차대번호 17자리<input autocomplete="off" autocapitalize="characters" maxlength="17" required></label><button class="btn" type="submit">배차 확인</button></form></details></div><p role="status" aria-live="polite"></p><div data-match></div><div data-picker></div>';
 const q=s=>host.querySelector(s),status=q('[role=status]'),match=q('[data-match]'),picker=q('[data-picker]');
 let seq=0,vin='',orders=[],order=null,zone='',ten='',saving=false;
 const current=n=>seq===n&&host.isConnected;
 function reset(message){
  seq++;vin='';orders=[];order=null;zone='';ten='';match.replaceChildren();picker.replaceChildren();status.textContent=message;
  return seq;
 }
 function select(row){
  order=row;zone='';ten='';
  match.innerHTML='<div class="role-card"><b>'+esc(row.model||'상품차량')+' · '+esc(vin)+'</b><p>'+esc(row.origin||'출발지 미입력')+' → '+esc(row.destination||'도착지 미입력')+'</p><p>배차 '+esc(row.day)+(row.arrival?' · 도착 '+esc(row.arrival):'')+'</p><strong>현재 위치 '+esc(row.position||'미등록')+'</strong></div>';
  status.textContent='배차 확인 완료 · 차량 위치를 선택하세요.';draw();
 }
 async function lookup(raw,n){
  if(!current(n))return;
  vin=raw.trim().toUpperCase();
  if(!vinPattern.test(vin)){status.textContent='차대번호 17자리를 확인하세요.';return;}
  status.textContent='배차판에서 차량 확인 중…';
  try{
   const rows=await request({p_vin:vin});if(!current(n))return;
   orders=rows;
   if(!orders.length){status.textContent='오늘 배차 또는 내일 도착 예정에서 일치하는 차량이 없습니다.';return;}
   if(orders.length===1){select(orders[0]);return;}
   status.textContent='일치하는 배차가 여러 건입니다. 운송일과 도착지를 선택하세요.';
   match.innerHTML=orders.map((r,i)=>'<button class="btn" data-order="'+i+'">'+esc(r.day)+' · '+esc(r.origin||'미입력')+' → '+esc(r.destination||'미입력')+'</button>').join('');
  }catch(e){if(current(n))status.textContent=e.message||'조회에 실패했습니다. 다시 시도하세요.';}
 }
 function draw(){
  const digits=Array.from({length:10},(_,i)=>'<button class="btn" type="button" data-digit="'+i+'" '+(ten==='0'&&i===0?'disabled':'')+'>'+i+'</button>').join('');
  picker.innerHTML='<section class="role-card"><h3>차량 위치</h3><p>번호 구역</p><div class="yard-keys">'+[...'ABCDEF'].map(z=>zoneButton(z,zone)).join('')+'</div><p>앞·뒤 구역</p><div class="yard-keys">'+[...'ABCDEFG'].map(z=>zoneButton('W'+z,zone)).join('')+'</div>'+
   (zone?'<h3>'+zone+(zone.startsWith('W')?' · 방향 선택':ten===''?' · 번호 첫째 자리':('-'+ten+'□ · 둘째 자리'))+'</h3><p>'+(zone.startsWith('W')?'방향을 누르면 위치가 저장됩니다.':ten===''?'01~99 중 첫째 자리를 누르세요.':'둘째 자리를 누르면 위치가 저장됩니다.')+'</p><div class="yard-keys">'+(zone.startsWith('W')?'<button class="btn" data-side="앞">앞</button><button class="btn" data-side="뒤">뒤</button>':digits)+'</div>':'')+'</section>';
 }
 async function save(position){
  if(saving||!order)return;saving=true;
  const n=seq;host.querySelectorAll('button,input').forEach(el=>el.disabled=true);status.textContent=position+' 저장 중…';
  try{
   const res=await request({p_vin:vin,p_day:order.day,p_order:order.id,p_revision:order.revision,p_position:position});
   if(!current(n))return;
   if(res?.position!==position)throw Error('저장 결과를 확인할 수 없습니다.');
   reset('배차판에 '+position+' 저장 완료 · 다음 차량의 QR을 촬영하세요.');q('form').reset();
  }catch(e){if(current(n))reset((e.message||'저장 결과 확인 필요')+' 차대번호를 다시 확인하세요.');}
  finally{saving=false;q('[data-camera]').disabled=false;q('[data-photo]').disabled=false;q('form input').disabled=false;q('form button').disabled=false;}
 }
 q('[data-camera]').onclick=()=>{if(!saving)q('[data-photo]').click();};
 q('[data-photo]').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file||saving)return;
  const n=reset('QR 판독 중…');q('form').reset();
  try{
   const {scanPortPhoto}=await import('../../../driver-app/port-work.js');
   const vins=await scanPortPhoto(file);if(!current(n))return;
   if(vins.length!==1){status.textContent='한 차량의 차대번호 QR을 가까이에서 다시 촬영하세요.';return;}
   await lookup(vins[0],n);
  }catch(e){if(current(n))status.textContent=e.message||'사진을 읽을 수 없습니다.';}
 };
 q('form input').oninput=()=>reset('');
 q('form').onsubmit=e=>{e.preventDefault();if(!saving)lookup(q('form input').value,reset(''));};
 match.onclick=e=>{const b=e.target.closest('[data-order]');if(b&&!saving)select(orders[Number(b.dataset.order)]);};
 picker.onclick=e=>{
  const b=e.target.closest('button');if(!b||saving||!order)return;
  if(b.dataset.zone){zone=b.dataset.zone;ten='';draw();return;}
  if(b.dataset.side){save(zone+' '+b.dataset.side);return;}
  if(b.dataset.digit!==undefined){if(ten===''){ten=b.dataset.digit;draw();}else save(zone+'-'+ten+b.dataset.digit);}
 };
}
