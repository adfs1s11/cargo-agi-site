import {supabaseMode,workspaceRpc,workspaceSession} from '../../core/supabase-session.js';
import {showRevisionTime} from '../../core/workspace-freshness.js';
import {confirmSupabaseSaved,displayedWorkspaceBasis,ensureWorkspaceStores,ensureReferenceHistory} from '../../core/supabase-cloud.js';
import {NORMAL_STORES} from '../../core/workspace-lazy.js';
import {mountServerSheetStatus} from '../server-sheet-status.js';
import {sharedOnlineMode} from '../../core/shared-auth.js';
import {
  $, $$, esc, icon, nf, num, readFile, downloadJson, toast, openModal, confirmBox, timeAgo, todayStr, round,
} from '../../core/utils.js';
import {evaluationWeights,metricDefaults,validEvaluationWeights} from '../../core/system-use.js';
import {METRIC_LABELS,GRADE_RANGES} from '../../core/evaluation.js';
import { state, saveSettings, clearDemoData, seedDemo, reloadAll, resetEverything } from '../../core/data.js';
import * as db from '../../core/db.js';
import { ping, pushAll, pullAll } from '../../core/google.js';
import { photoUsage, cleanupPhotos } from '../../core/photos.js';
import { pageHead, field, banner, sectionHead } from '../components.js';
import { renderSidebar, updateStorage } from '../shell.js';

let recentStorage=null;
const TABS = [
  ['general', '브랜드·데이터'],
  ['eval', '평가 기준'],
  ['assign', '가배차 기준'],
  ['google', 'Google Sheets'],
  ['storage', '저장공간·사진'],
];

export default function renderSettings(view, ctx = {}) {
  let tab = TABS.some(([key])=>key===ctx.tab) ? ctx.tab : 'general';

  view.innerHTML = `
    ${pageHead('설정 · 연동', '평가·가배차 기준과 데이터 보관 방식을 관리합니다.', `
      <button class="btn btn-ghost" id="btn-backup">${icon('download')} 전체 백업</button>
      <button class="btn btn-ghost" id="btn-restore">${icon('upload')} 복원</button>`)}
    <div class="tabs" id="tabs">
      ${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}
    </div>
    <div id="tab-body"></div>
  `;

  const body = $('#tab-body');
  let storageRequest=0;
  const storageScope=workspaceSession()?.nonce||'local';
  let lastStorage=recentStorage?.scope===storageScope?recentStorage:null;
  async function persist(button,patch,message) {
    if(!button.isConnected||button.disabled)return false;
    button.disabled=true;
    try{
      await saveSettings(patch);
      if(sharedOnlineMode())await confirmSupabaseSaved({timeoutMs:12000});
      toast(message,'success');
      return true;
    }catch{
      toast('저장 완료를 확인하지 못했습니다. 화면 하단의 저장 상태를 확인하세요.','warn');
      return false;
    }finally{button.disabled=false;}
  }
  const draw = () => {
    $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    if (tab === 'general') drawGeneral();
    if (tab === 'eval') drawEval();
    if (tab === 'assign') drawAssign();
    if (tab === 'google') drawGoogle();
    if (tab === 'storage') drawStorage();
  };

  /* ---------------- 일반 ---------------- */
  function drawGeneral() {
    const s=state.settings;
    const basis=displayedWorkspaceBasis();
    const count=(name,unit)=>{const n=basis?basis.counts?.[name]:state[name]?.length;return Number.isSafeInteger(n)?nf(n)+unit:'조회 대상 외';};
    body.innerHTML = `
      <div class="split">
        <div class="stack">
          <div class="card card-pad">
            <div class="section-head"><h3>회사 정보</h3></div>
            <div class="form-grid">
              ${field('회사명', `<input class="input" id="s-company" value="${esc(s.company)}">`)}
              ${field('데이터 모드', `<div class="row layout-height-34px-2702c4"><span class="badge ${s.demo ? 'amber' : 'green'}">${s.demo ? '샘플 데이터 포함' : '실데이터'}</span></div>`)}
            </div>
            <div class="divider"></div>
            <div class="row-between layout-align-items-flex-start-7c671e">
              <div>
                <div class="small strong">회사 로고</div>
                <div class="tiny muted layout-margin-top-3px-3d494a">사이드바·인쇄·모바일 화면에 사용됩니다. PNG/SVG, 1MB 이하.</div>
                <div class="row layout-margin-top-9px-fe3c94">
                  <button class="btn btn-sm btn-ghost" id="logo-upload">${icon('upload')} 로고 변경</button>
                  <button class="btn btn-sm btn-ghost" id="logo-reset">기본 로고</button>
                  <input type="file" id="logo-file" accept="image/*" class="hidden">
                </div>
              </div>
              <div data-ui-layout="layout-width-150px-af4804">
                <img src="${esc(s.logo || 'assets/logo.png')}" data-ui-layout="layout-max-height-52px-5d1887">
              </div>
            </div>
            <div class="row layout-margin-top-16px-92c18f"><button class="btn btn-primary" id="s-save-general">${icon('check')} 저장</button></div>
          </div>

          ${sharedOnlineMode()?'':`<details class="card card-pad layout-border-color-f0d4d6-1d89ba"><summary>로컬 자료 초기화</summary>
            <div class="section-head"><h3 data-ui-layout="layout-color-a92d32-bd3ff5">데이터 초기화</h3></div>
            <p class="small muted layout-line-height-1-65-16d0e8">이 브라우저에 저장된 배차·기사·차량·사고·가배차를 모두 삭제합니다. 먼저 <b>전체 백업</b>을 받아 두세요.</p>
            <button class="btn btn-danger" id="btn-reset-all" data-ui-layout="layout-margin-top-12px-0ee7f6">${icon('warning')} 모든 데이터 삭제</button>
          </details>`}
        </div>
        <div class="stack">
          <div class="card card-pad">
            <h3 data-ui-layout="layout-font-size-13-5px-fcffdd">현재 데이터</h3><small data-basis></small>
            ${[
              ['배차 원장', count('dispatch','건')], ['기사', count('drivers','명')],
              ['운송차량', count('equipment','대')], ['상품차량', count('products','개')],
              ['사고·클레임', count('incidents','건')], ['안전점검', count('safety','대')], ['가져오기 이력', count('imports','건')],
            ].map(([k, v]) => `<div class="row-between layout-padding-6px-0-8ec958"><span class="small muted">${k}</span><b class="small">${v}</b></div>`).join('')}
          </div>
          <div class="insight">${icon('lock')}<div><b>저장 위치</b> — ${sharedOnlineMode()?'업무 자료는 로그인한 직원들이 같은 온라인 공용 원장을 사용합니다. 화면 위 저장 상태를 확인하세요. 인터넷 연결이 끊기거나 저장 충돌이 발생하면 수정 내용은 이 PC에 대기합니다.':'현재는 브라우저별 저장입니다. 온라인 공용 원장 전환 전 자료를 백업해 주세요.'}</div></div>
        </div>
      </div>`;

    if(basis)showRevisionTime(body.querySelector('[data-basis]'),basis,'서버 원장',true);
    $('#logo-upload').onclick = () => $('#logo-file').click();
    $('#logo-file').onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (f.size > 1024 * 1024) return toast('1MB 이하 이미지를 사용하세요.', 'warn');
      const button=$('#logo-upload');
      if(!f.type.startsWith('image/'))return toast('이미지 파일을 선택하세요.','warn');
      try{
        const logo=await readFile(f,'dataUrl');
        if(await persist(button,{logo},'로고를 변경했습니다.')&&button.isConnected){drawGeneral();renderSidebar('settings');}
      }catch{toast('이미지를 읽지 못했습니다.','warn');}
    };
    $('#logo-reset').onclick=async e=>{
      const b=e.currentTarget;
      if(await persist(b,{logo:''},'기본 로고로 변경했습니다.')&&b.isConnected){drawGeneral();renderSidebar('settings');}
    };
    $('#s-save-general').onclick=e=>persist(e.currentTarget,{company:$('#s-company').value.trim()||'M&M통운'},'회사명을 저장했습니다.');
    if(!sharedOnlineMode())$('#btn-reset-all').onclick = async () => {
      if(sharedOnlineMode())return;
      if (!(await confirmBox('모든 데이터를 삭제합니다. 되돌릴 수 없습니다. 계속할까요?', { title: '전체 삭제', ok: '삭제', danger: true }))) return;
      if (!(await confirmBox('마지막 확인입니다. 정말 삭제하시겠습니까?', { title: '마지막 확인', ok: '모두 삭제', danger: true }))) return;
      await resetEverything();
      location.reload();
    };
  }

  /* ---------------- 평가 ---------------- */
  function drawEval() {
    const e = state.settings.eval;
    body.innerHTML = `
      <div class="split">
        <div class="card card-pad">
          <div class="section-head"><h3>5개 부문 배점</h3><button class="btn btn-sm btn-ghost" type="button" id="equal-weights">각 20점으로 초기화</button><span class="hint" aria-live="polite" id="weight-sum"></span></div>
          <div class="stack layout-gap-8px-491198">
            ${Object.entries(METRIC_LABELS).map(([k, label]) => `
              <div class="row layout-gap-10px-297096">
                <span class="small layout-width-110px-5a5f7a">${label}</span>
                <input class="input input-sm" type="number" min="0" max="100" step="1" aria-label="${label} 배점" required data-w="${k}" value="${evaluationWeights(e.weights)[k]}" data-ui-layout="layout-width-80px-912699">
                <span class="tiny muted">점</span>
              </div>`).join('')}
          </div>
          <div class="divider"></div>
          <div class="section-head"><h3>기준값 (6개월)</h3><span class="hint">운송량·근무일은 기간 비례 선택 가능</span></div>
          <div class="form-grid">
            ${field('운송량 기준 (대)', `<input class="input" type="number" required min="1" id="std-volume" value="${e.standards.volume}">`)}
            ${field('근무일 기준 (일)', `<input class="input" type="number" required min="1" id="std-days" value="${e.standards.days}">`)}
            ${field('도착지 수 ÷ 운송 대수 (0~1)', `<input class="input" type="number" step="0.001" required min="0.001" max="1" id="std-dest" value="${e.standards.destRatio}">`)}
            ${field('거래처 다양성 기준 (곳)', `<input class="input" type="number" required min="1" id="std-cust" value="${e.standards.customers}">`)}
            <p class="small muted">시스템 활용은 관리자가 사용 여부를 확인한 날 중 사용일의 비율로 계산합니다.</p>
          </div>
          <div class="divider"></div>
          <div class="section-head"><h3>근무 지속성 가점 · 확정 사고 감점</h3></div><p class="small muted">근무 지속성은 근무일 달성 점수(최대 12점)에 해당 구간 가점 1개를 더한 뒤 설정 배점으로 환산합니다. 기간 비례 시 가점 기준일도 함께 조정됩니다.</p>
          <div class="form-grid">
            ${field('100일 이상 가점', `<input class="input" type="number" step="0.5" required min="0" max="8" id="bonus-100" value="${e.bonus.d100}">`)}
            ${field('80일 이상 가점', `<input class="input" type="number" step="0.5" required min="0" max="8" id="bonus-80" value="${e.bonus.d80}">`)}
            ${field('60일 이상 가점', `<input class="input" type="number" step="0.5" required min="0" max="8" id="bonus-60" value="${e.bonus.d60}">`)}
            ${field('사고 심각도 기준점수 (상)', `<input class="input" type="number" step="0.5" min="0" required max="10" id="pen-high" value="${e.penalties.incident.상}">`)}
            ${field('사고 심각도 기준점수 (중)', `<input class="input" type="number" step="0.5" min="0" required max="10" id="pen-mid" value="${e.penalties.incident.중}">`)}
            ${field('사고 심각도 기준점수 (하)', `<input class="input" type="number" step="0.5" min="0" required max="10" id="pen-low" value="${e.penalties.incident.하}">`)}
            <p class="small muted">관리자가 귀책과 증빙을 확인해 확정한 사고만 기준점수의 2배를 차감합니다. 평가 기간 합계 최대 20점입니다. 기준 변경 시 이전 기간의 점수도 다시 계산됩니다.</p>
          </div>
          <label class="switch layout-margin-top-12px-0ee7f6"><input type="checkbox" id="prorate" ${e.prorate ? 'checked' : ''}><span class="track"></span>선택 기간에 맞춰 기준값 비례 환산 (6개월 고정 기준 사용 시 끄기)</label>
          <div class="row layout-margin-top-14px-c53ea1"><button class="btn btn-primary" id="save-eval">${icon('check')} 평가 기준 저장</button></div>
        </div>
        <div class="stack">
          <div class="card card-pad">
            <h3 data-ui-layout="layout-font-size-13-5px-4ebbe1">등급 구간</h3>
            ${GRADE_RANGES.map(([g, min, l]) => `<div class="row layout-justify-content-space-betwee-0c4e4a"><span class="row layout-gap-7px-0b797e"><span class="grade ${g}">${g}</span><span class="small">${l}</span></span><span class="small muted">${min ? min+'점 이상' : '50점 미만'}</span></div>`).join('')}
          </div>
          <div class="insight warn">${icon('warning')}<div>합계 100점으로 저장하세요. 과거 기간에도 같은 배점이 적용됩니다. 사용 확인이 없는 기간은 나머지 배점 합계로 100점 환산합니다. 변경 후 기사 평가 화면에서 즉시 재계산됩니다.</div></div>
        </div>
      </div>`;

    const inputs = Array.from(body.querySelectorAll('[data-w]'));
    const readWeights = () => Object.fromEntries(inputs.map(i => [i.dataset.w, i.valueAsNumber]));
    const sum = () => {
      const weights = readWeights();
      const total = Object.values(weights).reduce((a,b) => a+(b||0),0);
      const valid = validEvaluationWeights(weights);
      const hint = valid ? '' : weights.systemUse===100 ? ' · 다른 부문에도 배점하세요' : ' · 정수 합계 100점 필요';
      $('#weight-sum').innerHTML = `<span class="${valid?'text-green':'text-orange'}">합계 ${round(total,2)} / 100점${hint}</span>`;
      $('#save-eval').disabled = !valid;
    };
    inputs.forEach(i => i.addEventListener('input',sum));
    $('#equal-weights').onclick = () => {
      inputs.forEach(i => { i.value = metricDefaults[i.dataset.w]; });
      sum();
    };
    sum();
    $('#save-eval').onclick = async event => {
      const weights = readWeights();
      if (!validEvaluationWeights(weights)) return sum();
      for(const input of body.querySelectorAll('input[type="number"]')) if(!input.reportValidity()) return;
      const save = event.currentTarget;
      save.disabled = true;
      try {
      await saveSettings({
        eval: {
          weights,
          standards: {
            volume: num($('#std-volume').value), days: num($('#std-days').value),
            destRatio: num($('#std-dest').value), customers: num($('#std-cust').value),
          },
          bonus: { d100: num($('#bonus-100').value), d80: num($('#bonus-80').value), d60: num($('#bonus-60').value) },
          penalties: {
            incident: { 상: num($('#pen-high').value), 중: num($('#pen-mid').value), 하: num($('#pen-low').value) },

          },
          prorate: $('#prorate').checked,
        },
      });
      if(supabaseMode()) await confirmSupabaseSaved();
      toast('평가 기준을 저장했습니다. 과거 기간도 새 기준으로 조회됩니다.', 'success');
      } catch {
        toast('평가 기준 저장을 확인하지 못했습니다. 연결 및 저장 상태를 확인하세요.', 'warn');
      } finally {
        if(save.isConnected) sum();
      }
    };
  }

  /* ---------------- 가배차 ---------------- */
  function drawAssign() {
    const a = state.settings.assign;
    body.innerHTML = `
      <div class="split">
        <div class="card card-pad">
          <div class="section-head"><h3>가배차 기본값</h3></div>
          <div class="form-grid">
            ${field('기사 1인 일일 한도 (대)', `<input class="input" type="number" id="a-cap" min="1" max="40" required value="${a.maxPerDriver}">`)}
            ${field('클레임 등 기타 이력 감점 계수', `<input class="input" type="number" step="0.01" id="a-inc" min="0" required value="${a.incidentPenalty}">`)}
            ${field('이력 분석 기간 (일)', `<select class="select" id="a-history">
              ${[[180, '최근 6개월'], [365, '최근 1년'], [730, '최근 2년'], [1095, '최근 3년']].map(([v, l]) => `<option value="${v}" ${Number(a.historyDays) === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>`, { help: '가배차 추천 시 참고할 과거 배차 이력입니다. 데이터가 많을수록 계산이 느려질 수 있습니다.' })}
          </div>
          <div class="divider"></div>
          <div class="section-head"><h3>추천 가중치</h3><span class="hint">합계가 1이 되도록 자동 정규화</span></div>
          <div class="stack layout-gap-10px-297096">
            ${[
              ['historyWeight', '배차 이력', a.historyWeight],
              ['gradeWeight', '평가 등급', a.gradeWeight],
              ['prefWeight', '선호 권역', a.prefWeight],
              ['balanceWeight', '부하 균형', a.balanceWeight],
            ].map(([k, label, v]) => `<div class="row"><span class="small layout-width-90px-f47e3b">${label}</span><input class="input input-sm" type="range" min="0" max="1" step="0.05" data-aw="${k}" value="${v}" data-ui-layout="layout-flex-1-83725d"><b class="small num" data-awv="${k}" data-ui-layout="layout-width-34px-e26507">${v}</b></div>`).join('')}
          </div>
          <div class="row layout-margin-top-16px-92c18f"><button class="btn btn-primary" id="save-assign">${icon('check')} 저장</button></div>
        </div>
        <div class="stack">
          <div class="insight">${icon('info')}<div>가배차는 <b>미배차 건</b>을 우선 채우고, 같은 권역·거래처 경험이 많고 평가등급이 높으며 일일 한도에 여유가 있는 기사를 추천합니다. 추천 결과는 <b>가배차 초안</b>으로만 저장되며 원본 배차판은 수정하지 않습니다.</div></div>
          <div class="card card-pad">
            <h3 data-ui-layout="layout-font-size-13-5px-4ebbe1">안전 원칙</h3>
            <ul class="small muted layout-line-height-1-8-b2a30e">
              <li>· 확정 전에는 배차 원장에 반영되지 않습니다.</li>
              <li>· 엑셀 내보내기로 기존 배차판에 붙여넣을 수 있습니다.</li>
              <li>· 기사 한도, 선호·기피 권역, 차량 정비 상태를 함께 확인합니다.</li>
            </ul>
          </div>
        </div>
      </div>`;
    $$('[data-aw]').forEach((r) => r.oninput = () => { $(`[data-awv="${r.dataset.aw}"]`).textContent = r.value; });
    $('#save-assign').onclick = async event => {
      if(!$('#a-cap').reportValidity()||!$('#a-inc').reportValidity())return;
      if(!Array.from(body.querySelectorAll('[data-aw]')).some(r=>r.valueAsNumber>0))return toast('추천 가중치를 한 항목 이상 지정하세요.','warn');
      const patch = { assign: { maxPerDriver: num($('#a-cap').value), incidentPenalty: num($('#a-inc').value), historyDays: num($('#a-history').value) || 365 } };
      $$('[data-aw]').forEach((r) => { patch.assign[r.dataset.aw] = num(r.value); });
      await persist(event.currentTarget,patch,'가배차 기준을 저장했습니다.');
    };
  }

  /* ---------------- Google ---------------- */
  function drawGoogle() {
    if(sharedOnlineMode()){body.replaceChildren();mountServerSheetStatus(body);return;}
    const g = state.settings.google;
    body.innerHTML = `
      <div class="split">
        <div class="card card-pad">
          <div class="section-head"><h3>Apps Script 웹앱 연동</h3><span class="hint" id="g-status">${g.url ? (g.lastSync ? `최근 동기화 ${timeAgo(g.lastSync)}` : '연결 설정됨') : '미설정'}</span></div>
          ${field('웹앱 URL', `<input class="input" id="g-url" placeholder="https://script.google.com/macros/s/.../exec" value="${esc(g.url)}">`, { help: 'Apps Script를 배포한 뒤 나오는 /exec 주소' })}
          <div data-ui-layout="layout-height-12px-7ec489"></div>
          ${field('인증 토큰', `<input class="input" id="g-token" type="password" placeholder="32자 이상 임의 문자열" value="${esc(g.token)}">`, { help: 'Code.gs의 TOKEN 값과 동일해야 합니다.' })}
          <div class="tiny muted layout-margin-top-10px-df9281">데이터 변경은 이 기기에 먼저 저장됩니다. 여러 기기와 공유하려면 <b>전체 업로드</b>를 주기적으로 실행하세요.</div>
          <div class="row layout-margin-top-16px-92c18f">
            <button class="btn btn-primary" id="g-save">${icon('check')} 저장</button>
            <button class="btn btn-ghost" id="g-test">${icon('cloud')} 연결 테스트</button>
            <button class="btn btn-ghost" id="g-push">${icon('upload')} 전체 업로드</button>
            <button class="btn btn-ghost" id="g-pull">${icon('download')} 전체 다운로드</button>
          </div>
          <div id="g-progress" data-ui-layout="layout-margin-top-14px-c53ea1"></div>
          <div id="g-result" data-ui-layout="layout-margin-top-10px-df9281"></div>
        </div>
        <div class="stack">
          <div class="card card-pad">
            <h3 data-ui-layout="layout-font-size-13-5px-4ebbe1">설치 순서</h3>
            <ol class="small muted layout-line-height-1-9-2d7cc1">
              <li>새 Google 스프레드시트를 만듭니다.</li>
              <li>확장 프로그램 → Apps Script에 <code>apps-script/Code.gs</code>를 붙여넣습니다.</li>
              <li>CONFIG의 TOKEN·SPREADSHEET_ID를 채웁니다.</li>
              <li>배포 → 웹앱 (실행: 나, 액세스: 모든 사용자) 후 /exec URL 복사.</li>
              <li>위 URL·토큰을 입력하고 연결 테스트 → 전체 업로드.</li>
            </ol>
            <button class="btn btn-sm btn-ghost" id="g-guide" data-ui-layout="layout-margin-top-10px-df9281">${icon('file')} 설치 안내 보기</button>
          </div>
          <div class="insight warn">${icon('warning')}<div>웹앱을 <b>모든 사용자</b>로 배포하면 URL과 토큰을 아는 사람이 접근할 수 있습니다. 토큰을 길게 만들고 외부 공유를 피하세요.</div></div>
        </div>
      </div>`;

    const saveCfg = async () => saveSettings({ google: { url: $('#g-url').value.trim(), token: $('#g-token').value.trim() } });
    $('#g-save').onclick = async () => { await saveCfg(); toast('연동 설정을 저장했습니다.', 'success'); };
    $('#g-test').onclick = async () => {
      await saveCfg();
      const box = $('#g-result');
      box.innerHTML = '<span class="small muted">연결 확인 중…</span>';
      try {
        const data = await ping();
        box.innerHTML = `<div class="insight">${icon('check')}<div><b>연결 성공</b> · ${esc(data.spreadsheetTitle || '')} · 시트 ${nf(data.tabCount || 0)}개</div></div>`;
      } catch (err) {
        box.innerHTML = `<div class="insight warn">${icon('warning')}<div>연결 실패: ${esc(err.message)}</div></div>`;
      }
    };
    const runSync = async (fn, label) => {
      await saveCfg();
      const prog = $('#g-progress');
      prog.innerHTML = `<div class="row-between small"><span>${label}</span><span id="g-pct">0%</span></div><div class="progress layout-margin-top-5px-2ed8be"><span id="g-bar" data-ui-layout="layout-width-0--5225e5"></span></div>`;
      try {
        const res = await fn((r, text) => {
          const pct = Math.round(r * 100);
          $('#g-bar').style.width = `${pct}%`;
          $('#g-pct').textContent = `${pct}%`;
          prog.querySelector('.row-between span').textContent = text;
        });
        prog.innerHTML = `<div class="insight">${icon('check')}<div><b>${label} 완료</b><br>${Object.entries(res).map(([k, v]) => `${k}: ${v.pushed ?? v.pulled ?? 0}`).join(' · ')}</div></div>`;
        draw();
      } catch (err) {
        prog.innerHTML = `<div class="insight warn">${icon('warning')}<div>실패: ${esc(err.message)}</div></div>`;
      }
    };
    $('#g-push').onclick = () => runSync(pushAll, '전체 업로드');
    $('#g-pull').onclick = () => runSync(pullAll, '전체 다운로드');
    $('#g-guide').onclick = openGuide;
  }

  function openGuide() {
    openModal({
      title: 'Google Sheets 연동 설치',
      sub: '기존 전체 원장 연동용 관리자 안내',
      body: '<p>새로 설치할 때는 회사 관리자가 보관한 <code>apps-script/Code.gs</code>를 사용하세요. 기존 연결은 이 화면에서 테스트할 수 있습니다.</p><p>일상적인 배차 불러오기는 대시보드의 <b>구글시트 배정 갱신</b>을 사용하세요.</p>',
      foot: '<button class="btn btn-ghost" data-close>닫기</button>',
    });
  }

  /* ---------------- 저장공간 ---------------- */
  async function drawStorage() {
    body.textContent='첨부 사진과 참조 자료를 확인하는 중입니다…';
    const ticket=++storageRequest;
    const active=()=>ticket===storageRequest&&tab==='storage'&&body.isConnected;
    let timer,usage,est;
    try{
      [usage,est]=await Promise.race([
        Promise.all([sharedOnlineMode()?workspaceRpc('tms_photo_totals',{},{timeoutMs:9000}):photoUsage(),db.estimateStorage()]),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('조회 시간 초과')),10000);})
      ]);
      if(!active())return;
      lastStorage=recentStorage={scope:storageScope,usage,est,time:new Date().toLocaleTimeString('ko-KR')};
    }catch{
      if(!active())return;
      body.innerHTML='<p role="status">저장공간을 확인하지 못했습니다.</p><button class="btn" data-storage-retry>다시 확인</button>';
      if(lastStorage){const p=document.createElement('p');p.textContent='마지막 확인 '+lastStorage.time+' · 사진 '+nf(lastStorage.usage.count)+'장 · '+(lastStorage.usage.bytes/1048576).toFixed(1)+'MB'+(lastStorage.est?' · 브라우저 사용량 '+(lastStorage.est.usage/1048576).toFixed(1)+'MB':'');body.append(p);}
      body.querySelector('button').onclick=drawStorage;return;
    }finally{clearTimeout(timer);}
    const s=state.settings;
    body.innerHTML = `
      <div class="grid grid-2">
        <div class="card card-pad">
          <div class="section-head"><h3>브라우저 저장공간</h3></div>
          ${est ? `
            <div class="row-between small"><span>사용량</span><b>${(est.usage / 1048576).toFixed(1)}MB / ${(est.quota / 1048576).toFixed(0)}MB</b></div>
            <div class="progress ${est.ratio > 0.85 ? 'bad' : est.ratio > 0.7 ? 'warn' : ''}" data-ui-layout="layout-margin-top-8px-43a97f"><span data-meter="${Math.max(0,Math.min(100,Math.round(Math.min(100, est.ratio * 100)))) || 0}"></span></div>
            <div class="tiny muted layout-margin-top-6px-301647">${Math.round(est.ratio * 100)}% 사용 중</div>` : '<div class="small muted">브라우저가 저장공간 정보를 제공하지 않습니다.</div>'}
          <div class="divider"></div>
          <div class="row-between small"><span>첨부 사진</span><b>${nf(usage.count)}장 · ${(usage.bytes / 1048576).toFixed(1)}MB</b></div>
          <div class="row layout-margin-top-12px-0ee7f6">
            <button class="btn btn-sm btn-ghost" id="photo-clean">${icon('trash')} 180일 지난 미연결 사진 확인</button>
            <button class="btn btn-sm btn-ghost" id="st-refresh">${icon('refresh')} 새로고침</button>
          </div>
        </div>
        <div class="card card-pad">
          <div class="section-head"><h3>사진 보관 정책</h3></div>
          <div class="form-grid">
            ${field('최대 가로·세로 (px)', `<input class="input" type="number" id="ph-width" min="1" max="4096" required value="${s.photo.maxWidth}">`)}
            ${field('JPEG 품질', `<input class="input" type="number" step="0.01" min="0.4" max="0.95" required id="ph-quality" value="${s.photo.quality}">`)}
            ${field('경고 기준 (%)', `<input class="input" type="number" id="ph-warn" min="1" max="99" required value="${Math.round(s.photo.warnAt * 100)}">`)}
            ${field('첨부 차단 기준 (%)', `<input class="input" type="number" id="ph-block" min="2" max="100" required value="${Math.round(s.photo.blockAt * 100)}">`)}
          </div>
          <div class="row layout-margin-top-12px-0ee7f6"><button class="btn btn-sm btn-primary" id="ph-save">저장</button></div>
          <div class="insight layout-margin-top-12px-0ee7f6">${icon('info')}<div>위 경고·차단 기준은 이 브라우저의 저장공간에 적용됩니다. 회사 전체 파일 용량은 관리자 페이지에서 확인하세요.</div></div>
        </div>
      </div>
      <div class="section">
        <div class="card card-pad">
          <h3>운영 파일 저장소</h3>
          <p>기사 작업·장비 보고 사진과 조직도·교육 첨부파일은 비공개 파일 저장소를 사용합니다. 사진 정리는 기존 원장의 미연결 사고 사진에만 적용됩니다. 비공개 저장소와 안전점검 사진은 유지됩니다.</p>
          <a class="btn btn-ghost" href="#/admin">관리자 페이지 열기</a>
        </div>
      </div>`;
    $('#photo-clean').onclick = async event => {
      const button=event.currentTarget;
      button.disabled=true;
      try{
        if(sharedOnlineMode()){
          await confirmSupabaseSaved({timeoutMs:12000});
          await ensureWorkspaceStores(['photos','incidents','safety']);
        }
        if(!active())return;
        const r=await cleanupPhotos({keepDays:180,confirm:async({count,bytes})=>{
          if(!active())return false;
          const ok=await confirmBox('180일이 지난 미연결 사고 사진 '+nf(count)+'장 ('+(bytes/1048576).toFixed(1)+'MB)을 삭제할까요? 삭제 후 복구할 수 없습니다.',{title:'미연결 사진 정리',ok:'사진 삭제',danger:true});
          return ok&&active();
        }});
        if(r.cancelled)return;
        if(!r.removed)return toast('정리할 미연결 사진이 없습니다.','info');
        if(sharedOnlineMode())await confirmSupabaseSaved({timeoutMs:12000});
        toast('사진 '+nf(r.removed)+'장을 정리했습니다.','success');
        updateStorage();
        if(active())drawStorage();
      }catch(e){toast(e.message||'사진 정리 결과를 확인하지 못했습니다.','warn');}
      finally{button.disabled=false;}
    };
    $('#st-refresh').onclick = () => drawStorage();
    $('#ph-save').onclick = event => {
      for(const input of body.querySelectorAll('input[type="number"]'))if(!input.reportValidity())return;
      const warnAt=$('#ph-warn').valueAsNumber,blockAt=$('#ph-block').valueAsNumber;
      if(warnAt>=blockAt){
        $('#ph-warn').focus();
        return toast('경고 기준은 첨부 차단 기준보다 낮게 입력하세요.','warn');
      }
      return persist(event.currentTarget,{photo:{
        maxWidth:$('#ph-width').valueAsNumber,quality:$('#ph-quality').valueAsNumber,
        warnAt:warnAt/100,blockAt:blockAt/100
      }},'사진 정책을 저장했습니다.');
    };
  }

  /* ---------------- backup ---------------- */
  $('#btn-backup').onclick = async event => {
    const button=event.currentTarget;
    button.disabled=true;
    try{
      if(sharedOnlineMode()){
        await ensureWorkspaceStores(NORMAL_STORES);
        await ensureReferenceHistory(p=>toast('전체 백업용 이력 준비 '+nf(p.loaded)+'건','info',1200));
      }
      if(!button.isConnected)return;
      const payload = await db.exportAll();
      if(!button.isConnected)return;
      downloadJson(payload, `M&M_통합관제_백업_${todayStr()}.json`);
      toast('백업 파일 다운로드를 시작했습니다.', 'success');
    }catch(e){toast(e.message||'백업 자료를 준비하지 못했습니다.','warn');}
    finally{button.disabled=false;}
  };
  $('#btn-restore').onclick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      if (!(await confirmBox('백업 파일로 현재 데이터를 덮어쓸까요?', { title: '데이터 복원', ok: '복원', danger: true }))) return;
      try {
        const text = await readFile(f, 'text');
        const payload = JSON.parse(text);
        if(sharedOnlineMode()){
          await ensureWorkspaceStores(NORMAL_STORES);
          await ensureReferenceHistory();
        }
        await db.importAll(payload, { merge: false });
        await reloadAll();
        toast('복원했습니다. 화면을 새로고침합니다.', 'success');
        setTimeout(() => location.reload(), 700);
      } catch (err) {
        toast(`복원 실패: ${err.message}`, 'error');
      }
    };
    input.click();
  };

  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tab = b.dataset.tab;
    draw();
  });

  draw();
}
