import {unitsOf} from "../core/quantity.js";
import {matchMany} from '../core/multi-search.js';
import {mountAgentYard} from './agent-yard.js';
import {agentMic,agentVoice} from './agent-voice.js';
import {workspaceProfile,supabaseMode,workspaceRpc} from '../core/supabase-session.js';
import {canOpenPage} from '../core/workspace-access.js';
import {effectiveOrders} from '../core/schedule.js';
import {formationGroups,resolveFormationDriver} from '../core/formation-policy.js';
import {
  $, $$, esc, icon, nf, num, dateLabel, todayStr, shortDate, ymd, normalizeVin, debounce, openModal, toast, str, norm,
} from '../core/utils.js';
import { state, rowsOn, hasDriver, isCounted, saveIncident, assignmentsOn } from '../core/data.js';
import { savePhoto } from '../core/photos.js';
import { pageHead, banner, field } from './components.js';
import { companyMark } from './components.js';

const DONE_KEY = 'mmtc.tripdone.v1';
const getDone = () => { try { return JSON.parse(localStorage.getItem(DONE_KEY) || '{}'); } catch { return {}; } };
const setDone = (obj) => localStorage.setItem(DONE_KEY, JSON.stringify(obj));

export async function renderMobileHub(view) {
 const canPreview=workspaceProfile()?.role==='admin'&&supabaseMode()&&await workspaceRpc('mm_can_preview_driver',{}).then(x=>x===true,()=>false);
 view.innerHTML=`${pageHead('현장 모바일','기사와 현장 직원의 접속 경로를 구분해 안내합니다.','')}
 <div class="grid grid-3">
 ${canPreview?'<a href="#/driver-app-admin?view=screen" data-link class="card card-pad"><h3>기사 화면 조회</h3><p>기사를 선택해 기사 앱을 읽기 전용으로 확인합니다.</p></a>':''}
 <a href="driver-app/" class="card card-pad"><h3>기사 본인 로그인</h3><p>본인 휴대폰 번호와 관리자 발급 비밀번호로 로그인합니다.</p><p>공지 · 내 배차 · 안전작업계획서 · 점검 · 사진 제출 · 피드백</p><span class="badge blue">기사에게 공유할 링크</span></a>
 <a href="#/agent-app-admin" data-link class="card card-pad"><h3>주재원용 앱 관리</h3><p>테슬라 검수 엑셀 등록 및 위치 반영 현황</p></a><a href="#/m/agent" data-link class="card card-pad"><h3>주재원용</h3><p>QR로 배차를 확인하고 상품차량 위치를 입력합니다.</p></a>
 <a href="#/customer-share" data-link class="card card-pad"><h3>고객 조회 링크 관리</h3><p>허용 거래처·브랜드·기간을 선택해 고객별 읽기 전용 링크를 발급합니다.</p></a></div>
 <section class="card card-pad layout-margin-top-16px-92c18f"><h3>기사 앱 전달</h3><p><a href="driver-app/">${esc(new URL('driver-app/',location.href).href)}</a></p><p>로그인 후 ‘본인 휴대폰에서 14일 동안 로그인 유지’를 선택하면 다음 접속이 편리합니다. 기사별 계정으로 본인에게 연결된 자료만 조회합니다.</p><a class="btn" href="driver-app/notices.html">로그인 없이 공지 보기</a> <a class="btn" href="#/driver-app-admin" data-link>기사 계정·제출·피드백 관리</a></section>`;
 if(supabaseMode())for(const link of view.querySelectorAll('a[href^="#/"]')){if(!canOpenPage(workspaceProfile()?.role,link.hash.slice(2).split('?')[0]))link.remove();}
}

const rolePreview = (title, sub, hash, ic) => `
  <div class="card layout-padding-12px-43c5f4">
    <div class="row layout-justify-content-space-betwee-55db24"><span class="small strong">${title} 화면</span><span class="badge gray">${icon(ic)}</span></div>
    <div data-ui-layout="layout-margin-top-10px-389871">
      <div data-ui-layout="layout-height-7px-9c72f9"></div>
      <div data-ui-layout="layout-height-11px-906d20"></div>
      <div class="row layout-gap-5px-c5c683"><span data-ui-layout="layout-height-22px-400340"></span><span data-ui-layout="layout-height-22px-d7fd10"></span></div>
      <div class="tiny muted layout-margin-top-8px-43a97f">${sub}</div>
    </div>
  </div>`;

/* ---------------- role shell ---------------- */
function roleShell({ title, sub, active, body, badge = '' }) {
  return `<div class="role-shell">
    <div class="role-head">
      <div class="rh-top">
        <img src="${state.settings.logo || 'assets/logo.png'}" alt="M&M">
        <span class="badge ${badge === 'live' ? 'green' : 'gray'}" data-ui-layout="layout-background-rgba-255-255-255--a1f1c9">${badge === 'live' ? '실시간' : '현장 모드'}</span>
      </div>
      <h2>${esc(title)}</h2>
      <p>${sub}</p>
      <div class="role-tabs">
        <a href="#/m/driver" data-link class="${active === 'driver' ? 'active' : ''}">기사</a>
        <a href="#/m/agent" data-link class="${active === 'agent' ? 'active' : ''}">주재원</a>
        <a href="#/m/customer" data-link class="${active === 'customer' ? 'active' : ''}">고객</a>
      </div>
    </div>
    <div class="role-body">${body}</div>
    <div class="mobile-tabbar">
      <a href="#/dashboard" data-link>${icon('dashboard')}<span>관제</span></a>
      <a href="#/m/driver" data-link class="${active === 'driver' ? 'active' : ''}">${icon('truck')}<span>기사</span></a>
      <a href="#/m/agent" data-link class="${active === 'agent' ? 'active' : ''}">${icon('pin')}<span>주재원</span></a>
      <a href="#/m/customer" data-link class="${active === 'customer' ? 'active' : ''}">${icon('search')}<span>고객</span></a>
    </div>
  </div>`;
}

/* ---------------- driver ---------------- */
export function renderDriverMobile(view, params) {
  const date = state.workdate || todayStr();
  const savedName = localStorage.getItem('mmtc.driver') || '';
  let name = params.get('name') || savedName;
  if (name && !state.drivers.some((d) => d.name === name)) name = '';

  if (!name) {
    view.innerHTML = roleShell({
      title: '기사용', sub: '이름을 선택하면 오늘 배차가 표시됩니다.', active: 'driver', badge: '',
      body: `<div class="role-card">
        <div class="small strong layout-margin-bottom-8px-8e26c5">기사 선택</div>
        <div class="search layout-max-width-none-301504">${icon('search')}<input id="m-driver-q" placeholder="이름·차량번호 검색" autocomplete="off"></div>
        <select class="select" id="m-driver-select">
          <option value="">— 이름 선택 —</option>
          ${state.drivers.filter((d) => d.status === 'active').map((d) => `<option value="${esc(d.name)}">${esc(d.name)} (${esc(d.vehicleNo || '-')})</option>`).join('')}
        </select>
        <button class="btn btn-primary w-full" id="m-driver-go" data-ui-layout="layout-margin-top-10px-df9281">내 배차 보기</button>
      </div>
      <div class="insight layout-background-fff-6050b3">${icon('info')}<div>처음 한 번만 선택하면 이 기기에 기억됩니다. 기사별 전용 링크는 <code>#/m/driver?name=이름</code> 형식입니다.</div></div>`,
    });
  } else {
    localStorage.setItem('mmtc.driver', name);
    const driver = state.drivers.find((d) => d.name === name);
    const done = getDone();
    const savedPlans = assignmentsOn(date).filter(a=>a.status==='confirmed'&&norm(a.driverName)===norm(name));
    const items=effectiveOrders(date,state.dispatch,state.assignments).filter(r=>norm(resolveFormationDriver(r,state.drivers)?.name||r.driver)===norm(name));
    const grouped=formationGroups(date,state),driverGroups=grouped.groups.filter(g=>norm(g.driverName)===norm(name)),unknownTurns=items.filter(r=>!Number.isInteger(Number(r.turn))||Number(r.turn)<1).length;
    const units=items.reduce((n,r)=>n+Number(r.count||0),0);
    const doneCount = items.filter((r) => done[`${date}|${r.id}`]).length;
    const badge = '';
    view.innerHTML = roleShell({
      title: `${name} 기사님`,
      sub: `${dateLabel(date, true)} · ${esc(driver?.vehicleNo || '-')} · ${driverGroups.length}배차 · 운송 ${units}대${unknownTurns?' · 회전 미확인 '+unknownTurns+'건':''}${savedPlans.some((a) => a.status === 'confirmed') ? ' · 확정' : ''}`,
      active: 'driver', badge: 'live',
      body: `
        <div class="role-card">
          <div class="row-between"><div><div class="tiny muted">회전별 배차 · 운송 ${units}대</div><div data-ui-layout="layout-font-size-22px-0f4047">${driverGroups.length}<span class="small muted">건</span></div></div>
            <div class="right"><div class="tiny muted">완료 보고</div><div data-ui-layout="${(doneCount === items.length && items.length ? 'layout-font-size-22px-31ad24' : 'layout-font-size-22px-4c8f53')}">${doneCount}<span class="small muted">/${items.length}</span></div></div>
            <button class="icon-btn" id="m-switch" title="기사 변경" aria-label="기사 변경">${icon('refresh')}</button>
          </div>
          <div class="progress layout-margin-top-10px-df9281"><span data-meter="${Math.max(0,Math.min(100,Math.round(items.length ? (doneCount / items.length) * 100 : 0))) || 0}"></span></div>
        </div>
        <div class="role-card"><h3>회전별 편성</h3>${driverGroups.map(g=>`<div data-ui-layout="layout-padding-10px-0-c09053"><b>${g.turn}회전 · 1배차 · ${g.count}대</b><div class="small muted">${esc(g.vehicleNo)} · 적재 ${g.count}/${g.capacity||'미설정'}대<br>${esc(g.origins.join(' / '))} → ${esc(g.destinations.join(' / '))}</div></div>`).join('')||'<p class="small muted">회전이 확인된 배차가 없습니다.</p>'}${unknownTurns?`<p class="small muted">회전 미확인 ${unknownTurns}건은 임의로 묶지 않았습니다.</p>`:''}</div>
        <div class="role-card layout-padding-6px-12px-8px-177427">
          <div class="row-between layout-padding-8px-0-f7058e"><span class="small strong">VIN별 운송 목록</span><span class="tiny muted">도착지 순서</span></div>
          ${items.length ? items.map((r, i) => {
            const key = `${date}|${r.id}`;
            const isDone = !!done[key];
            return `<div class="trip">
              <span class="seq" data-ui-layout="${(isDone ? (isDone ? 'layout-background-e6f6f0-87ccf2' : 'layout-background-e6f6f0-c79472') : (isDone ? 'layout-background-eef5fc-08e971' : 'layout-background-eef5fc-21c145'))}">${isDone ? '✓' : i + 1}</span>
              <div class="t-body">
                <strong data-ui-layout="${(isDone ? 'layout-text-decoration-line-through-622fd5' : '')}">${esc(r.destination || '-')}</strong>
                <small>${esc(r.customer || '')} · ${esc(r.model || '').slice(0, 26)}</small>
                <small>${esc(r.vin || '')} · ${nf(unitsOf(r))}대 · 회전 ${nf(num(r.turn) || 1)}</small>
                <div class="row layout-margin-top-5px-41c8c0">
                  ${r.customerPhone ? `<a class="btn btn-xs btn-ghost" href="tel:${esc(r.customerPhone)}">${icon('phone')} 고객</a>` : ''}
                  <a class="btn btn-xs btn-ghost" href="https://map.kakao.com/link/search/${encodeURIComponent(r.destination || '')}" target="_blank" rel="noopener">${icon('pin')} 길찾기</a>
                </div>
              </div>
              <div class="t-act">${isDone ? '<span class="badge green">완료</span>' : `<button class="btn btn-xs btn-primary" data-done="${key}">완료</button>`}</div>
            </div>`;
          }).join('') : `<div class="empty layout-padding-28px-10px-5e67d6"><div class="icon">${icon('truck')}</div><h4>오늘 배차가 없습니다</h4><p>관제에서 배차가 확정되면 이 화면에 표시됩니다.</p></div>`}
        </div>
        <button class="btn btn-dark btn-lg w-full" id="m-report">${icon('alert')} 사고·클레임 신고</button>
        <div class="tiny muted text-center">완료 보고는 이 기기에 저장됩니다 · ${shortDate(date)}</div>
      `,
    });
  }

  $('#m-driver-q')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    const sel = $('#m-driver-select');
    if (!sel) return;
    const list = state.drivers.filter((d) => d.status === 'active' && (!q || matchMany(`${d.name} ${d.vehicleNo}`.toLowerCase(), q)));
    sel.innerHTML = `<option value="">— 이름 선택 (${list.length}명) —</option>` + list.map((d) => `<option value="${esc(d.name)}">${esc(d.name)} (${esc(d.vehicleNo || '-')})</option>`).join('');
  });
  $('#m-driver-go')?.addEventListener('click', () => {
    const v = $('#m-driver-select').value;
    if (!v) return toast('기사를 선택하세요.', 'warn');
    localStorage.setItem('mmtc.driver', v);
    location.hash = `#/m/driver?name=${encodeURIComponent(v)}`;
  });
  $('#m-switch')?.addEventListener('click', () => {
    localStorage.removeItem('mmtc.driver');
    location.hash = '#/m/driver';
  });
  $$('[data-done]').forEach((b) => b.addEventListener('click', () => {
    const d = getDone();
    d[b.dataset.done] = new Date().toISOString();
    setDone(d);
    toast('완료 보고했습니다.', 'success');
    renderDriverMobile(view, new URLSearchParams(`name=${encodeURIComponent(name)}`));
  }));
  $('#m-report')?.addEventListener('click', () => openMobileReport(name, date));
}

function openMobileReport(driverName, date) {
  let photo = null;
  const id = `inc_${Date.now().toString(36)}`;
  const { el, close } = openModal({
    title: '사고·클레임 신고',
    sub: `${driverName} · ${dateLabel(date)}`,
    body: `
      <div class="form-grid">
        ${field('유형', `<select class="select" id="mr-type"><option>사고</option><option>클레임</option><option>지연</option><option>미출고</option><option>기타</option></select>`)}
        ${field('심각도', `<select class="select" id="mr-sev"><option>중</option><option>상</option><option>하</option></select>`)}
        ${field('내용', `<textarea class="textarea" id="mr-desc" placeholder="상황을 적어주세요" data-ui-layout="layout-min-height-96px-1bebc9"></textarea>`, { full: true })}
        ${field('예상 비용 (원)', `<input class="input" type="number" id="mr-cost" placeholder="0">`)}
      </div>
      <div data-ui-layout="layout-margin-top-10px-df9281">
        <button class="btn btn-ghost" type="button" id="mr-photo">${icon('photo')} 사진 촬영</button>
        <input type="file" id="mr-file" accept="image/*" capture="environment" class="hidden">
        <div id="mr-preview" data-ui-layout="layout-margin-top-8px-43a97f"></div>
      </div>`,
    foot: `<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="mr-save">신고</button>`,
    onMount(_el, _close) {
      _el.querySelector('#mr-photo').onclick = () => _el.querySelector('#mr-file').click();
      _el.querySelector('#mr-file').onchange = async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        photo = f;
        const url = URL.createObjectURL(f);
        _el.querySelector('#mr-preview').innerHTML = `<img src="${url}" data-ui-layout="layout-width-100--501a3c">`;
      };
      _el.querySelector('#mr-save').onclick = async () => {
        const desc = _el.querySelector('#mr-desc').value.trim();
        if (!desc) return toast('내용을 입력하세요.', 'warn');
        let photos = [];
        try {
          if (photo) { const p = await savePhoto(id, photo); photos = [p.id]; }
          await saveIncident({
            id, date, type: _el.querySelector('#mr-type').value, severity: _el.querySelector('#mr-sev').value,
            driverName, vehicleNo: state.drivers.find((d) => d.name === driverName)?.vehicleNo || '',
            description: desc, cost: num(_el.querySelector('#mr-cost').value), photos, status: 'open', createdBy: `${driverName} (모바일)`,
          });
          _close();
          toast('신고가 접수되었습니다. 관제에서 확인합니다.', 'success');
        } catch (err) { toast(err.message, 'error'); }
      };
    },
  });
}

/* ---------------- agent ---------------- */
export function renderAgentMobile(view,params=new URLSearchParams()) {
  if(params.get('task')!=='list'&&['admin','dispatch'].includes(workspaceProfile()?.role)){
    view.innerHTML=roleShell({title:'상품차량 위치',sub:'배차판 기준 · 테슬라 다음 근무일 포함',active:'agent',body:'<section class="agent-yard"></section><a class="btn" href="#/m/agent?task=list">현장 목록</a>'});
    mountAgentYard(view.querySelector('.agent-yard'));
    return;
  }
  let limit=30;
  const date = state.workdate || todayStr();
  const rows = rowsOn(date).filter((r) => !['cancelled', 'notshipped'].includes(r.status));
  const regions = new Map();
  for (const r of rows) regions.set(r.region || '권역 미지정', (regions.get(r.region || '권역 미지정') || 0) + 1);
  view.innerHTML = roleShell({
    title: '주재원', sub: `${dateLabel(date, true)} · 현장 출고·도착 확인`, active: 'agent',
    body: `
      <div class="role-card">
        <div class="row-between"><button class="btn btn-primary" data-yard>VIN 확인 · 상품차량 위치 입력</button><span class="small strong">선택일 출고</span><span class="badge blue">${nf(rows.length)}건</span></div>
        <div class="row layout-gap-5px-147cbd">${[...regions.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([r, n]) => `<span class="pill">${esc(r)} <b>${n}</b></span>`).join('')}</div>
      </div>
      <div class="role-card">
        <div class="small strong layout-margin-bottom-6px-f85c70">차대번호 · 차량번호 검색</div>
        <div class="search layout-max-width-none-396ab9">${icon('search')}<input type="search" id="ag-q" data-search placeholder="VIN 뒤 6자리 또는 차량번호" autocomplete="off"></div>
        <div id="ag-result" data-ui-layout="layout-margin-top-8px-43a97f"></div>
      </div>
      <div class="role-card">
        <div class="row-between layout-margin-bottom-4px-0d248a"><span class="small strong">현장 목록</span><span class="small muted" id="ag-count"></span></div>
        <div id="ag-list"></div><button class="btn w-full" id="ag-more" type="button">다음 30건 보기</button>
      </div>
      <div class="insight">${icon('info')}<div>이 화면의 도착 체크는 이 브라우저에 보관됩니다. 기사 앱의 배송 완료 처리는 기사 본인 배차에서 진행하세요.</div></div>
    `,
  });

  if(!['admin','dispatch'].includes(workspaceProfile()?.role))view.querySelector('[data-yard]').hidden=true;
  view.querySelector('[data-yard]').onclick=()=>{location.hash='#/m/agent?task=yard';};
  agentMic(view.querySelector('#ag-q'),'현장 차량 검색');
  agentVoice(view.querySelector('[data-yard]').closest('.role-card'),()=>{
    const results=view.querySelector('#ag-result');
    if(results.textContent)return Array.from(results.querySelectorAll('small,.badge,.muted'),item=>item.textContent).join('. ');
    const counts=[...regions.entries()].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([r,n])=>r+' '+n+'건');
    return [dateLabel(date,true),'출고 '+rows.length+'건',...counts].join('. ');
  },'현장 안내 듣기');
  const list=view.querySelector('#ag-list'),more=view.querySelector('#ag-more');
  function drawList(){
    list.innerHTML=agentList(rows.slice(0,limit),date);
    view.querySelector('#ag-count').textContent=nf(Math.min(limit,rows.length))+' / '+nf(rows.length)+'건';
    more.hidden=limit>=rows.length;
  }
  more.onclick=()=>{limit+=30;drawList();};
  list.onclick=e=>{
    const button=e.target.closest('[data-agent-done]');if(!button)return;
    const key=button.dataset.agentDone,done=getDone();
    if(done[key])delete done[key];else done[key]=new Date().toISOString();
    setDone(done);drawList();
    toast(done[key]?'이 브라우저에 도착을 기록했습니다.':'도착 체크를 해제했습니다.','success');
  };
  drawList();

  $('#ag-q').addEventListener('input', debounce((e) => {
    const q = e.target.value.trim().toUpperCase();
    const box = $('#ag-result');
    if (!q) { box.innerHTML = ''; return; }
    const found = state.dispatch.filter((r) => matchMany([r.vin,r.vehicleNo].join(' '),q)).slice(0, /[,，;；|]/.test(q)?100:5);
    box.innerHTML = found.length ? found.map((r) => `<div class="file-card layout-margin-bottom-5px-8121e2"><div class="fi">${icon('truck')}</div><div class="meta"><strong>${esc(r.vin || '-')}</strong><small>${shortDate(r.date)} · ${esc(r.customer || '')} · ${esc(r.destination || '')}</small></div><span class="badge ${hasDriver(r) ? 'green' : 'amber'}">${hasDriver(r) ? '배차' : '미배차'}</span></div>`).join('') : '<div class="small muted">검색 결과가 없습니다.</div>';
  }, 200));
}

function agentList(rows, date) {
  const done = getDone();
  return rows.map((r) => {
    const key = `${date}|${r.id}`;
    const isDone = !!done[key];
    return `<div class="row layout-justify-content-space-betwee-c33ca1">
      <div data-ui-layout="layout-flex-1-286372">
        <div class="small strong layout-white-space-nowrap-eb7edf">${esc(r.destination || '-')}</div>
        <div class="tiny muted">${esc(r.customer || '')} · ${esc(r.vin || '').slice(-6)} · ${esc(r.driver || '미배차')}</div>
      </div>
      <span class="badge ${hasDriver(r) ? 'green' : 'amber'}">${hasDriver(r) ? '배차' : '대기'}</span>
      <button class="btn btn-xs ${isDone ? 'btn-soft' : 'btn-ghost'}" data-agent-done="${esc(key)}">${isDone ? '도착 ✓' : '도착'}</button>
    </div>`;
  }).join('') || '<div class="small muted layout-padding-10px-0-74f604">데이터가 없습니다.</div>';
}

/* ---------------- customer ---------------- */
export function renderCustomerMobile(view, params) {
  const initial = params.get('vin') || '';
  view.innerHTML = roleShell({
    title: '배송 조회', sub: '차대번호(또는 뒤 6자리)로 배송 상태를 확인합니다.', active: 'customer', badge: '',
    body: `
      <div class="role-card">
        <div class="small strong layout-margin-bottom-6px-f85c70">차대번호 조회</div>
        <div class="search layout-max-width-none-396ab9">${icon('search')}<input id="cu-q" data-search value="${esc(initial)}" placeholder="예: 750898" autocomplete="off"></div>
        <button class="btn btn-primary w-full" id="cu-go" data-ui-layout="layout-margin-top-10px-df9281">조회하기</button>
      </div>
      <div id="cu-result"></div>
      <div class="insight">${icon('lock')}<div>조회 화면은 시연용입니다. 실제 운영 시에는 고객 인증(주문번호·연락처 뒷자리)을 추가해 개인정보 노출을 막아야 합니다.</div></div>
    `,
  });
  const search = () => {
    const terms=[...new Set($('#cu-q').value.split(/[,，;；|\t\r\n]+/).filter(x=>x.trim()).map(x=>normalizeVin(x)))];
    const box = $('#cu-result');
    if(!terms.length||terms.some(q=>q.length<4)) { box.innerHTML = '<div class="role-card"><div class="small muted">4자리 이상 입력하세요.</div></div>'; return; }
    const latest=new Map();
    for(const row of state.dispatch){
      const vin=normalizeVin(row.vin);
      if(!terms.some(q=>vin.includes(q)))continue;
      if(!latest.has(vin)||String(row.date)>String(latest.get(vin).date))latest.set(vin,row);
    }
    if(!latest.size) {
      box.innerHTML = `<div class="role-card"><div class="empty layout-padding-26px-8px-deb0e3"><div class="icon">${icon('search')}</div><h4>조회 결과가 없습니다</h4><p>차대번호를 다시 확인하거나 고객센터로 문의하세요.</p></div></div>`;
      return;
    }
    const done = getDone();
    box.innerHTML=[...latest.values()].map(found=>{
    const isDone = !!done[`${found.date}|${found.id}`];
    const steps = [
      ['접수', true], ['배차', !!found.driver], ['상차·이동', !!found.driver], ['도착', isDone],
    ];
    const currentStep = steps.filter((s) => s[1]).length;
    const driver = state.drivers.find((d) => norm(d.name) === norm(found.driver));
    return `<div class="role-card">
      <div class="row-between"><span class="badge blue">${esc(found.customer || '배송')}</span><span class="tiny muted">${shortDate(found.date)}</span></div>
      <div data-ui-layout="layout-margin-top-9px-bcf624">${esc(found.model || '차량')}</div>
      <div class="small muted layout-margin-top-2px-f45616">${esc(found.destination || '')}</div>
      <div class="row layout-justify-content-space-betwee-d968d7">
        ${steps.map(([label, on], i) => `<div data-ui-layout="layout-flex-1-8c6a1f">
          <div data-ui-layout="${(on ? (on ? 'layout-width-22px-2e6857' : 'layout-width-22px-00768e') : (on ? 'layout-width-22px-1f3fcc' : 'layout-width-22px-7a0385'))}">${on ? '✓' : i + 1}</div>
          <div class="tiny" data-ui-layout="${(on ? 'layout-margin-top-4px-80da7a' : 'layout-margin-top-4px-cdbdab')}">${label}</div>
        </div>`).join('')}
      </div>
      <div class="divider"></div>
      <div class="row-between layout-padding-4px-0-9ba788"><span class="small muted">진행 상태</span><b class="small">${isDone ? '배송 완료' : found.driver ? '배송 중' : '배차 준비'}</b></div>
      <div class="row-between layout-padding-4px-0-9ba788"><span class="small muted">담당 기사</span><b class="small">${esc(found.driver ? `${found.driver.slice(0, 1)}○○` : '배정 중')}</b></div>
      <div class="row-between layout-padding-4px-0-9ba788"><span class="small muted">차량번호</span><b class="small">${esc(found.vehicleNo ? `${found.vehicleNo.slice(0, 4)}○○${found.vehicleNo.slice(-2)}` : '-')}</b></div>
      ${driver ? `<a class="btn btn-ghost w-full" href="tel:${esc(driver.phone)}" data-ui-layout="layout-margin-top-10px-df9281">${icon('phone')} 기사님께 연락</a>` : ''}
    </div>`;
    }).join('');
  };
  $('#cu-go').onclick = search;
  $('#cu-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
  if (initial) search();
}
