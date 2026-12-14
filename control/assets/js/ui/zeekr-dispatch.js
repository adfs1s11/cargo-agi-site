import {esc} from '../core/utils.js';
import {workspaceRpc,workspaceAction} from '../core/supabase-session.js';

let qrLibrary;
function loadQr(){
 return qrLibrary||=(new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src=new URL('../../../vendor/gate-qr/gate-qr.js',import.meta.url);
  script.onload=resolve;script.onerror=()=>{qrLibrary=null;reject(Error('QR 생성 도구를 불러오지 못했습니다.'));};document.head.append(script);
 }));
}
async function makePlacard(origin){
 await loadQr();
 const token=await workspaceRpc('mm_zeekr_gate_code',{p_origin:origin});
 const link=new URL('../../../driver-app/',import.meta.url);link.hash='zeekr-gate='+token;
 const qr=window.qrcode(0,'M');qr.addData(link.href);qr.make();
 const canvas=document.createElement('canvas');canvas.width=1100;canvas.height=1320;
 const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1100,1320);ctx.textAlign='center';ctx.fillStyle='#143d63';ctx.font='bold 55px sans-serif';
 ctx.fillText('지커 차량 출문',550,105);ctx.font='40px sans-serif';ctx.fillText(origin+' 경비실',550,185,1020);
 const n=qr.getModuleCount(),px=Math.floor(875/(n+8)),left=Math.round((1100-n*px)/2);
 ctx.fillStyle='#081726';
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect(left+x*px,270+y*px,px,px);
 ctx.font='34px sans-serif';ctx.fillText('기사 앱 → 내 배차 → 회전 선택 → 경비실 QR 촬영',550,1160,1020);
 ctx.fillText('출발 기록과 전시장 문자 안내가 함께 처리됩니다.',550,1235,1020);
 return {name:'지커_출문QR_'+origin.replace(/[\\/:*?"<>|]/g,'_')+'.png',url:canvas.toDataURL('image/png')};
}
export function initZeekrWeb(view,{scope,getRows,reload,feedback}){
 const panel=view.querySelector('[data-gate-panel]');let busy=false,seq=0;
 panel.innerHTML='<div class="bo-tools"><button class="btn btn-primary" data-batch>배정 완료 문자 일괄 발송</button><details><summary class="btn">경비실 QR 출력</summary><label>배차 출발지 <select class="select" data-origin></select></label><button class="btn" data-print>게시용 QR 보기</button><div data-placard></div><span role="status" data-gate-status></span></details></div>';
 const batch=panel.querySelector('[data-batch]'),origin=panel.querySelector('[data-origin]'),print=panel.querySelector('[data-print]'),status=panel.querySelector('[data-gate-status]');
 function change(){
  const {brand,day,practice}=scope(),t=++seq;batch.hidden=!practice;panel.hidden=brand!=='ZEEKR';if(panel.hidden)return;
  panel.querySelector('[data-placard]').replaceChildren();origin.replaceChildren();print.disabled=true;status.textContent='';
  workspaceRpc('mm_zeekr_gate_origins',{p_day:day}).then(values=>{
   if(t!==seq)return;for(const value of values)origin.add(new Option(value,value));print.disabled=!values.length;status.textContent=values.length?'':'이 날짜의 지커 출발지가 없습니다.';
  }).catch(e=>{if(t===seq)status.textContent=e.message;});
 }
 origin.onchange=()=>{panel.querySelector('[data-placard]').replaceChildren();status.textContent='';};
 print.onclick=async()=>{if(!origin.value)return;print.disabled=true;try{const target=origin.value,placard=await makePlacard(target);if(!panel.isConnected||origin.value!==target||scope().brand!=='ZEEKR')return;
  const image=document.createElement('img');image.src=placard.url;image.width=250;image.alt=target+' 경비실 출문 QR';
  const download=document.createElement('a');download.className='btn';download.download=placard.name;download.href=placard.url;download.textContent='인쇄용 QR 이미지 저장';
  panel.querySelector('[data-placard]').replaceChildren(image,download);status.textContent='이미지를 저장한 뒤 해당 출발지 경비실에 인쇄해 게시하세요.';}catch(e){status.textContent=e.message;}finally{print.disabled=!origin.value;}};
 batch.onclick=()=>{
  if(busy)return;
  const ctx=scope(),rows=getRows().filter(r=>r.phase==='assigned'&&!r.reason&&r.last4);
  if(!rows.length){feedback.textContent='현재 조회 조건에 발송할 배정 완료 건이 없습니다. 전시장 담당자와 발송 이력을 확인하세요.';return;}
  const dialog=document.createElement('dialog');dialog.className='kgm-dialog sms-compose';dialog.innerHTML='<h3>지커 배정 완료 문자</h3><p>'+esc(ctx.day)+' · 운송 1건당 문자 1건을 보냅니다.</p><label><input type="checkbox" data-all checked> 전체 선택</label><div class="sms-batch-list"></div><p role="status"></p><button class="btn" data-close>닫기</button> <button class="btn btn-primary" data-go></button>';
  const list=dialog.querySelector('.sms-batch-list'),all=dialog.querySelector('[data-all]'),go=dialog.querySelector('[data-go]'),close=dialog.querySelector('[data-close]'),progress=dialog.querySelector('[role=status]');
  list.innerHTML=rows.map((r,i)=>'<label><input type="checkbox" checked value="'+i+'"> '+esc(r.destination)+' · '+esc(r.model)+' '+esc(r.vinEnd)+' → '+esc(r.manager)+' (끝 '+esc(r.last4)+')</label>').join('');
  const checks=[...list.querySelectorAll('input')],selected=()=>checks.filter(c=>c.checked),update=()=>{const n=selected().length;go.textContent=n+'건 발송';go.disabled=!n;all.checked=n===checks.length;all.indeterminate=n>0&&n<checks.length;};
  all.onchange=()=>{checks.forEach(c=>c.checked=all.checked);update();};list.onchange=update;update();
  close.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.oncancel=e=>{if(busy)e.preventDefault();};
  go.onclick=async()=>{
   if(busy)return;busy=true;const chosen=selected().map(c=>rows[Number(c.value)]);[all,...checks,go,close].forEach(b=>b.disabled=true);
   let ok=0,other=0;const issues=[];
   try{for(const [i,r] of chosen.entries()){
    progress.textContent=(i+1)+' / '+chosen.length+'건 처리 중';
    try{const res=await workspaceAction('showroom.notice',{...ctx,stage:'assigned',mode:'send',id:r.id,draft:r.draft,orderRevision:r.orderRevision,contactRevision:r.contactRevision,request:crypto.randomUUID()});if(res.state==='accepted')ok++;else{other++;issues.push(r.destination+' '+r.vinEnd+' · '+(res.state==='failed'?'발송 거절':'접수 확인 필요'));}}
    catch(e){other++;issues.push(r.destination+' '+r.vinEnd+' · '+e.message);}
   }}finally{busy=false;await reload();go.hidden=true;close.disabled=false;progress.textContent='발송사 접수 '+ok+'건 · 확인 필요 '+other+'건';list.textContent=issues.join(' / ');feedback.textContent=progress.textContent;}
  };
  view.append(dialog);dialog.showModal();
 };
 return change;
}

