import {gradeLabel} from '../../core/system-use.js';
import {canCheckUsage,openUsageEditor,usageSummary} from '../system-use.js';
import {evaluationMonthRange,shiftEvaluationMonth,validateEvaluationRange} from '../../core/evaluation-period.js';
import {directoryDrivers} from '../../core/driver-directory.js';
import {readScorePeriod,ensureWorkspaceStores} from '../../core/supabase-cloud.js';
import {supabaseMode,workspaceProfile} from '../../core/supabase-session.js';
import {openDriverReviews} from '../driver-reviews.js';
import {performancePanel} from '../performance-summary.js';
import {validDate} from '../../core/schedule.js';
import {
  $, esc, icon, nf, num, round, openDrawer, exportXlsx, todayStr, shortDate, norm, dateLabel, gradeOf, toast,
} from '../../core/utils.js';
import { incidentTypeLabel, state } from '../../core/data.js';
import { evaluate, periodRange, METRIC_LABELS, GRADE_RANGES } from '../../core/evaluation.js';
import { pageHead, kpi, sectionHead, donutChart, metricBars, banner, statTile, gradePill } from '../components.js';

const GRADE_COLORS = { S: '#d8920a', A: '#0f6fae', B: '#0b8261', C: '#c48215', D: '#cf5a28', F: '#9aa7b8' };

export default async function renderEvaluation(view,options={}) {
  let selectedMonth=options.month||todayStr().slice(0,7),preset=options.preset||'month',custom=options.custom||null,gradeFilter=options.gradeFilter||'',q=options.q||'',includeHistory=options.includeHistory===true;
  const pending=document.createElement('p');
  let data=state,serverRange;
  const started=Date.now();
  if(supabaseMode()){
    pending.setAttribute('role','status');pending.textContent='선택 기간의 평가 자료를 조회하고 있습니다.';
    view.replaceChildren(pending);
    try{
      const range=preset==='custom'&&custom?validateEvaluationRange(custom):evaluationMonthRange(selectedMonth);
      const period=await readScorePeriod(range,{history:includeHistory,preset,progress:p=>{
        if(!pending.isConnected)throw Error('조회 종료');
        pending.textContent=(p.store==='dispatch'?'운영 배차':'참고 이력')+' · '+p.from+' ~ '+p.to+' · '+nf(p.loaded)+'건 · '+Math.round((Date.now()-started)/1000)+'초';
      }});
      if(!pending.isConnected)return;
      const {reportMasters}=await import('../board-period-report.js');
      const masters=await reportMasters(period);
      data={...state,...period.records,drivers:masters.drivers,assignments:masters.assignments};
      serverRange={from:period.from,to:period.to};
    }catch(error){
      if(pending.isConnected){
        pending.textContent='평가 자료를 조회하지 못했습니다. '+error.message+' ';
        const retry=document.createElement('button');retry.textContent='다시 조회';retry.className='btn';
        retry.onclick=()=>renderEvaluation(view,options);pending.append(retry);
        const monthly=document.createElement('button');monthly.textContent='이번 달만 조회';monthly.className='btn';monthly.onclick=()=>renderEvaluation(view);pending.append(monthly);
      }
      return;
    }
    if(!pending.isConnected)return;
  }
  const selectedRange=serverRange||(preset==='month'||preset==='custom'&&!custom?evaluationMonthRange(selectedMonth):preset==='custom'?validateEvaluationRange(custom):periodRange(preset,custom));
  if(!serverRange&&includeHistory&&preset==='all')for(const r of state.transportHistory||[])if(validDate(r.date)&&r.date<selectedRange.from)selectedRange.from=r.date;
  const ev = evaluate({...selectedRange,includeHistory,data});
  const restricted=supabaseMode()&&!['admin','safety'].includes(workspaceProfile()?.role);

  view.innerHTML = `
    ${pageHead('기사 평가', '운송량·근무일수·효율·다양성·시스템 활용 6개 지표(100점)로 등급을 산정합니다.', `
      ${canCheckUsage()?'<button class="btn btn-ghost" id="ev-use">시스템 활용 확인</button>':''}<button class="btn btn-primary" id="ev-period-review">월간·분기·연간 정기 평가</button><select class="select select-sm" id="ev-preset">
        <option value="6m" selected>최근 6개월</option>
        <option value="3m">최근 3개월</option>
        <option value="month">월별 평가</option>
        <option value="all">전체 기간</option>
        <option value="custom">직접 지정</option>
      </select>
      <button class="btn btn-ghost" id="btn-export">${icon('download')} 내보내기</button>
      <a class="btn btn-ghost" href="#/settings" data-link>${icon('weight')} 기준 설정</a>`)}

    <div class="toolbar layout-margin-bottom-12px-b56987"><label class="check"><input id="ev-history" type="checkbox" ${includeHistory?'checked':''}>참고 운송 이력 포함 · 검토용 점수</label><span class="small muted">기본은 운영 배차 + 확정 편성. 참고 이력은 동일 날짜·VIN·구간 중복을 제거하며, 포함 시 검토용 점수로 표시합니다.</span></div>
    <div id="range-box"></div><p class="small muted layout-margin-bottom-12px-b56987">조회 시작 ${new Date(started).toLocaleTimeString("ko-KR")} · ${((Date.now()-started)/1000).toFixed(1)}초 소요 · 평가 기간 ${ev.from} ~ ${ev.to}${ev.to>=todayStr()?' · 진행 중인 기간':''}</p><div class="insight layout-margin-bottom-12px-b56987">${includeHistory?'참고 이력 포함 검토용 점수':'운영 배차 기준 점수'} · 기록상 배차 ${nf(ev.performance.total.tripCount)}건 · 편성 정보 미확인 ${nf(ev.performance.total.unclassifiedRecords)}건 · 운영/참고 중복 ${nf(ev.performance.quality.overlap)}건 · 상충 중복 ${nf(ev.performance.quality.conflictingDuplicates)}건 · 복수 상차지 묶음 ${nf(ev.performance.total.mixedOriginTrips)}건 · 식별 정보 미확인 ${nf(ev.performance.quality.missingIdentity)}건. 기존 자료의 1회전 값 ${nf(ev.performance.total.legacyTurnRecords)}건은 과거 자동 입력 가능성이 있어 원본 확인이 필요합니다. 회전 수·적재율은 보조 지표이며 기존 6개 점수 기준에 새 가감점을 추가하지 않습니다.</div>
    ${restricted?'<p class="insight">사고 이력 비공개 · 사고 감점을 제외한 참고 점수입니다. 최종 등급은 관리자에게 확인하세요.</p>':''}
    <div class="grid grid-4 layout-margin-bottom-14px-42a6ce">
      ${kpi({ label: '평가 기사', value: nf(ev.summary.activeDrivers), unit: '명', iconName: 'users', foot: `원장 기준 ${nf(data.drivers.length)}명 (명부 ${nf(directoryDrivers(data.drivers).length)}명)` })}
      ${kpi({ label: '평균 점수', value: ev.summary.avgScore, unit: '점', iconName: 'chart', foot: `표준편차·분포는 아래 참조` })}
      ${kpi({ label: 'A등급 이상', value: nf(ev.summary.distribution.S + ev.summary.distribution.A), unit: '명', iconName: 'target', tone: 'good', foot: `S ${ev.summary.distribution.S} · A ${ev.summary.distribution.A}` })}
      ${kpi(restricted?{label:'사고·클레임·손상',value:'비공개',foot:'참고 점수',iconName:'alert'}:{ label: '사고·클레임', value: nf(ev.summary.incidents), unit: '건', iconName: 'alert', tone: ev.summary.incidents ? 'warn' : '', foot: `비용 ${nf(round(ev.summary.incidentCost / 10000, 0))}만원` })}
    </div>

    <div class="split layout-margin-bottom-16px-bf4a21">
      <div class="card card-pad">
        <div class="row-between layout-margin-bottom-12px-b56987">
          <div><h3 data-ui-layout="layout-font-size-14px-47192b">등급 분포</h3><p>평가 종료일 기준 · ${ev.to<'2026-12-01'?'S 90 · A 80 · B 70':'S 80 · A 72 · B 65'} · C 60 · D 50점 이상</p><p class="tiny muted layout-margin-top-2px-f45616">${dateLabel(ev.from, true)} ~ ${dateLabel(ev.to, true)}</p></div>
          <span class="badge gray">${ev.spanDays}일 기준</span>
        </div>
        ${donutChart(GRADE_RANGES.map(([g, min, label]) => ({ label: `${g} · ${label}`, value: ev.summary.distribution[g], color: GRADE_COLORS[g] })).filter((s) => s.value > 0), { size: 128, thickness: 14, center: nf(ev.summary.activeDrivers), centerSub: '평가 기사' })}
        <div class="divider"></div>
        <div class="grid grid-4 layout-gap-7px-0b797e">
          ${statTile('총 운송', `${nf(ev.summary.totalVolume)}<span class="small muted">대</span>`, '')}
          ${statTile('기준 환산', ev.factor === 1 ? '6개월' : `${Math.round(ev.factor * 100)}%`, ev.factor === 1 ? '고정 기준' : '기간 비례')}
          ${statTile('도착지 다양성', `${round(ev.results.filter((r) => r.count).reduce((s, r) => s + r.destRatio, 0) / Math.max(1, ev.summary.activeDrivers), 2)}`, '평균 비율')}
          ${statTile('사고 비용', `${nf(round(ev.summary.incidentCost / 10000, 0))}만`, '비용 참고용')}
        </div>
      </div>
      <div class="card card-pad">
        <h3 data-ui-layout="layout-font-size-14px-c198db">평가 기준</h3>
        <div class="small muted layout-line-height-1-7-f0c3d2">
          <div class="row-between layout-padding-4px-0-9ba788"><span>운송량 · ${ev.weights.volume}점</span><b>${nf(round(ev.standards.volume, 0))}대</b></div>
          <div class="row-between layout-padding-4px-0-9ba788"><span>근무 지속성 · ${ev.weights.continuity}점</span><b>${nf(round(ev.standards.days, 0))}일 + 장기 가점</b></div>
          <div class="row-between layout-padding-4px-0-9ba788"><span>효율성 · ${ev.weights.efficiency}점</span><b>${ev.standards.perDay}대/일</b></div>
          <div class="row-between layout-padding-4px-0-9ba788"><span>도착지 다양성 · ${ev.weights.destVariety}점</span><b>${ev.standards.destRatio}</b></div>
          <div class="row-between layout-padding-4px-0-9ba788"><span>거래처 다양성 · ${ev.weights.customerVariety}점</span><b>${ev.standards.customers}곳</b></div>
          <div class="row-between layout-padding-4px-0-9ba788"><span>시스템 활용 · ${ev.weights.systemUse}점</span><b>사용일 ÷ 확인일</b></div>
        </div>
        <div class="insight layout-margin-top-10px-df9281">${icon('info')}<div>선택 기간에 맞춰 운송량·근무일 기준을 비례 환산합니다. 시스템 미확인 기간은 나머지 지표로 100점 환산합니다. 관리자가 귀책과 증빙을 확인해 확정한 사고만 심각도 점수의 2배로 감점합니다. 기간 최대 20점이며 미확정 건은 총점에서 제외됩니다.</div></div>
      </div>
    </div>

    <div class="toolbar layout-margin-bottom-12px-b56987">
      <div class="search">${icon('search')}<input id="ev-q" type="search" placeholder="기사 이름 검색"></div>
      <select class="select select-sm" id="ev-grade"><option value="">전체 등급</option>${GRADE_RANGES.map(([g, , l]) => `<option value="${g}">${g} · ${l}</option>`).join('')}</select>
      <div data-ui-layout="layout-flex-1-83725d"></div>
      <span class="small muted" id="ev-cnt"></span>
    </div>
    <div class="table-wrap">
      <div class="table-scroll">
        <table class="data">
          <thead><tr>
            <th data-ui-layout="layout-width-44px-d1caea" class="num">순위</th><th>기사</th><th>등급</th><th class="num">총점</th>
            <th class="num">운송</th><th class="num">근무일</th><th class="num">일평균</th><th class="num">편성</th><th class="num">복수 하차 / 추가 하차지</th><th class="num">회전당 / 미확인</th><th class="num">도착지</th>
            <th class="num">이슈 / 사고 감점</th><th class="num">취소 감점</th><th data-ui-layout="layout-width-100px-6d2a18">점수</th>
          </tr></thead>
          <tbody id="ev-body"></tbody>
        </table>
      </div>
    </div>
  `;

  const rangeBox = $('#range-box');
  const drawRange = () => {
    if(preset==='month'){
     rangeBox.innerHTML=`<div class="toolbar layout-margin-bottom-12px-2130e9"><button class="btn btn-ghost" id="ev-prev-month">이전 월</button><label>평가 월 <input class="input" type="month" id="ev-month" value="${selectedMonth}"></label><button class="btn btn-primary" id="ev-month-apply">월별 평가 조회</button><button class="btn btn-ghost" id="ev-next-month">다음 월</button><span class="small muted">매월 1일~말일 기준</span></div>`;
     const applyMonth=()=>{try{const month=$('#ev-month').value;evaluationMonthRange(month);renderEvaluation(view,{preset,custom,gradeFilter,q,includeHistory,month});}catch(e){toast(e.message,'warn');}};
     $('#ev-month-apply').onclick=applyMonth;
     $('#ev-prev-month').onclick=()=>{selectedMonth=shiftEvaluationMonth(selectedMonth,-1);$('#ev-month').value=selectedMonth;applyMonth();};
     $('#ev-next-month').onclick=()=>{selectedMonth=shiftEvaluationMonth(selectedMonth,1);$('#ev-month').value=selectedMonth;applyMonth();};return;
    }
    if (preset !== 'custom') { rangeBox.innerHTML = ''; return; }
    rangeBox.innerHTML = `<div class="toolbar layout-margin-bottom-12px-b56987">
      <span class="small muted">기간</span>
      <input class="input input-sm" type="date" aria-label="평가 시작일" id="ev-from" value="${custom?.from || ev.from}">
      <span class="muted">~</span>
      <input class="input input-sm" type="date" aria-label="평가 종료일" id="ev-to" value="${custom?.to || ev.to}">
      <button class="btn btn-sm btn-primary" id="ev-apply">적용</button>
    </div>`;
    $('#ev-apply').onclick = () => {
      try{custom=validateEvaluationRange({from:$('#ev-from').value,to:$('#ev-to').value});}catch(error){toast(error.message,'warn');return;}
      renderEvaluation(view,{preset,custom,gradeFilter,q,includeHistory,month:selectedMonth});
    };
  };
  drawRange();

  const rows = () => {
    let list = ev.results.filter((r) => r.count > 0 || r.usage.checked > 0 || r.incidents > 0);
    if (gradeFilter) list = list.filter((r) => r.grade === gradeFilter);
    if (q) list = list.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
    return list;
  };

  const drawRows = () => {
    const list = rows();
    $('#ev-cnt').textContent = `${list.length}명`;
    const tbody = $('#ev-body');
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="13"><div class="empty"><div class="icon">${icon('chart')}</div><h4>평가 대상 기사가 없습니다</h4><p>배차판을 업로드하면 기사별 실적이 자동 집계됩니다.</p></div></td></tr>`;
      return;
    }
    const rankBase = new Map(ev.results.filter(r=>r.count||r.usage.checked).map((r, i) => [r.driverKey, i + 1]));
    tbody.innerHTML = list.map((r) => {
      const rank = rankBase.get(r.driverKey)??'—';
      const pctWidth = Math.min(100, r.total);
      return `<tr class="clickable ${rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : rank === 3 ? 'rank-3' : ''}" data-driver-key="${esc(r.driverKey)}">
        <td class="num"><b>${rank}</b></td>
        <td><div class="row layout-gap-7px-0b797e"><span class="grade ${r.grade}">${r.count||r.usage.checked?r.grade:'—'}</span><div><button class="row-detail" type="button" title="평가 상세">${esc(r.name)}</button><div class="tiny muted">${esc(r.vehicleNo || '-')} · ${esc(r.type)}</div></div></div></td>
        <td><span class="badge ${r.grade === 'S' ? 'amber' : r.grade === 'A' ? 'blue' : r.grade === 'B' ? 'green' : r.grade === 'F' ? 'gray' : 'gray'}">${r.count||r.usage.checked?r.grade:'—'}</span></td>
        <td class="num"><b data-ui-layout="layout-font-size-13-5px-d063db">${r.count||r.usage.checked?r.total:'—'}</b></td>
        <td class="num">${nf(r.count)}<span class="tiny muted">대</span></td>
        <td class="num">${nf(r.days)}</td>
        <td class="num">${r.avgPerDay}</td><td class="num">${nf(r.turns)}건</td><td class="num">${nf(r.performance?.multiStopTrips||0)}건 / ${nf(r.performance?.extraStops||0)}곳</td><td class="num">${r.performance?.avgPerTrip??'-'}대<div class="tiny muted">미확인 ${nf(r.performance?.unclassifiedRecords||0)}건</div></td>
        <td class="num">${nf(r.destinations)}</td>
        <td class="num">${r.incidents ? `<span class="badge red">${r.incidents}건 · 확정 ${r.incidentPenalty}점</span>` : '<span class="muted">0</span>'}</td>
        <td class="num">${r.cancelPenalty ? `<span class="text-red">-${r.cancelPenalty}</span>` : '-'}</td>
        <td><div class="metric-bar"><span data-meter="${Math.max(0,Math.min(100,Math.round(pctWidth))) || 0}" data-ui-layout="layout-background-linear-gradient-9-dee8ee"></span></div></td>
      </tr>`;
    }).join('');
    tbody.querySelectorAll('tr[data-driver-key]').forEach((tr) => tr.onclick = () => {
      const r = ev.results.find((x) => x.driverKey === tr.dataset.driverKey);
      if (r) openDetail(r);
    });
  };

  function openDetail(r) {
    openDrawer({
      title: r.name,
      sub: `${r.count||r.usage.checked?r.grade+'등급':'미평가'} · ${r.count||r.usage.checked?r.total+'점':'운송·사용 실적 없음'} · ${dateLabel(ev.from)} ~ ${dateLabel(ev.to)}`,
      wide: true,
      body: `
        <div class="driver-hero">
          <div class="avatar-lg">${esc(r.name.slice(0, 1))}</div>
          <div class="info"><strong>${esc(r.name)}</strong><small>${esc(r.vehicleNo || '차량 미지정')} · ${esc(r.type)} · ${esc(r.phone || '연락처 없음')}</small></div>
          <div class="score"><b>${r.count||r.usage.checked?r.total:'—'}</b><small>${r.count||r.usage.checked?r.grade+'등급':'미평가'} · ${r.days}일 근무</small></div>
        </div>
        <div class="card card-pad layout-margin-top-14px-c53ea1">
          <div class="row-between layout-margin-bottom-10px-b922c8"><strong data-ui-layout="layout-font-size-12-5px-7e6609">지표별 점수</strong><span class="tiny muted">감점 ${r.penalty}점</span></div>
          <div class="stack layout-gap-10px-297096">${metricBars(r.subscores, ev.weights, METRIC_LABELS)}</div>
        </div>
        <div class="grid grid-2 layout-gap-7px-1cca9c">
          ${statTile('총 운송', `${nf(r.count)}대`, `기록상 ${nf(r.turns)}배차`)}
          ${statTile('근무일', `${nf(r.days)}일`, `일평균 ${r.avgPerDay}대`)}
          ${statTile('도착지', `${nf(r.destinations)}곳`, `비율 ${r.destRatio}`)}
          ${statTile('거래처', `${nf(r.customers)}곳`, `브랜드 ${r.brands}개`)}
        </div>
        <p class="small muted">${usageSummary(r)} · 확정 사고 감점 ${r.incidentPenalty}점 · 미확정 예상 ${r.incidentEstimate}점 (총점 제외)</p>${performancePanel(r.performance,'선택한 평가 자료의 회전별 지표')}${!includeHistory?(supabaseMode()?'<p>참고 이력까지 비교하려면 상단의 ‘참고 운송 이력 포함’을 선택하세요.</p>':performancePanel(r.historyPerformance,'참고 이력 포함 · 별도 검토용')):''}
        ${r.incidentList?.length ? `<div class="section"><div class="section-head"><h3>사고·클레임·손상</h3><span class="hint">${r.incidentList.length}건 · ${nf(r.incidentCost)}원</span></div>${r.incidentList.map((i) => `<div class="file-card layout-margin-bottom-6px-f85c70"><span class="badge ${i.type === '사고' ? 'red' : i.type==='원인 불명 데미지'?'amber':'blue'}">${esc(incidentTypeLabel(i.type))}</span><div class="meta"><strong>${esc(i.description)}</strong><small>${shortDate(i.date)} · ${esc(gradeLabel(i))}${i.status==='history'?' · 과거 이력 (감점 제외)':i.report?' · 보고서 등록':''}${i.incidentReview?.confirmed?' · 감점 확정':''} · ${esc(i.report?.place||i.vehicleNo||'')}</small></div></div>`).join('')}</div>` : ''}
        ${r.recent?.length ? `<div class="section"><div class="section-head"><h3>최근 배차</h3></div>${r.recent.slice(0, 8).map((t) => `<div class="row layout-justify-content-space-betwee-0eebd9"><div data-ui-layout="layout-flex-1-286372"><div class="small strong layout-white-space-nowrap-eb7edf">${esc(t.destination || '-')}</div><div class="tiny muted">${shortDate(t.date)} · ${esc(t.customer || '')}</div></div><span class="tag">${nf(num(t.count) || 1)}대</span></div>`).join('')}</div>` : ''}
      `,
      foot: `<a class="btn btn-ghost" href="#/drivers" data-link>기사 관리</a><button class="btn btn-primary" data-close>닫기</button>`,
    });
  }

  if(canCheckUsage())$('#ev-use').onclick=()=>openUsageEditor(()=>renderEvaluation(view,{preset,custom,gradeFilter,q,includeHistory,month:selectedMonth}),{day:ev.to<todayStr()?ev.to:todayStr()});
  $('#ev-period-review').onclick=async()=>{try{if(supabaseMode())await ensureWorkspaceStores(['dispatch']);if(view.querySelector('#ev-period-review'))openDriverReviews();}catch(e){toast(e.message,'warn');}};
  $('#ev-preset').value=preset;$('#ev-q').value=q;$('#ev-grade').value=gradeFilter;
  $('#ev-history').onchange=async e=>{const requested=e.target.checked;e.target.disabled=true;try{includeHistory=requested;renderEvaluation(view,{preset,custom,gradeFilter,q,includeHistory,month:selectedMonth});}catch(error){toast(error.message,'warn');e.target.checked=!requested;e.target.disabled=false;}};
  $('#ev-preset').addEventListener('change', (e) => {
    preset = e.target.value;
    if (preset !== 'custom') custom = null;
    renderEvaluation(view,{preset,custom,gradeFilter,q,includeHistory,month:selectedMonth});
  });
  $('#ev-q').addEventListener('input', (e) => { q = e.target.value; drawRows(); });
  $('#ev-grade').addEventListener('change', (e) => { gradeFilter = e.target.value; drawRows(); });
  $('#btn-export').onclick = () => {
    const rowsOut = [['평가 시작일','평가 종료일','순위', '기사', '등급', '총점', '운송대수', '근무일', '일평균', '도착지', '거래처', '브랜드', '이슈 건수', '취소 감점','확정 사고 감점','총 감점', '운송량점수', '근무점수', '효율점수', '도착지다양성', '거래처다양성', '시스템 활용 점수','확인 사용일','확인 미사용일','미확정 예상 감점(총점 제외)','기록상배차건수','회전당운송','편성미확인건수','회전확인률','한도기록적재율','하차지 확인 편성','복수 하차 편성','추가 하차지','하차지 미확인 편성','자료기준']];
    rows().forEach((r, i) => rowsOut.push([ev.from,ev.to,r.count||r.usage.checked?i+1:'', r.name, r.count||r.usage.checked?r.grade:'미평가', r.count||r.usage.checked?r.total:'', r.count, r.days, r.avgPerDay, r.destinations, r.customers, r.brands, r.incidents, r.cancelPenalty, r.incidentPenalty, r.penalty, r.subscores.volume, r.subscores.continuity, r.subscores.efficiency, r.subscores.destVariety, r.subscores.customerVariety, r.subscores.systemUse??'미확인',r.usage.used,r.usage.unused,r.incidentEstimate,r.turns,r.performance?.avgPerTrip??'',r.performance?.unclassifiedRecords||0,r.performance?.coverage||0,r.performance?.utilization??'',r.performance?.knownStopTrips||0,r.performance?.multiStopTrips||0,r.performance?.extraStops||0,r.performance?.unknownStopTrips||0,includeHistory?'참고이력포함검토용':'운영배차및확정편성']));
    exportXlsx({ '기사평가': rowsOut }, `M&M_기사평가_${ev.from}_${ev.to}.xlsx`);
  };
  drawRows();
}
