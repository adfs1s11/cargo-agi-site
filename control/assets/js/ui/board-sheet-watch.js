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
export function setupSheetWatch(host,{tomorrow,admin,inRange,onComplete,selected=tomorrow}){
 host.innerHTML='<details class="board-sheet-check"><summary></summary><div class="card-pad"><div data-last></div><div data-summary></div><div data-actions></div></div></details>';
 const notice=document.createElement('details'),headline=document.createElement('summary'),body=document.createElement('div');
 notice.className='insight warn';notice.hidden=true;headline.className='text-amber';
 headline.setAttribute('aria-live','polite');notice.append(headline,body);host.append(notice);
 let noticeKey='';
 function showScheduleNotes(days){
   const notes=[];
   for(const day of days||[]){
     if(day.status!=='verified')continue;
     const groups=new Map();
     for(const issue of day.issues||[]){
       const reason=String(issue.reason||'');
       const category=issue.reviewKind==='routeChanged'||/차대번호·원본 중복·운송 구간 확인|보호|별도 확인|식별 불가|최종 시트|운송 대수 변경/.test(reason)?'차량·구간 확인':issue.reviewKind==='jejuVoyage'?'제주 항해 일정':issue.reviewKind==='departureDiff'?'출발일 확인':/취소/.test(reason)?'취소':/일자 변경|도착일과 탭|일정 확인|운송일 형식|도착일자 형식/.test(reason)?'일정 확인':'';
       if(!category)continue;
       if(!groups.has(category))groups.set(category,new Map());
       const byReason=groups.get(category);
       if(!byReason.has(reason))byReason.set(reason,[]);
       byReason.get(reason).push(issue.row);
     }
     if(groups.size)notes.push({day:day.day,groups:[...groups].map(([name,list])=>[name,[...list]])});
   }
   const key=JSON.stringify(notes);
   if(noticeKey===key)return;
   noticeKey=key;notice.hidden=!notes.length;body.replaceChildren();
   if(!notes.length)return;
   const labels=[];
   for(const {day,groups} of notes){
     const counts=[];
     for(const [name,list] of groups){
       counts.push(name+' '+list.reduce((n,[,rows])=>n+rows.length,0)+'건');
       for(const [reason,rows] of list){
         const p=document.createElement('p');
         p.textContent=day.slice(5).replace('-','/')+' · '+reason+' · 원본 '+rows.join(', ')+'행';body.append(p);
       }
     }
     labels.push(day.slice(5).replace('-','/')+' '+counts.join(' · '));
   }
   headline.textContent='⚠ 배차 특이사항  '+labels.join('  /  ')+'  ·  원본 행 확인';
   const hint=document.createElement('p');
   hint.textContent='운송일은 도착일 탭 기준입니다. 출발일 차이만 있는 건은 해당 탭으로 대조합니다. 취소·일정 변경은 원본 행과 현재 배차를 확인하세요. 테슬라의 동일 운송에 명확한 기사 배정이 있으면 31일 이내 예정분도 대조합니다. 반영 내역은 시트 변경 이력에서, 보호·중복 건은 원본과 대조해 확인하세요.';
   body.prepend(hint);
 }
 const el=s=>host.querySelector(s),main=el('summary'),last=el('[data-last]'),report=el('[data-summary]');
 main.textContent='선택일 구글시트 · 대조 기록 확인 중…';
 if(admin)mountSheetRefresh(el('[data-actions]'),onComplete);
 let prior='';
 return (status,failed)=>{
   if(!host.isConnected)return;
   const d=status?.days?.find(d=>d.day===selected);
   const prefix=(selected===tomorrow?'내일 ':'조회 종료일 ')+selected.slice(5).replace('-','/')+' · 구글시트 ';
   if(failed){main.textContent=prefix+'상태 조회 지연 · 기존 결과 유지';return;}
   if(!status)return;
   showScheduleNotes(status.days);
   if(!d){main.textContent=prefix+(status.enabled?'대조 기록 없음':'자동 갱신 중지');return;}
   const ok=d.status==='verified';
   const time=d.verified_at|| (ok?d.finished:null);
   const info=sheetBreakdown(d);
   const extra=[...info.counts.values()].reduce((a,b)=>a+b,0)-info.waiting.size-(d.issues||[]).filter(i=>i.reviewKind==='departureDiff'||i.reviewKind==='jejuVoyage').length;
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
     const a=document.createElement('a');a.className='btn btn-sm';a.href='#/board?view=manage&date='+selected+'&assign=sourceMissing';
     a.textContent='선택일 원본에서 빠진 배차만 보기';report.append(a);
   }
   for(const [label,count] of info.counts){
     const numbers=(d.issues||[]).filter(i=>String(i.reason||'').startsWith(label)&&(!i.orderId||i.reviewKind==='assignmentMarker')&&Number.isInteger(i.row)).map(i=>i.row);
     line(label+' · '+count+'건'+(numbers.length?' (원본 '+numbers.join(', ')+'행)':''));
   }
   if(!inRange)line('위 내역은 조회 종료일 기준입니다.');
 };
}
