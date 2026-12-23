import {dispatchEditor,editOperational} from './dispatch-edit.js';
import {directoryOrder} from '../../core/directory-sort.js';
import {matchMany} from '../../core/multi-search.js';
import {openProductUpload} from '../product-upload.js';
import {uploadHeaders,exportProduct} from '../../core/product-upload.js';
import {productFamily,representativeRows,displayProduct} from '../../core/product-family.js';
import {SPEC_FIELDS,rangeLabel,specComplete} from '../../core/product-spec-model.js';
import {openProductSpecUpdate,specDetails,sourceLinks} from '../product-spec-ui.js';
import {ensureWorkspaceStores,ensureReferenceHistory,confirmSupabaseSaved} from '../../core/supabase-cloud.js';
import {supabaseMode,workspaceProfile} from '../../core/supabase-session.js';
import {analyzeProductHistory} from '../../core/product-history.js';
import {saveProductsFromHistory} from '../../core/product-history-store.js';
import {flushShared} from '../../core/cloud.js';
import {
  $, esc, icon, nf, num, openModal, confirmBox, toast, exportXlsx, debounce, todayStr, addDays, shortDate,
} from '../../core/utils.js';
import { state, saveProduct, deleteProduct, markProductsUpdated, staleProducts } from '../../core/data.js';
import { pageHead, searchInput, kpi, banner, field, sectionHead } from '../components.js';

const BRAND_SITES = {
  테슬라: 'https://www.tesla.com/ko_kr',
  '메르세데스-벤츠': 'https://www.mercedes-benz.co.kr/',
  BMW: 'https://www.bmw.co.kr/ko/all-models.html',
  볼보: 'https://www.volvocars.com/kr/',
  BYD: 'https://www.byd.com/kr',
  아우디: 'https://www.audi.co.kr/',
  포르쉐: 'https://www.porsche.com/korea/',
  쉐보레: 'https://www.chevrolet.co.kr/',
  KG모빌리티: 'https://www.kg-mobility.com/',
  혼다: 'https://www.hondakorea.co.kr/',
  폴스타: 'https://www.polestar.com/kr/',
  지커: 'https://www.zeekr.com/kr',
};

const comparisonFields = [
  ['weightKg', '공차중량', 'kg'],
  ['widthMm', '차체 전폭', 'mm'],
  ['heightMm', '전고', 'mm'],
  ['lengthMm', '전장', 'mm'],
  ['wheelbaseMm', '축거', 'mm'],
  ['widthFoldedMm', '미러 접은 폭', 'mm'],
  ['widthWithMirrorsMm', '미러 펼친 폭', 'mm'],
];

function compareProducts(vehicles) {
  const headers = vehicles.map(p => `<th scope="col"><small>${esc(p.brand)}</small><strong>${esc(p.model)}</strong><small>${esc(p.trim || '세부 출고명')}</small></th>`).join('');
  const rows = comparisonFields.map(([key, label, unit]) => {
    const cells = vehicles.map(p => {
      const value = rangeLabel(p, key);
      const formatted = value.replace(/\d+(?:\.\d+)?/g, n => nf(n));
      return `<td class="${value === '미확인' ? 'muted' : 'num'}">${esc(formatted)}</td>`;
    }).join('');
    return `<tr><th scope="row">${label} <small>${unit}</small></th>${cells}</tr>`;
  }).join('');
  openModal({
    title: `상품차량 제원 비교 · ${nf(vehicles.length)}개`,
    sub: '차체 전폭은 미러를 제외한 폭입니다. 범위로 표시한 수치는 연식·트림에 따라 달라집니다.',
    size: 'xwide',
    body: `<div class="product-compare-scroll" tabindex="0" role="region" aria-label="선택한 차량 제원 비교표"><table class="data product-compare-table" aria-label="상품차량별 중량과 크기"><thead><tr><th scope="col">비교 항목</th>${headers}</tr></thead><tbody>${rows}</tbody></table></div>`,
    foot: '<button class="btn btn-primary" data-close>차량 목록으로</button>',
  });
}

export default function renderProducts(view) {
  const products=state.products.map(displayProduct);
  const selected = new Map();
  const fullAccess=!supabaseMode()||workspaceProfile()?.role==='admin';
  const ui = { q: '', brand: '', staleOnly: false,mode:'representatives' };let shownProducts=[];
  const stale = fullAccess?staleProducts(31).filter(p=>p.recordType!=='representative'):[];

  view.innerHTML = `
    ${pageHead('상품차량', '대표 모델 제원과 세부 출고명·운송 이력을 함께 관리합니다.', `
      <button class="btn btn-primary" id="btn-specs">공식 제원·대표 모델 반영</button><button class="btn btn-primary" id="btn-history">배차 이력에서 추출·검토</button><button class="btn btn-ghost" id="btn-import">${icon('upload')} 상품차량 파일 업로드</button>
      <button class="btn btn-ghost" id="btn-export">${icon('download')} 내보내기</button>
      <button class="btn btn-primary" id="btn-add">${icon('plus')} 모델 추가</button>`)}
    ${fullAccess?'<p class="small muted">기존 차량을 수정할 때는 ‘내보내기’로 받은 양식의 등록ID와 등록구분을 유지해 주세요. 같은 이름의 대표 모델과 세부 출고명을 구분하는 데 사용합니다.</p>':''}
    <div class="grid grid-4 layout-margin-bottom-14px-42a6ce">
      ${kpi({ label: '대표 모델', value: nf(representativeRows(products).length), unit: '개', iconName: 'car', foot: `세부 출고명 ${nf(products.filter(p=>p.recordType!=='representative').length)}개 보존` })}
      ${kpi({ label: '주요 제원 확인', value: nf(representativeRows(products).filter(specComplete).length), unit: '개', iconName: 'refresh', tone: stale.length ? 'warn' : 'good', foot:'중량·전장·차체폭·전고 참고값' })}
      ${kpi({ label: '등급 검토 후보', value: nf(products.filter(p=>p.historyEvidence?.segment?.candidate).length), unit:'개', iconName:'chart', foot:'5대 적재 장비 · 월별 회전 기준' })}
      ${kpi({ label: '최근 최신화', value: !fullAccess?'—':products.length ? shortDate([...products].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0].updatedAt) : '-', iconName: 'calendar', foot: '가장 최근 갱신일' })}
    </div>
    ${stale.length ? banner(`<b>${stale.length}개 모델</b>의 시세 확인일이 없거나 31일 이상 지났습니다. 브랜드 공식 사이트·딜러 시세를 확인하고 최신화하세요.<br><span class="tiny">정적 웹앱은 브랜드 사이트의 자동 수집이 차단(CORS·이용약관)되어 있어, 확인 후 일괄 반영하는 방식이 안전합니다.</span>`, 'warn', `<button class="btn btn-sm btn-ghost" id="btn-monthly" data-ui-layout="layout-margin-left-auto-ca6fc0">${icon('refresh')} 월간 최신화</button>`) : ''}
    <div class="toolbar layout-margin-bottom-12px-b56987">
      ${searchInput('f-q', '브랜드·대표 모델·세부 출고명 검색')}
      <select class="select select-sm" id="f-mode" aria-label="상품차량 보기"><option value="representatives">대표 모델·제원</option><option value="details">세부 출고명 원본</option><option value="held">모델명 확인 필요</option></select><select class="select select-sm" id="f-brand"><option value="">전체 브랜드</option>${[...new Set([...products.map(p=>p.brand),...representativeRows(products).map(p=>p.brand)])].sort().map((b) => `<option>${esc(b)}</option>`).join('')}</select>
      <label class="check"><input type="checkbox" id="f-stale"> 중량·크기 미확인만</label>
      <div data-ui-layout="layout-flex-1-83725d"></div>
      <span class="small muted" id="cnt"></span>
    </div>
    <div class="toolbar product-compare-toolbar">
      <button type="button" class="btn btn-primary" id="compare-products" disabled>선택 차량 비교</button>
      <span id="compare-count" role="status">목록에서 비교할 차량을 선택하세요.</span>
      <button type="button" class="btn btn-sm btn-ghost" id="clear-comparison" hidden>선택 해제</button>
    </div>
    <div class="table-wrap">
      <div class="table-scroll">
        <table class="data">
          <thead><tr><th scope="col">비교 선택</th><th>브랜드</th><th>모델 / 트림</th><th>공차중량 kg</th><th>전장 × 차체폭 × 전고 mm</th><th>미러·출처</th><th>등록 구분</th><th>세부 출고명</th><th>제원 확인</th><th data-ui-layout="layout-width-44px-d1caea"></th></tr></thead>
          <tbody id="tbody"></tbody>
        </table>
      </div>
    </div>
    <div class="section">
      <div class="section-head"><h3>브랜드 공식 사이트</h3><span class="hint">월 1회 확인용</span></div>
      <div class="row layout-gap-6px-3f0497">
        ${Object.entries(BRAND_SITES).map(([b, url]) => `<a class="btn btn-sm btn-ghost" href="${url}" target="_blank" rel="noopener">${icon('external')} ${esc(b)}</a>`).join('')}
      </div>
    </div>
  `;

  function updateComparison() {
    $('#compare-products').disabled = !selected.size;
    $('#clear-comparison').hidden = !selected.size;
    $('#compare-count').textContent = selected.size ? `비교할 차량 ${nf(selected.size)}개 선택` : '목록에서 비교할 차량을 선택하세요.';
  }

  $('#compare-products').onclick = () => compareProducts([...selected.values()]);
  $('#clear-comparison').onclick = () => {
    selected.clear();
    renderRows();
    updateComparison();
  };
  $('#tbody').addEventListener('change', event => {
    const checkbox = event.target.closest('[data-compare]');
    if (!checkbox) return;
    const id = checkbox.closest('tr').dataset.id;
    const product = shownProducts.find(p => p.id === id);
    if (!product) return;
    if (checkbox.checked) selected.set(id, product);
    else selected.delete(id);
    updateComparison();
  });

  const renderRows = () => {
    const q = ui.q.trim().toLowerCase();
    let rows = (ui.mode==='representatives'?representativeRows(products):products.filter(p=>p.recordType!=='representative'&&(ui.mode!=='held'||productFamily(p).held))).filter((p) => (!ui.brand || p.brand === ui.brand) && (!ui.staleOnly || !specComplete(p)));
    if (q) rows = rows.filter((p) => matchMany(`${p.brand} ${p.model} ${p.trim} ${p.dealer} ${p.note} ${(p.sourceMembers||[]).map(m=>m.model).join(" ")}`.toLowerCase(), q));
    rows=directoryOrder(rows,p=>p.brand,p=>p.model);
    shownProducts=rows;$('#cnt').textContent = `${rows.length}개 · ${ui.mode==='representatives'?'대표 모델':ui.mode==='held'?'모델명 확인 대상':'세부 출고명 원본'}`;
    const tbody = $('#tbody');
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="10"><div class="empty"><div class="icon">${icon('car')}</div><h4>등록된 상품차량이 없습니다</h4><p>브랜드·모델·시세를 등록하면 가배차에서 차종 적합성과 브랜드 이력을 반영합니다.</p><button class="btn btn-primary" id="empty-add">${icon('plus')} 모델 추가</button></div></td></tr>`;
      $('#empty-add')?.addEventListener('click', () => openEditor());
      return;
    }
    tbody.innerHTML = rows.map((p) => {
      const isStale = !p.updatedAt || p.updatedAt < addDays(todayStr(), -31);
      return `<tr class="clickable" data-id="${esc(p.id)}">
        <td class="product-compare-choice"><label><input type="checkbox" data-compare aria-label="${esc([p.brand,p.model,p.trim].filter(Boolean).join(' '))} 비교 선택" ${selected.has(p.id)?'checked':''}></label></td>
        <td><div class="t-title">${esc(p.brand)}</div>${BRAND_SITES[p.brand] ? `<a href="${BRAND_SITES[p.brand]}" target="_blank" rel="noopener" class="tiny link">공식 사이트 ↗</a>` : ''}</td>
        <td><button class="row-detail" type="button" title="차종 정보 열기">${esc(p.model)}</button><div class="tiny muted">${esc(p.trim || '-')}</div></td>
        <td class="num">${esc(rangeLabel(p,'weightKg'))}</td><td>${esc([rangeLabel(p,'lengthMm'),rangeLabel(p,'widthMm'),rangeLabel(p,'heightMm')].join(' × '))}<div class="tiny muted">${p.specStatus==='reference'?'공식 대표 검토 범위 · 실제 차량 대조':p.specStatus==='partial'?'일부 제원 확인 필요':!fullAccess&&specComplete(p)?'등록된 주요 제원':'제원·출처 확인 필요'}</div></td><td class="small">접음 ${esc(rangeLabel(p,'widthFoldedMm'))}<br>펼침 ${esc(rangeLabel(p,'widthWithMirrorsMm'))}<br>${sourceLinks(p.specSources||[])}<div class="tiny muted">${esc(p.specVerifiedAt||'')}</div></td>
        <td class="small">${p.recordType==='representative'?(p.registered?'공통 대표 모델':'대표 연결 전'):'세부 출고명'}</td>
        <td><span class="tag">${esc(p.sourceMembers?.length??'원본')}</span></td>
        <td><span class="badge ${isStale ? 'amber' : 'gray'}">${esc(p.specVerifiedAt||(fullAccess?'미확인':specComplete(p)?'주요 제원 등록':'일부 미입력'))}</span>${!specComplete(p) ? '<div class="tiny layout-color-a86a10-762960">제원 확인 필요</div>' : ''}</td>
        <td><button class="icon-btn" aria-label="상품차량 수정" data-edit="${esc(p.id)}">${icon('edit')}</button></td>
      </tr>`;
    }).join('');
    tbody.querySelectorAll('tr[data-id]').forEach((tr) => tr.onclick = (ev) => {
      if (ev.target.closest('[data-edit], a, .product-compare-choice')) return;
      const p = shownProducts.find((x) => x.id === tr.dataset.id);
      if (p) openEditor(p);
    });
    tbody.querySelectorAll('[data-edit]').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); const p = shownProducts.find((x) => x.id === b.dataset.edit); if (p) openEditor(p); });
  };

  function evidenceHtml(e){if(!e)return '<p class="small muted">배차 이력 추출 후 브랜드·차종별 적재 근거를 확인할 수 있습니다.</p>';return `<div class="insight layout-margin-bottom-12px-b56987"><div><b>운송 이력 · 세그먼트 검토</b><p><strong>${e.segment?.candidate?`${esc(e.segment.candidate.grade)}등급 후보 · ${esc(e.segment.candidate.month)} · ${esc(e.segment.candidate.structure)}`:'적재 등급 근거 확인 필요'}</strong></p><p>${esc(e.firstDate)} ~ ${esc(e.lastDate)} · ${nf(e.units)}대 · 기록상 ${nf(e.knownTrips)}회전</p><p>5대 적재 장비 확인 ${nf(e.eligibleTrips)}회전 / 혼적·다중 상차·VIN 중복 ${nf(e.mixedTrips)}회전 / 과거 적재 한도·장비 구조 미확인 ${nf(e.unverifiedCapacityTrips)}회전</p><p>월별·장비 구조별 최소 10회전 기준: 평균 5대 → A / 4대 적재 월 10회 → B / 3대 → C / 2대 → D / 1대 → E. 복수 등급 조건 충족 시 적재 대수가 작은 등급을 우선 검토합니다.</p><p>적재 등급은 검토 후보입니다. 물량 부족·중량·규격·혼적 등 원인을 확인한 후 향후 장비 매칭 기준으로 확정할 수 있습니다.</p>${e.months?.length?`<table class="data"><thead><tr><th>월 / 장비 구조</th><th>회전</th><th>평균 적재</th><th>1/2/3/4/5대 회전 수</th></tr></thead><tbody>${e.months.map(m=>`<tr><td>${esc(m.month)} · ${esc(m.structure)}</td><td>${nf(m.trips)}</td><td>${(m.totalUnits/m.trips).toFixed(2)}대</td><td>${[1,2,3,4,5].map(n=>m.loads[n]||0).join(' / ')}</td></tr>`).join('')}</tbody></table>`:'<p>확정 당시 5대 적재 한도가 기록된 같은 차종 단독 편성이 필요합니다. 현재 차량 제원으로 과거 한도를 추정하지 않습니다.</p>'}</div></div>`;}
  async function openHistory(){try{if(supabaseMode()){toast('운송 이력은 요청한 경우에만 준비합니다.','info');await ensureWorkspaceStores(['drivers','equipment','dispatch','assignments','meta']);await ensureReferenceHistory();}}catch(error){toast(error.message,'error');return;}const analysis=analyzeProductHistory(state);openModal({title:'업로드된 배차 이력에서 상품차량 추출',sub:'운영 배차 + 참고 이력 · 동일 날짜·VIN·구간 중복 제외',size:'wide',body:`<p class="small layout-margin-bottom-12px-b56987">${nf(analysis.models.length)}개 브랜드·차종 조합을 확인했습니다. 차종·브랜드 원문을 보존하고, 기존 시세·판매처·수동 제원은 유지합니다. 기존 상품차량에 같은 브랜드·모델이 여러 개면 자동 반영을 보류합니다. 원본 배차와 마감 자료는 변경하지 않습니다.</p><p class="small muted">확정 시 실제 5대 적재 한도와 장비 구조가 기록된 단독 차종 편성으로 월별 등급을 검토합니다. A는 월 10회전 이상 평균 5대, B·C·D·E는 각각 4·3·2·1대 적재가 월 10회 이상인 후보입니다. 후보는 배차 엔진의 자동 제한에 사용되지 않습니다.</p><div class="scroll-x layout-max-height-460px-f283a0"><table class="data"><thead><tr><th>브랜드</th><th>차종</th><th>운송</th><th>5대 장비 확인 회전</th><th>검토 등급</th></tr></thead><tbody>${analysis.models.map(p=>`<tr><td>${esc(p.brand)}</td><td>${esc(p.model)}</td><td>${nf(p.units)}대</td><td>${nf(p.eligibleTrips)}</td><td>${p.segment.candidate?esc(p.segment.candidate.grade)+' 후보':'근거 확인 필요'}</td></tr>`).join('')}</tbody></table></div><p class="small muted layout-margin-top-10px-df9281">식별 상충·누락 보류 ${nf(analysis.held)}건 · 기타 브랜드는 원본 거래처·브랜드 확인이 필요합니다.</p>`,foot:'<button class="btn btn-ghost" data-close>닫기</button><button class="btn btn-primary" id="history-save">상품차량에 반영</button>',onMount(el,close){el.querySelector('#history-save').onclick=async e=>{e.target.disabled=true;try{const result=await saveProductsFromHistory(analysis);await flushShared();close();toast(`신규 ${result.inserted}개 · 이력 갱신 ${result.updated}개 · 중복 모델 보류 ${result.held.length}개`,'success');renderProducts(view);}catch(error){e.target.disabled=false;toast(error.message,'error');}};}});}
  $('#btn-history').onclick=openHistory;$('#btn-specs').onclick=()=>openProductSpecUpdate(()=>renderProducts(view));$('#f-mode').onchange=e=>{ui.mode=e.target.value;renderRows();};

  function openEditor(p = null) {
    if(dispatchEditor())return editOperational('products',p);
    const d = p || { brand: '', model: '', trim: '', price: '', dealer: '', region: '전국', sourceUrl: '', updatedAt: todayStr(), note: '' };
    openModal({
      title: p ? '모델 수정' : '모델 추가',
      sub:'대표 제원은 확인한 공식 자료의 참고 범위입니다. 출고 연식·트림·미러 상태를 실제 차량과 대조하세요.',
      size: 'wide',
      body: `${specDetails(d)}${d.representativeModel?'<p>대표 모델 · '+esc(d.representativeModel)+'</p>':''}${d.uploadReview?'<details><summary>파일에서 반영한 검토 참고값</summary>'+Object.entries(d.uploadReview).map(([k,v])=>'<p>'+esc(k)+' · '+esc(v)+'</p>').join('')+'</details>':''}${p?.sourceMembers?.length?'<details data-ui-layout="layout-margin-12px-0-0e001e"><summary>원본 세부 출고명 '+p.sourceMembers.length+'개</summary>'+p.sourceMembers.map(m=>'<p>'+esc(m.brand)+' / '+esc(m.model)+' / '+esc(m.trim||'')+'</p>').join('')+'</details>':''}${evidenceHtml(p?.historyEvidence)}<div class="form-grid">
        ${field('브랜드', `<input class="input" id="p-brand" ${d.recordType==='representative'?'readonly':''} list="brand-list" value="${esc(d.brand)}" placeholder="테슬라"><datalist id="brand-list">${Object.keys(BRAND_SITES).map((b) => `<option value="${esc(b)}">`).join('')}</datalist>`, { req: true })}
        ${field('모델', `<input class="input" id="p-model" ${d.recordType==='representative'?'readonly':''} value="${esc(d.model)}" placeholder="Model Y">`, { req: true })}
        ${field('상품차량 분류', `<input class="input" id="p-class" value="${esc(d.cargoClass || '')}" placeholder="세단 / SUV / 대형SUV 등">`)}
        ${field('필요 장비 유형', `<input class="input" id="p-required-eq" value="${esc(d.requiredEquipment || '')}" placeholder="미입력은 제한 없음, 예: 세이프티로더">`)}
        ${field('최소 숙련도 (1~5)', `<input class="input" type="number" min="1" max="5" id="p-min-skill" value="${esc(d.minSkill || 1)}">`)}
        ${field('상품차량 중량 (kg)', `<input class="input" type="number" min="0" id="p-weightkg" value="${esc(d.weightKg ?? '')}">`)}
        ${SPEC_FIELDS.filter(k=>k!=='weightKg').map(k=>field(({lengthMm:'전장 (mm)',widthMm:'차체 전폭 · 미러 제외 (mm)',heightMm:'전고 (mm)',widthFoldedMm:'미러 접은 전체 폭 (mm)',widthWithMirrorsMm:'미러 펼친 전체 폭 (mm)',wheelbaseMm:'축거 (mm)'})[k],`<input class="input" type="number" min="0" id="p-${k}" value="${esc(d[k]??'')}">`)).join('')}<label class="field full check"><input type="checkbox" id="p-spec-lock" ${d.specLock?'checked':''}>수동 제원 우선 · 공식 자료 일괄 갱신 시 유지</label>${field('트림', `<input class="input" id="p-trim" value="${esc(d.trim)}" placeholder="Long Range AWD">`)}
        ${field('시세 (만원)', `<input class="input" type="number" id="p-price" value="${d.price==null?'':num(d.price)}" placeholder="5599">`)}
        ${field('판매처', `<input class="input" id="p-dealer" value="${esc(d.dealer)}" placeholder="테슬라 코리아">`)}
        ${field('지역', `<input class="input" id="p-region" value="${esc(d.region)}" placeholder="전국 / 서울 / 경기">`)}
        ${field('출처 URL', `<input class="input" id="p-url" value="${esc(d.sourceUrl)}" placeholder="https://...">`, { full: true })}
        ${field('최신화일', `<input class="input" type="date" id="p-updated" value="${esc(d.updatedAt || todayStr())}">`)}
        ${field('메모', `<input class="input" id="p-note" value="${esc(d.note)}" placeholder="프로모션, 옵션 등">`)}
      </div><p id="p-save-status" role="status"></p>`,
      foot: `${p&&p.registered!==false ? '<button class="btn btn-danger" id="p-del" data-ui-layout="layout-margin-right-auto-b01451">삭제</button>' : ''}<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="p-save">저장</button>`,
      onMount(el, close) {
        let applied=false;el.querySelector('#p-save').onclick = async () => {const button=el.querySelector('#p-save'),status=el.querySelector('#p-save-status');if(button.disabled)return;button.disabled=true;try{if(!applied){if(supabaseMode())await confirmSupabaseSaved();
          const brand = el.querySelector('#p-brand').value.trim();
          const model = el.querySelector('#p-model').value.trim();
          if (!brand || !model) throw Error('브랜드와 모델명을 입력하세요.');
          await saveProduct({
            ...(p || {}), brand, model,...Object.fromEntries(SPEC_FIELDS.filter(k=>k!=='weightKg').map(k=>[k,num(el.querySelector('#p-'+k).value)])),specLock:el.querySelector('#p-spec-lock').checked,
            cargoClass: el.querySelector('#p-class').value.trim(), requiredEquipment: el.querySelector('#p-required-eq').value.trim(), minSkill: num(el.querySelector('#p-min-skill').value), weightKg: Math.max(0,num(el.querySelector('#p-weightkg').value)),
            trim:d.recordType==='representative'?'':el.querySelector('#p-trim').value.trim(),
            price: el.querySelector('#p-price').value,
            dealer: el.querySelector('#p-dealer').value.trim(),
            region: el.querySelector('#p-region').value.trim(),
            sourceUrl: el.querySelector('#p-url').value.trim(),
            updatedAt: el.querySelector('#p-updated').value,
            note: el.querySelector('#p-note').value.trim(),
          });
          applied=true;for(const field of el.querySelectorAll('input'))field.disabled=true;}status.textContent='서버 저장 확인 중…';if(supabaseMode())await confirmSupabaseSaved();close();toast('상품차량 제원의 서버 저장을 확인했습니다.','success');renderProducts(view);}catch(error){status.textContent=error.message;button.textContent=applied?'서버 저장 다시 확인':'저장';}finally{button.disabled=false;}
        };
        if (p&&p.registered!==false) el.querySelector('#p-del').onclick = async () => {
          if (!(await confirmBox(`${p.brand} ${p.model}을(를) 삭제할까요?`, { title: '모델 삭제', ok: '삭제', danger: true }))) return;
          await deleteProduct(p.id);
          close();
          toast('삭제했습니다.', 'success');
          renderProducts(view);
        };
      },
    });
  }

  function openMonthly() {
    const list = staleProducts(31);
    const checked = new Set(list.map((p) => p.id));
    openModal({
      title: '월간 시세 최신화',
      sub: `확인 후 최신화한 모델을 체크하세요. (${todayStr()})`,
      size: 'wide',
      body: `
        <div class="insight layout-margin-bottom-12px-b56987">${icon('info')}<div>브랜드 공식 사이트에서 가격·프로모션을 확인한 뒤, 실제로 확인한 모델만 체크하면 됩니다. 가격이 바뀐 모델은 <b>수정</b>에서 값을 갱신하세요.</div></div>
        <div class="stack layout-gap-6px-e40230">
          ${list.map((p) => `<label class="file-card layout-cursor-pointer-9463ff">
            <input type="checkbox" data-id="${esc(p.id)}" checked data-ui-layout="layout-width-15px-deaf22">
            <span class="meta"><strong>${esc(p.brand)} ${esc(p.model)} ${esc(p.trim || '')}</strong><small>${nf(p.price)}만원 · ${p.recordType==='representative'?(p.registered?'공통 대표 모델':'대표 연결 전'):'세부 출고명'} · 마지막 ${esc(p.updatedAt || '-')}</small></span>
            ${BRAND_SITES[p.brand] ? `<a class="btn btn-xs btn-ghost" href="${BRAND_SITES[p.brand]}" target="_blank" rel="noopener">${icon('external')} 확인</a>` : ''}
          </label>`).join('') || '<div class="muted small">최신화할 모델이 없습니다.</div>'}
        </div>`,
      foot: `<button class="btn btn-ghost" data-close>닫기</button><button class="btn btn-primary" id="mo-ok">${icon('check')} 선택 최신화</button>`,
      onMount(el, close) {
        el.querySelectorAll('[data-id]').forEach((cb) => cb.onchange = () => { cb.checked ? checked.add(cb.dataset.id) : checked.delete(cb.dataset.id); });
        el.querySelector('#mo-ok').onclick = async () => {
          const n = await markProductsUpdated([...checked], todayStr());
          close();
          toast(`${n}개 모델을 최신화 처리했습니다.`, 'success');
          renderProducts(view);
        };
      },
    });
  }

  if(dispatchEditor())$('#btn-add').hidden=true;
  $('#btn-add').onclick = () => openEditor();
  $('#btn-monthly')?.addEventListener('click', openMonthly);
  $('#btn-import').disabled=!fullAccess;
  $('#btn-import').title=fullAccess?'상품차량 원장에 반영':'전체 항목 파일 대조·반영은 관리자 계정에서 가능합니다.';
  $('#btn-import').onclick = () => {if(fullAccess)openProductUpload(()=>renderProducts(view));};
  $('#btn-export').onclick = () => {
    const rows = [uploadHeaders,...products.map(exportProduct)];
    exportXlsx({ 상품차량: rows }, 'M&M_상품차량.xlsx');
  };
  $('#f-q').addEventListener('input', debounce((e) => { ui.q = e.target.value; renderRows(); }, 180));
  $('#f-brand').addEventListener('change', (e) => { ui.brand = e.target.value; renderRows(); });
  $('#f-stale').addEventListener('change', (e) => { ui.staleOnly = e.target.checked; renderRows(); });
  renderRows();
}
