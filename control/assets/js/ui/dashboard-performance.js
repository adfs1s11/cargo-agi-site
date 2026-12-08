import {esc,nf} from '../core/utils.js';
import {workspaceRpc,workspaceProfile,workspaceSession} from '../core/supabase-session.js';

const financeRoles = new Set(['admin','settlement','finance']);
export function brandTable(brands,date){
  const rows = [...brands].sort((a,b)=>b.total-a.total || a.name.localeCompare(b.name,'ko'));
  const sum = rows.reduce((t,r)=>({total:t.total+r.total,allocated:t.allocated+r.allocated,pending:t.pending+r.pending}),{total:0,allocated:0,pending:0});
  const cells = r => `<td>${nf(r.total)}</td><td>${nf(r.allocated)}</td><td class="${r.pending?'needs-assignment':''}">${nf(r.pending)}</td><td>${r.total?nf(Math.round(1000*r.allocated/r.total)/10)+'%':'—'}</td>`;
  return `<section class="card dash-report" id="dashboard-brands"><header><h3>브랜드별 운송 현황</h3><span>${esc(date)} · 대</span></header>
    <div class="scroll-x"><table class="dash-table" aria-label="브랜드별 운송 현황"><thead><tr><th>브랜드</th><th>운송</th><th>배정</th><th>배정 미확정</th><th>배정률</th></tr></thead>
    <tbody>${rows.map(r=>`<tr><th scope="row">${esc(r.name)}</th>${cells(r)}</tr>`).join('')}</tbody><tfoot><tr><th scope="row">합계</th>${cells(sum)}</tr></tfoot></table></div></section>`;
}

export function financePanel(role){
  if(!financeRoles.has(role))return '';
  return '<section class="card dash-report" data-finance-trend><header><h3>월별 매출·매입 추세</h3><span>최근 3개월 · 원</span></header><div data-finance-body aria-live="polite"></div></section>';
}

export function financeTable(rows,date){
  const peak=Math.max(1,...rows.flatMap(r=>[r.sale,r.purchase]));
  function value(amount,count,side){
    if(!count)return '<td><span class="dash-empty">마감 없음</span></td>';
    return `<td><b>${nf(amount)}</b><div class="dash-track" aria-hidden="true"><i class="${side}" data-meter="${Math.max(0,Math.min(100,Math.round(amount/peak*100))) || 0}"></i></div><small>${nf(count)}건</small></td>`;
  }
  return `<div class="scroll-x"><table class="dash-table" aria-label="월별 확정 매출과 매입"><thead><tr><th>운송월</th><th>매출</th><th>매입</th></tr></thead><tbody>${[...rows].reverse().map(r=>`<tr><th scope="row">${esc(r.month)}${r.month===date.slice(0,7)?`<small> · ${Number(date.slice(-2))}일까지</small>`:''}</th>${value(r.sale,r.saleCount,'sale')}${value(r.purchase,r.purchaseCount,'purchase')}</tr>`).join('')}</tbody></table></div><p>운송일 기준으로 매출·매입 각각 마감이 확정된 공급가액을 합산합니다. 부가세는 제외합니다.</p>`;
}

export function loadFinanceTrend(view,date){
  const body=view.querySelector('[data-finance-body]');
  if(!body||!financeRoles.has(workspaceProfile()?.role))return;
  const identity=workspaceSession()?.nonce;
  const current=()=>body.isConnected && identity===workspaceSession()?.nonce && financeRoles.has(workspaceProfile()?.role);
  async function refresh(){
    if(!current())return;
    body.innerHTML='<p role="status">월별 마감 금액 조회 중…</p>';
    try{
      const rows=await workspaceRpc('mm_dashboard_finance_trend',{p_through:date});
      if(!current())return;
      if(!Array.isArray(rows)||rows.length!==3)throw Error();
      body.innerHTML=financeTable(rows,date);
    }catch{
      if(!current())return;
      body.innerHTML='<p>마감 금액을 불러오지 못했습니다. <button type="button" class="btn btn-sm btn-ghost">금액 다시 조회</button></p>';
      body.querySelector('button').onclick=refresh;
    }
  }
  void refresh();
}
