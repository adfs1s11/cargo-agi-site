import {sheetRunLabel,koreaTime} from '../core/workspace-freshness.js';
import {mountSheetRefresh} from './sheet-refresh-day.js';

export function sheetBreakdown(day){
 const counts=new Map(),missing=new Set(),waiting=new Set();
 for(const issue of day?.issues||[]){
   if(issue.reviewKind==='sourceMissing'&&issue.orderId){missing.add(issue.orderId);continue;}
   if(issue.reviewKind==='assignmentMarker'&&issue.orderId)waiting.add(issue.orderId);
   const label=String(issue.reason||'기타 확인').replace(/\s*\(\d{4}-\d\d-\d\d\)$/,'');
   counts.set(label,(counts.get(label)||0)+1);
 }
 return {counts,missing,waiting};
}

// Compare stable order flags, not job IDs. A successful no-op must not reload the board.
export function reviewVersion(days,from,to){
 const flags=[];
 for(const d of days)if(d.day>=from&&d.day<=to){
   if(d.status!=='verified')return null;
   for(const i of d.issues||[])if(i.orderId&&i.reviewKind)flags.push([d.day,i.orderId,i.reviewKind,i.marker||''].join('/'));
 }
 return flags.sort().join('|');
}
export function setupSheetWatch(host,{tomorrow,admin,inRange,onComplete}){
 host.innerHTML='<details class="board-sheet-check"><summary></summary><div class="card-pad"><div data-last></div><div data-summary></div><div data-actions></div></div></details>';
 const el=s=>host.querySelector(s),main=el('summary'),last=el('[data-last]'),report=el('[data-summary]');
 main.textContent='내일 구글시트 · 대조 기록 확인 중…';
 if(admin)mountSheetRefresh(el('[data-actions]'),onComplete);
 let prior='';
 return (status,failed)=>{
   if(!host.isConnected)return;
   const d=status?.days?.find(d=>d.day===tomorrow);
   const prefix='내일 '+tomorrow.slice(5).replace('-','/')+' · 구글시트 ';
   if(failed){main.textContent=prefix+'상태 조회 지연 · 기존 결과 유지';return;}
   if(!status)return;
   if(!d){main.textContent=prefix+(status.enabled?'대조 기록 없음':'자동 갱신 중지');return;}
   const ok=d.status==='verified';
   const time=d.verified_at|| (ok?d.finished:null);
   const info=sheetBreakdown(d);
   const extra=[...info.counts.values()].reduce((a,b)=>a+b,0)-info.waiting.size;
   const summary=ok?'대조 '+d.reviewed+'행 · 신규 '+d.inserted+'건 · 변경 '+d.updated+'건'+
     (info.missing.size?' · 원본에서 빠짐 '+info.missing.size+'건':'')+
     (info.waiting.size?' · 실기사 대기 '+info.waiting.size+'건':'')+(extra?' · 추가 확인 '+extra+'건':''):sheetRunLabel(d);
   main.textContent=prefix+(!status.enabled?'자동 갱신 중지 · ':'')+summary+(time?' · 최근 성공 '+koreaTime(time).split(' ').slice(-1)[0]:'');
   last.textContent='최근 시도 '+koreaTime(d.started)+' · 마지막 대조 성공 '+koreaTime(time)+' · 마지막 원장 변경 '+koreaTime(d.applied_at);
   if(!ok){prior='';report.textContent='최근 대조 결과는 확인을 마친 뒤 표시합니다.';return;}
   if(prior&&prior===d.run_id)return;
   prior=d.run_id;
   report.replaceChildren();
   const line=s=>{const p=document.createElement('p');p.textContent=s;report.append(p);};
   line('신규·변경은 마지막 대조 한 번의 결과입니다. 현재 배차판 조회와 원본 시트 대조는 별도로 실행됩니다.');
   if(info.missing.size){
     line('이전에 등록된 '+info.missing.size+'건이 현재 원본에 없습니다. 운송 여부 확인을 위해 기존 기록은 유지합니다.');
     const a=document.createElement('a');a.className='btn btn-sm';a.href='#/board?view=manage&follow=tomorrow&assign=sourceMissing';
     a.textContent='내일 원본에서 빠진 배차만 보기';report.append(a);
   }
   for(const [label,count] of info.counts){
     const numbers=(d.issues||[]).filter(i=>String(i.reason||'').startsWith(label)&&(!i.orderId||i.reviewKind==='assignmentMarker')&&Number.isInteger(i.row)).map(i=>i.row);
     line(label+' · '+count+'건'+(numbers.length?' (원본 '+numbers.join(', ')+'행)':''));
   }
   if(!inRange)line('위 내역은 내일 운송분입니다. 내일 배차를 보려면 조회 기간에서 내일을 선택하세요.');
 };
}
