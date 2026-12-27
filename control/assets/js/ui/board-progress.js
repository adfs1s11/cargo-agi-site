import {esc,nf} from '../core/utils.js';
import {carrierAssigned} from '../core/dispatch-metrics.js';
import {tracksYard} from './board-yard.js';
import {workspaceRpc} from '../core/supabase-session.js';

const labels={waitingDriver:'실기사 대기',noLink:'앱 연결 확인',noReceipt:'수신 기록 없음',received:'앱 수신',noCheck:'VIN 미확인',checked:'VIN 확인',noLocation:'위치 미등록'};
export const progressKeys=Object.keys(labels);
export const progressOptions=progressKeys.map(k=>'<option value="'+k+'">'+labels[k]+'</option>').join('');
const stamp=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

// Never infer receipt from driver assignment or infer a missing location on read failure.
export function boardProgress(host,yard,refresh,reason){
 let generation=0,live=null,app=null,positions=null,at='',loading=false,canRead=false;
 const waiting=r=>carrierAssigned(r)||reason(r)==='waiting';
 function match(k,r,item){
   if(!item||item.duplicate||!['assigned','pending'].includes(item.kind))return false;
   if(k==='waitingDriver')return waiting(r);
   if(k==='noLocation')return !!positions&&tracksYard(r)&&!positions.get(r.id);
   if(item.kind!=='assigned'||carrierAssigned(r))return false;
   const a=app?.[r.id];
   if(!a)return false;
   switch(k){
    case 'noLink':return !a.linked;
    case 'received':return !!a.received;
    case 'noReceipt':return a.linked&&!a.received;
    case 'checked':return !!a.checked;
    case 'noCheck':return !a.checked;
    default:return false;
   }
 }
 const missing=k=>k==='noLocation'?!positions:k!=='waitingDriver'&&!app;
 function paint(rows,ledger,ui){
   live={rows,ledger,ui};
   const single=ui.from===ui.to;
   canRead=single;
   host.innerHTML=progressKeys.map(k=>{
     const n=missing(k)?'—':nf(rows.reduce((n,r)=>n+Number(match(k,ledger.byId.get(r.id)?.row||r,ledger.byId.get(r.id))),0));
     return '<button type="button" data-progress="'+k+'" aria-pressed="'+(k===ui.assign)+'" '+(missing(k)?'disabled':'')+'>'+labels[k]+' <b>'+n+'</b></button>';
   }).join('')+'<button type="button" data-update '+(!single||loading?'disabled':'')+'>다시 확인</button><small role="status">'+
    (!single?'하루를 선택하면 앱·위치 상태를 확인할 수 있습니다.':loading?'수신·확인·위치 조회 중':at)+'</small>';
 }
 async function update(){
   if(!canRead||!live||!host.isConnected)return;
   const token=++generation,{ui,ledger,rows}=live;
   loading=true;paint(rows,ledger,ui);
   const [status,places]=await Promise.allSettled([
     workspaceRpc('mm_dispatch_followup',{p_day:ui.to},{timeoutMs:15000}),
     yard.exportPositions(ledger.summary.counted)
   ]);
   if(token!==generation||!host.isConnected)return;
   loading=false;
   app=status.value&&typeof status.value==='object'&&!Array.isArray(status.value)?status.value:null;
   positions=places.value||null;
   at=(app?'':'앱 조회 실패 · ')+(positions?'':'위치 조회 실패 · ')+stamp(Date.now())+' 기준';
   refresh();
 }
 function badge(r){
   if(!app||carrierAssigned(r))return '';
   const a=app[r.id];if(!a)return '<small class="board-proof">연결 재확인</small>';
   return '<small class="board-proof" title="'+esc(a.received?'배차 목록 표시 '+stamp(a.received):'앱 표시 기록이 없습니다. 미열람을 뜻하지 않습니다.')+'">'+(!a.linked?'연결 확인 · ':'')+(a.received?'앱 수신':'수신 기록 없음')+' · '+(a.checked?'VIN 확인':'VIN 미확인')+'</small>';
 }
 function reset(){++generation;live=app=positions=null;at='';loading=canRead=false;}
 return {match,paint,update,badge,reset,missing};
}
