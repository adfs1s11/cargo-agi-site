import {retryDashboardRead} from '../../core/workspace-read-recovery.js';
import {showDayWork,mayReadDayWork} from '../day-work.js';
import {loadDispatchReview,pendingReview,reviewNotice} from '../../core/dispatch-review.js';
import {brandTable} from '../dashboard-performance.js';
import {trendChart} from '../dispatch-desk.js';
import {dashboardChangeLinks} from '../dispatch-change-view.js';
import {workspaceAction,workspaceProfile,workspaceSession} from '../../core/supabase-session.js';
import {state,setWorkdate} from '../../core/data.js';
import {esc,icon,nf,todayStr} from '../../core/utils.js';
import {pageHead,kpi} from '../components.js';
import {showQueryProgress,createSummaryPreview} from '../../core/query-progress.js';
import {koreaTime,showRevisionTime} from '../../core/workspace-freshness.js';
import {displayedWorkspaceBasis} from '../../core/supabase-cloud.js';

const serverPreview=createSummaryPreview();
export default async function renderServerDashboard(view,staffControls=null){
 const param=new URLSearchParams(location.hash.split('?')[1]).get('date');
 const date=/^20\d\d-\d\d-\d\d$/.test(param||'')&&Number.isFinite(Date.parse(param))&&new Date(param).toISOString().slice(0,10)===param?param:state.workdate||todayStr(),request=Symbol('dashboard');view.dashboardRequest=request;
 view.innerHTML='<div class="dash-ci">'+pageHead('운송 현황','')+
  `<form id="server-dashboard-date" class="card dash-query">
    <label class="dash-query-date">운송일<input class="input" name="date" type="date" value="${esc(date)}" required></label>
    <button class="btn btn-primary" type="submit">조회</button>
    <span class="dash-query-status" role="status" aria-live="polite" aria-atomic="true">${icon('clock')}<span data-query-status>조회 중…</span></span>
  </form>${staffControls?'<nav class="bo-tools card card-pad"><a class="btn" href="#/dashboard?detail=1">상세 대시보드 · 권역 현황</a><a class="btn" href="#/board?date='+esc(date)+'">일자별 배차판</a><button class="btn" id="dashboard-source-refresh">구글시트 배정 갱신</button></nav>':''}<div id="server-dashboard-result" role="status">집계 확인 중…</div>${staffControls?'<details class="card card-pad" id="dashboard-sources"><summary>구글시트 갱신 기록 · 설정</summary></details>':''}</div>`;
 if(mayReadDayWork()){const tasks=document.createElement('section');view.querySelector('.dash-ci').prepend(tasks);showDayWork(tasks,date);}
 view.querySelector('form').onsubmit=e=>{e.preventDefault();const day=e.currentTarget.elements.date.value,next='#/dashboard?date='+encodeURIComponent(day);if(location.hash===next)renderServerDashboard(view,staffControls);else location.hash=next;};
 if(staffControls)void staffControls(date);
 const result=view.querySelector('#server-dashboard-result');
 const queryStatus=view.querySelector('[data-query-status]');
 const nonce=workspaceSession()?.nonce,profile=workspaceProfile();
 const preview=serverPreview({session:nonce,profile,date,basis:displayedWorkspaceBasis()});
 const progress=showQueryProgress(preview.mount(result),date+' 운송 현황 서버 집계 중…');
 try{
  const current=()=>view.dashboardRequest===request&&result.isConnected&&workspaceSession()?.nonce===nonce&&
   ['id','role','accessRevision'].every(k=>workspaceProfile()?.[k]===profile?.[k]);
  const reviewsTask=staffControls?retryDashboardRead(()=>loadDispatchReview(date,date),current).catch(()=>null):Promise.resolve({});
  const d=await retryDashboardRead(()=>workspaceAction('dashboard.summary',{date,...(staffControls?{regions:true,queues:true}:{})}),current);
  if(view.dashboardRequest!==request||!result.isConnected)return;
  if(!current())return;
  if(d.date!==date)throw Error('요청한 날짜와 집계 날짜가 다릅니다.');
  const s=d.summary,basis=displayedWorkspaceBasis();
  preview.remember(d.revision,s);
  const brands=d.brands.map(b=>({name:b.brand,total:b.units,allocated:b.assignedUnits,pending:b.pendingUnits}));
  const queueRows=d.queueRows;
  const split=staffControls&&Array.isArray(queueRows)&&queueRows.reduce((n,r)=>n+Number(r.count),0)===s.pendingUnits;
  result.innerHTML=`

   <div class="dash-numbers">${[
    ['유효 운송',s.units,'대','all'],['배정 완료',s.assignedUnits,'대','assigned'],['배정 미확정',s.pendingUnits,'대','pending'],['확인 필요',s.heldRecords,'행','review'],['중복',s.duplicateRecords,'행','inactive'],['운송 제외',s.excludedRecords,'행','inactive']
   ].map(([label,value,unit,status])=>kpi({label,tone:'dispatch-'+status,value:nf(value),unit})).join('')}</div>
   ${staffControls?`<nav class="bo-tools card card-pad"><a class="btn" href="#/board?date=${date}&assign=unassigned">기사 섭외 필요 목록</a><a class="btn btn-primary" href="#/board?date=${date}&assign=followup">별도 확인 목록</a><span data-review-note role="status">${split?"배정 미확정 사유 조회 중…":"배정 미확정 사유는 목록에서 확인하세요."}</span></nav>`:''}
   ${staffControls&&Array.isArray(d.regions)?`<section class="card card-pad"><h3>권역별 운송</h3><div class="scroll-x"><table class="dash-table"><thead><tr><th>도착 권역</th><th>유효 운송</th><th>배정 완료</th><th>배정 미확정</th></tr></thead><tbody>${d.regions.map(r=>'<tr><td>'+esc(r.region)+'</td>'+[r.units,r.assigned,r.pending].map(n=>'<td class="num">'+nf(n)+'</td>').join('')+'</tr>').join('')}</tbody></table></div></section>`:''}
   <div class="dash-reports">${brandTable(brands,date)}</div>
   <section class="desk-panel"><h3>최근 14일 배차 추이</h3>${trendChart(d.trend,date)}</section>
   ${d.changes?`<section class="card layout-padding-16px-3b0d88"><b>날짜 변경 · 수정 · 취소</b>${dashboardChangeLinks(date,d.changes,{links:!['executive','finance'].includes(workspaceProfile()?.role)})}<b>배정 미확정 변경 이력</b>${dashboardChangeLinks(date,d.changes,{pending:true,links:!['executive','finance'].includes(workspaceProfile()?.role)})}</section>`:''}
   <details><summary>조회 기준</summary><p class="muted">${esc(d.date)} · 서버 ${nf(d.revision)}차 기준 · 실제 운송과 중복·확인 필요 내역을 구분합니다.</p></details>`;
  if(split)void reviewsTask.then(reviews=>{
    if(!current())return;
    const note=result.querySelector('[data-review-note]');
    if(!reviews){note.textContent='사유 조회 지연 · 배정 미확정 합계만 표시합니다.';return;}
    const followup=queueRows.filter(r=>pendingReview(r,reviews)).reduce((n,r)=>n+Number(r.count),0);
    const total=result.querySelector('.dash-numbers').children[2];
    total.outerHTML=[['기사 섭외 필요',s.pendingUnits-followup,'pending'],['별도 확인',followup,'review']].map(([label,value,status])=>kpi({label,tone:'dispatch-'+status,value:nf(value),unit:'대'})).join('');
    note.textContent=reviewNotice(reviews);
  });
  const completedAt=new Date().toISOString();
  queryStatus.innerHTML='<span>운송 현황 조회 완료</span> <time datetime="'+completedAt+'">'+esc(koreaTime(completedAt))+'</time> <small>한국시간</small>';
  if(basis && basis.revision===d.revision){const time=document.createElement('p');result.querySelector('details').append(time);showRevisionTime(time,basis);}
 }catch(e){
  if(view.dashboardRequest!==request||!result.isConnected)return;
  queryStatus.textContent='조회 실패';
  preview.clear();
  const timedOut=e.name==='AbortError'||/timeout|시간.*초과/i.test(e.message||'');
  result.innerHTML=`<section class="card layout-padding-20px-dcb416" role="alert"><h3>대시보드 집계를 불러오지 못했습니다</h3><p>${timedOut?'서버 집계 응답이 지연되고 있습니다. 잠시 후 다시 조회해 주세요.':esc(e.message||'서버 조회에 실패했습니다.')}</p><p class="muted">조회일 ${esc(date)} · 조회 실패는 배차가 0건이라는 뜻이 아닙니다.</p><button class="btn btn-primary" id="server-dashboard-retry">다시 조회</button>${['admin','dispatch','settlement'].includes(workspaceProfile()?.role)?` <a class="btn" href="#/board?date=${esc(date)}">같은 날짜 배차판 확인</a>`:''}</section>`;
  result.querySelector('#server-dashboard-retry').onclick=()=>renderServerDashboard(view,staffControls);
 }finally{progress.stop();}
}
