import {directoryDrivers} from '../../core/driver-directory.js';
import {loadDispatchReview,needsReviewBeforeAssignment} from '../../core/dispatch-review.js';
import {ensureReferenceHistory,referenceHistoryReady} from '../../core/supabase-cloud.js';
import {supabaseMode} from '../../core/supabase-session.js';
import {formationInput,saveFormations} from '../../core/formation.js';
import {
  $, $$, esc, icon, nf, num, dateLabel, shortDate, todayStr, round, exportXlsx, openModal, openDrawer,
  toast, regionOf, statusMeta, normalizePlate, confirmBox, copyText,
} from '../../core/utils.js';
import { state, rowsOn, hasDriver, isCounted, saveAssignmentPlan, assignmentsOn, saveSettings, setWorkdate, plannedOverlay } from '../../core/data.js';
import { autoAssign, reassignOrder, bestForOrder, planExportRows } from '../../core/assign.js';
import { pageHead, banner, sectionHead, kpi, statTile } from '../components.js';
import { EXPORT_HEADERS, toExportRow } from '../../core/importer.js';

let cached = null;

export default function renderAssign(view,{date=state.workdate || todayStr()}={}) {
  if (cached && cached.date !== date) cached = null;
  const rows = rowsOn(date);
  const counted = rows.filter(isCounted);
  const overlay = plannedOverlay(date);
  const reserved = new Set(assignmentsOn(date).filter(p=>p.status==='draft').flatMap(p=>p.orderIds||[]));
  const unassigned = counted.filter((r) => !hasDriver(r) && !overlay.has(r.id) && !reserved.has(r.id));
  const total = counted.reduce((s, r) => s + (num(r.count) || 1), 0);
  const assigned = counted.filter(hasDriver).reduce((s, r) => s + (num(r.count) || 1), 0);


  view.innerHTML = `
    <div class="print-only layout-margin-bottom-14px-42a6ce">
      <div data-ui-layout="layout-display-flex-0847c5">
        <div data-ui-layout="layout-display-flex-b4e7d3"><img src="${state.settings.logo || 'assets/logo.png'}" data-ui-layout="layout-height-30px-c727d9"><strong data-ui-layout="layout-font-size-15px-a3970b">M&M통운 가배차표</strong></div>
        <div data-ui-layout="layout-font-size-11px-d6845f">${dateLabel(date, true)} · ${state.settings.company}</div>
      </div>
    </div>
    ${pageHead('기사 추천', '기존 배차 이력·평가등급·선호 권역·일일 부하를 함께 계산해 추천 배차안을 만듭니다.', `
      <button class="btn btn-ghost" id="btn-print">${icon('print')} 출력</button>
      <button class="btn btn-ghost" id="btn-export-board">${icon('download')} 배차판 형식</button>
      <button class="btn btn-primary" id="btn-run">${icon('spark')} 추천 배차 실행</button>`)}

    <div class="card card-pad no-print layout-margin-bottom-16px-bf4a21">
      <div class="row-between layout-gap-14px-e2f75f">
        <div class="row layout-gap-10px-297096">
          <div class="field"><label>상차·회전 한도</label><a class="btn btn-ghost" href="#/schedule" data-link>기사 스케줄에서 설정 (기본 3회전)</a></div>
          <div class="field layout-min-width-180px-43459b">
            <label>배차 범위</label>
            <select class="select" id="as-scope">
              <option value="unassigned">미배차 건만</option>
              <option value="all">전체 재배차(시뮬레이션)</option>
            </select>
          </div>
          <div class="field layout-min-width-130px-a34993">
            <label>정렬 기준</label>
            <select class="select" id="as-preset">
              <option value="balanced">균형 배차</option>
              <option value="history">이력 우선</option>
              <option value="grade">등급 우선</option>
              <option value="load">부하 분산</option>
            </select>
          </div>
        </div>
        <div class="row layout-gap-6px-3f0497">
          <span class="pill"><span class="dot" data-ui-layout="${(unassigned.length ? 'layout-background-var---amber--d8c44d' : 'layout-background-var---green--2eeb30')}"></span>초안 없는 미배차 ${nf(unassigned.reduce((n, r) => n + (num(r.count) || 1), 0))}대</span>
          <span class="pill">기사 ${nf(directoryDrivers(state.drivers).filter((d) => d.status === 'active').length)}명</span>
        </div>
      </div>
    </div>

    <div id="as-summary" data-ui-layout="layout-margin-bottom-16px-bf4a21"></div>
    <div id="as-notice"></div>
    <div id="as-plans"></div>
    <div id="as-unassigned" data-ui-layout="layout-margin-top-14px-c53ea1"></div>

    <div class="section no-print">
      <div class="section-head"><h3>추천 기준</h3><span class="hint">설정에서 가중치를 조정할 수 있습니다</span></div>
      <div class="grid grid-4">
        ${[
          ['배차 이력', `${Math.round(state.settings.assign.historyWeight * 100)}%`, '같은 권역·거래처·도착지 경험'],
          ['평가 등급', `${Math.round(state.settings.assign.gradeWeight * 100)}%`, '최근 6개월 종합 점수'],
          ['선호 권역', `${Math.round(state.settings.assign.prefWeight * 100)}%`, '기사 선호·기피 지역'],
          ['부하 균형', `${Math.round(state.settings.assign.balanceWeight * 100)}%`, '일일 한도 대비 여유'],
        ].map(([t, v, d]) => `<div class="card card-pad"><div class="row-between"><span class="small strong">${t}</span><span class="badge blue">${v}</span></div><div class="tiny muted layout-margin-top-5px-2ed8be">${d}</div></div>`).join('')}
      </div>
    </div>
  `;

  const plannedUnits = counted.filter((r) => !hasDriver(r) && overlay.has(r.id)).reduce((n, r) => n + (num(r.count) || 1), 0);
  const plannedDrivers = new Set(assignmentsOn(date).filter((a) => a.status === 'confirmed').map((a) => a.driverName));
  const summaryEl = $('#as-summary');
  const plansEl = $('#as-plans');
  const unEl = $('#as-unassigned');
  const noticeEl = $('#as-notice');

  const renderSummary = () => {
    const r = cached;
    const demand = r ? r.stats.demand : total;
    const assignedCount = r ? r.stats.assignedCount + (r.stats.lockedCount || 0) : assigned + plannedUnits;
    const coverage = demand ? round((assignedCount / demand) * 100, 1) : 0;
    summaryEl.innerHTML = `<div class="assign-summary">
      <div class="as"><span>수요</span><b>${nf(demand)}<small>대</small></b></div>
      <div class="as"><span>배정</span><b>${nf(assignedCount)}<small>대</small></b></div>
      <div class="as"><span>미배정</span><b>${nf(Math.max(0, demand - assignedCount))}<small>대</small></b></div>
      <div class="as"><span>투입 기사</span><b>${nf(r ? r.stats.driversUsed : new Set([...counted.filter(hasDriver).map((x) => x.driver), ...plannedDrivers]).size)}<small>명</small></b></div>
      <div class="as layout-margin-left-auto-9fe0cb">
        <span>커버리지</span>
        <b data-ui-layout="${(coverage >= 95 ? 'layout-color-7ee2b8-47f688' : (coverage >= 80 ? 'layout-color-ffd28a-95f4e6' : 'layout-color-ff9b8a-b6f63d'))}">${coverage}<small>%</small></b>
      </div>
    </div>`;
  };

  const renderPlans = () => {
    if (!cached) {
      if (!counted.length) {
        plansEl.innerHTML = `<div class="empty card layout-padding-52px-20px-f889c5">
          <div class="icon">${icon('board')}</div>
          <h4>먼저 배차판을 업로드하세요</h4>
          <p>배차 데이터가 있어야 미배차 건과 기사 이력을 비교해 추천 배차안을 만들 수 있습니다.</p>
          <a class="btn btn-primary btn-lg" href="#/board" data-link>${icon('upload')} 배차판 업로드</a>
        </div>`;
      } else if (!state.drivers.length) {
        plansEl.innerHTML = `<div class="empty card layout-padding-52px-20px-f889c5">
          <div class="icon">${icon('users')}</div>
          <h4>등록된 기사가 없습니다</h4>
          <p>기사 관리에서 직접 추가하거나 배차판의 운전자를 자동 등록하세요.</p>
          <a class="btn btn-primary btn-lg" href="#/drivers" data-link>${icon('users')} 기사 등록</a>
        </div>`;
      } else {
        plansEl.innerHTML = `<div class="empty card layout-padding-52px-20px-f889c5">
          <div class="icon">${icon('route')}</div>
          <h4>추천 배차안이 아직 없습니다</h4>
          <p>${unassigned.length ? `미배차 ${unassigned.length}건을 기사 이력과 평가등급으로 자동 배정합니다.` : '현재 미배차 건이 없습니다. 전체 재배차로 시뮬레이션할 수 있습니다.'}</p>
          <button class="btn btn-primary btn-lg" id="empty-run">${icon('spark')} 추천 배차 실행</button>
        </div>`;
        $('#empty-run')?.addEventListener('click', run);
      }
      unEl.innerHTML = '';
      return;
    }
    if (!cached.plans.length) {
      const locked = cached.stats.lockedCount || 0;
      plansEl.innerHTML = locked
        ? `<div class="empty card layout-padding-48px-20px-f795df"><div class="icon">${icon('check')}</div><h4>확정된 가배차 ${nf(locked)}대가 있습니다</h4><p>미배차 건이 모두 확정되어 추가 배정이 없습니다. 기사용 모바일에서 확인하거나, 전체 재배차로 다시 계산할 수 있습니다.</p><a class="btn btn-ghost" href="#/m/driver" data-link>기사용 화면 열기</a></div>`
        : `<div class="empty card layout-padding-48px-20px-f795df"><div class="icon">${icon('alert')}</div><h4>배정 가능한 기사가 없습니다</h4><p>기사 관리에서 활동 상태와 차량 배정을 확인하거나, 1인 한도를 늘려 다시 실행하세요.</p></div>`;
      renderUnassigned();
      return;
    }
    plansEl.innerHTML = `
      <div class="section-head layout-margin-top-4px-eb2cda">
        <h3>기사별 배차안 <span class="count">${cached.plans.length}명</span></h3>
        <div class="row">
          <span class="hint no-print">카드의 주문을 눌러 기사를 바꿀 수 있습니다</span>
          ${cached.context.includeAssigned ? '<span class="badge amber">전체 재배차 시뮬레이션 · 미리보기</span>' : '<button class="btn btn-sm btn-primary" id="btn-save">초안 저장 후 검토</button>'}
        </div>
      </div>
      <div class="plan-list">
        ${cached.plans.map((p) => planCard(p)).join('')}
      </div>`;
    const saveButton = plansEl.querySelector('#btn-save');
    if (saveButton) saveButton.onclick = async () => {
      if (saveButton.disabled) return;
      saveButton.disabled = true;
      try { await save(); } catch (error) { toast(error.message,'warn',6000); }
      finally { if (saveButton.isConnected) saveButton.disabled = false; }
    };
    plansEl.querySelectorAll('[data-order]').forEach((el) => {
      el.onclick = () => openSwap(pickPlan(el.dataset.order), el.dataset.order);
    });
    renderUnassigned();
  };

  const planCard = (p) => `
    <div class="plan">
      <div class="plan-head">
        <span class="grade ${p.grade}">${p.grade}</span>
        <div class="who">
          <strong>${esc(p.driverName)}</strong>
          <small>${esc(p.vehicleNo || '차량 미지정')} · ${nf(p.score)}점 · 신뢰 ${Math.round((p.confidence || 0) * 100)}%</small>
        </div>
        <span class="badge ${p.totalCount > p.capacity ? 'red' : 'green'}">${nf(p.totalCount)}대</span>
      </div>
      <div class="plan-metrics">
        ${(p.regions || []).map((r) => `<span class="tag">${esc(r)}</span>`).join('')}
        <span class="tag">${esc(p.fleetLabel || '구분 확인')}</span><span class="tag">${nf(p.totalTurns)}회전 · 상차·일일 회전 한도 적용</span>
        ${p.orders.some((o) => o.status === 'support') ? '<span class="badge amber">지원 포함</span>' : ''}
      </div>
      <div class="plan-orders">
        ${p.orders.map((o, i) => `
          <button class="plan-order" data-order="${o.id}" data-ui-layout="layout-width-100--7177bd">
            <span class="seq layout-width-20px-97596a">${i + 1}</span>
            <span class="r">
              <strong>${esc(o.destination || '-')}</strong>
              <small>${esc(o.customer || '')} · ${esc(o.model || '').slice(0, 28)}</small>
            </span>
            <span class="badge gray">${nf(num(o.count) || 1)}대 · ${nf(o.turn)}회전</span>
            <span class="tiny muted">${esc(shortDate(o.date))}</span>
          </button>`).join('')}
      </div>
      <div class="plan-reason">
        ${(p.reasons || []).map((r) => `<span class="reason">${esc(r)}</span>`).join('')}
      </div>
    </div>`;

  const renderUnassigned = () => {
    if (!cached) return;
    if (!cached.unassigned.length) { unEl.innerHTML = ''; return; }
    unEl.innerHTML = `<div class="unassigned">
      <h4>${icon('warning')} 배정하지 못한 건 ${cached.unassigned.length}건</h4>
      <ul>${cached.unassigned.slice(0, 8).map((u) => `<li><span>${esc(u.order.destination || u.order.customer)}</span><span class="badge gray">${nf(num(u.order.count) || 1)}대</span><span class="why">${esc(u.reason)}</span></li>`).join('')}</ul>
      ${cached.unassigned.length > 8 ? `<div class="tiny muted layout-margin-top-6px-301647">외 ${cached.unassigned.length - 8}건</div>` : ''}
    </div>`;
  };

  const pickPlan = (orderId) => cached.plans.find((p) => p.orderIds.includes(orderId));

  let running = false;
  function run() {
    if (running) return;
    running = true;
    const controls = ['#btn-run','#empty-run','#as-scope','#as-preset','#btn-save'].map(id=>view.querySelector(id)).filter(Boolean);
    controls.forEach(el=>el.disabled=true);
    const scope = $('#as-scope').value;
    const preset = $('#as-preset').value;
    const w = { balanced: [0.45, 0.2, 0.15, 0.2], history: [0.6, 0.15, 0.1, 0.15], grade: [0.25, 0.4, 0.15, 0.2], load: [0.25, 0.15, 0.1, 0.5] }[preset];
    const patch = { assign: { includeAssigned: scope === 'all', historyWeight: w[0], gradeWeight: w[1], prefWeight: w[2], balanceWeight: w[3] } };
    saveSettings(patch).then(async () => {
      if (!counted.length) return toast('해당 날짜에 배차 데이터가 없습니다.', 'warn');
      if(supabaseMode()&&!referenceHistoryReady()){toast('추천 실행에 필요한 과거 이력을 처음 한 번 준비합니다.','info');await ensureReferenceHistory(p=>{if(view.isConnected)$('#as-notice').textContent=p.store+' · '+nf(p.loaded)+' / '+nf(p.total)+'건';});if(!view.isConnected)return;}
      if (!view.isConnected) return;
      const reviews=await loadDispatchReview(date,date);
      const excludedIds=new Set(rowsOn(date).filter(r=>needsReviewBeforeAssignment(r,reviews)).map(r=>r.id));
      cached = autoAssign(date, { includeAssigned: scope === 'all', excludedIds });
      cached.preset = preset;
      renderSummary();
      renderPlans();
      if (!cached.stats.orders) toast('배정할 미배차 건이 없습니다. 전체 재배차로 시뮬레이션해 보세요.', 'warn');
      else toast(`${cached.plans.length}명에게 ${cached.stats.assignedCount}대를 배정했습니다.`, 'success');
    }).catch(error=>toast(error.message,'warn')).finally(()=>{running=false; controls.forEach(el=>el.disabled=false);});
  }

  async function save() {
    if (!cached || cached.context.includeAssigned) return;
    const rows=[];
    for(const p of cached.plans){const driver=state.drivers.find(d=>d.id===p.driverId);if(!driver)return toast('등록된 기사를 확인하세요.','warn');const turns=new Map();for(const o of p.orders){const t=Number(o.turn);if(!Number.isInteger(t)||t<1)return toast('추천 회전 정보를 확인하세요.','warn');if(!turns.has(t))turns.set(t,[]);const original=state.dispatch.find(r=>r.id===o.id);if(!original)throw Error('운송 자료가 변경되었습니다. 다시 추천하세요.');turns.get(t).push(original);}for(const [turn,orders] of turns)rows.push(formationInput({date,driver,vehicleNo:p.vehicleNo,orders,turn}));}
    try{await saveFormations(rows);}catch(e){toast(e.message,'warn',6000);return;}
    toast(`${rows.length}개 회전별 편성 초안을 저장했습니다. 적재·동선을 검토한 뒤 각 편성을 확정하세요.`,'success',6000);
    cached = null;
    if (view.isConnected) location.hash = '#/formation?tab=review&date='+date;
  }

  function openSwap(plan, orderId) {
    if (!plan) return;
    const order = plan.orders.find((o) => o.id === orderId);
    if (!order) return;
    const cands = bestForOrder(cached, orderId);
    const list = cands;
    const { close } = openModal({
      title: '담당 기사 변경',
      sub: `${order.customer} · ${order.destination} · ${num(order.count) || 1}대`,
      size: 'wide',
      body: `<div class="stack layout-gap-7px-0b797e">
        ${list.map((c) => `
          <button class="file-card" data-pick="${esc(c.driver.name)}" data-ui-layout="${(c.driver.name === plan.driverName ? 'layout-text-align-left-5118ee' : 'layout-text-align-left-679b7e')}">
            <span class="grade ${c.driver.grade}">${c.driver.grade}</span>
            <span class="meta"><strong>${esc(c.driver.name)} ${c.driver.name === plan.driverName ? '<span class="badge blue">현재</span>' : ''}</strong><small>${esc(c.driver.vehicleNo || '-')} · ${nf(c.driver.score)}점 · 여유 ${nf(c.remaining)}대</small></span>
            <span data-ui-layout="layout-width-120px-95fbba">
              <span class="tiny muted">추천도 ${Math.round((c.score || 0) * 100)}%</span>
              <span class="progress layout-margin-top-4px-eb2cda"><span data-meter="${Math.max(0,Math.min(100,Math.round(Math.round((c.score || 0) * 100)))) || 0}"></span></span>
            </span>
          </button>`).join('')}
      </div>`,
      onMount(el) {
        el.querySelectorAll('[data-pick]').forEach((b) => {
          b.onclick = () => {
            try {
              reassignOrder(cached, orderId, b.dataset.pick);
            } catch (error) {
              toast(error.message, 'warn');
              return;
            }
            close();
            renderSummary();
            renderPlans();
            toast(`${b.dataset.pick} 기사로 변경했습니다.`, 'success');
          };
        });
      },
    });
  }

  for (const id of ['#as-scope','#as-preset']) view.querySelector(id).onchange = () => { cached=null; renderSummary(); renderPlans(); };
  $('#btn-run').onclick = run;
  $('#btn-print').onclick = () => { if (!cached) return toast('먼저 추천 배차를 실행하세요.', 'warn'); window.print(); };
  $('#btn-export-board').onclick = () => {
    if (!cached) return toast('먼저 추천 배차를 실행하세요.', 'warn');
    const map = new Map();
    for (const p of cached.plans) for (const o of p.orders) map.set(o.id, p);
    const rows = [EXPORT_HEADERS];
    for (const p of cached.plans) {
      for (const o of p.orders) rows.push(toExportRow({ ...o, driver: p.driverName, vehicleNo: p.vehicleNo }));
    }
    exportXlsx({ '가배차': rows }, `M&M_가배차_${date}.xlsx`);
    toast('배차판 형식으로 내보냈습니다.', 'success');
  };

  if (cached) { $('#as-scope').value = cached.context.includeAssigned ? 'all' : 'unassigned'; $('#as-preset').value = cached.preset; }
  renderSummary();
  renderPlans();
}
