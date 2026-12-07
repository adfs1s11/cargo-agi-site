import {esc, loadWorkbookLibrary, openModal} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';

const headers = ['배차 도착지', '전시장 이름', '담당자 이름', '문자 수신 휴대폰'];
const destinationKey = value => value.trim().replace(/\s+/g, ' ').toLowerCase();

export function planZeekrContacts(book, existing) {
  const sheet = book.Sheets['지커 전시장'];
  if (!sheet || headers.some((label, i) => sheet['ABCD'[i] + '1']?.v !== label))
    throw Error('표준 양식의 ‘지커 전시장’ 시트와 첫 행의 열 제목을 확인해 주세요.');
  const rowNumbers = new Set();
  for (const [address, cell] of Object.entries(sheet)) {
    const position = /^([A-Z]+)(\d+)$/.exec(address);
    if (!position || (!cell.f && String(cell.v ?? '').trim() === '')) continue;
    if (!/^[A-D]$/.test(position[1])) throw Error(address + ' · 네 개의 표준 열에만 입력해 주세요.');
    if (cell.f) throw Error(address + ' · 수식 대신 값을 입력해 주세요.');
    if (+position[2] > 1) rowNumbers.add(+position[2]);
  }
  if (!rowNumbers.size) throw Error('입력된 전시장이 없습니다. 두 번째 행부터 작성해 주세요.');
  const registered = new Map(existing.map(c => [destinationKey(c.destination), c]));
  const seen = new Map();
  return [...rowNumbers].sort((a,b) => a-b).map(row => {
    const [destination, showroom, manager, number] = [...'ABCD'].map(c => String(sheet[c+row]?.v ?? '').trim());
    const phone = number.replace(/[- ()]/g, '');
    const key = destinationKey(destination);
    if (!destination || !showroom || !manager || !/^01[016789]\d{7,8}$/.test(phone))
      throw Error(row + '행 · 도착지, 전시장, 담당자, 0으로 시작하는 휴대폰 번호를 모두 확인해 주세요.');
    if (destination.length > 250 || showroom.length > 120 || manager.length > 100)
      throw Error(row + '행 · 도착지(250자), 전시장(120자), 담당자(100자) 길이를 확인해 주세요.');
    if (seen.has(key)) throw Error(row + '행 · ' + seen.get(key) + '행과 도착지가 같습니다. 한 곳당 한 명을 입력해 주세요.');
    seen.set(key, row);
    const before = registered.get(key);
    const contact = {destination, showroom, manager, phone, active: before?.active ?? true, revision: before?.revision ?? 0};
    const same = before && before.showroom === showroom && before.manager === manager && before.phone === phone;
    return {row, contact, before, status: before ? (same ? '동일' : '변경') : '신규'};
  });
}

export function openZeekrContactImport(refresh) {
  let changes = [], saving = false, wrote = false;
  openModal({
    title: '지커 전시장 담당자 엑셀 등록', size: 'wide',
    body: '<p>도착지마다 담당자 한 명을 등록합니다. 신규 수신처는 문자 안내가 켜지며, 기존 수신처는 현재 안내 설정을 유지합니다.</p><p><a class="btn" href="./templates/zeekr-showroom-contacts.xlsx" download>고객 전달용 표준 양식 다운로드</a></p><label>회신받은 엑셀 파일 <input type="file" accept=".xlsx"></label><p role="status"></p><div data-preview></div>',
    foot: '<button class="btn" data-close>닫기</button> <button class="btn btn-primary" data-apply disabled>확인 후 담당자 저장</button>',
    canDismiss: () => !saving,
    onClose: () => { if (wrote) refresh(); },
    onMount(el) {
      const input = el.querySelector('input'), status = el.querySelector('[role="status"]');
      const preview = el.querySelector('[data-preview]'), apply = el.querySelector('[data-apply]');
      input.onchange = async () => {
        const file = input.files[0];
        changes = []; apply.disabled = true; preview.replaceChildren(); status.textContent = '';
        if (!file) return;
        input.disabled = true; status.textContent = '등록된 담당자와 대조하고 있습니다.';
        try {
          const [xlsx, bytes, existing] = await Promise.all([loadWorkbookLibrary(), file.arrayBuffer(), workspaceRpc('mm_showroom_contacts', {p_brand:'ZEEKR'})]);
          const plan = planZeekrContacts(xlsx.read(bytes, {type:'array'}), existing);
          changes = plan.filter(r => r.status !== '동일');
          status.textContent = ['신규','변경','동일'].map(k => k+' '+plan.filter(r=>r.status===k).length+'건').join(' · ');
          preview.innerHTML = '<div class="table-scroll"><table class="data"><thead><tr><th>구분</th><th>배차 도착지</th><th>전시장</th><th>기존 담당자 · 끝번호</th><th>등록 담당자 · 끝번호</th></tr></thead><tbody>' +
            plan.map(({status,contact:c,before}) => '<tr>'+[status,c.destination,c.showroom,before ? before.manager+' · '+before.phone.slice(-4) : '—',c.manager+' · '+c.phone.slice(-4)].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
          apply.disabled = !changes.length;
        } catch (error) { status.textContent = error.message; }
        finally { input.disabled = false; }
      };
      apply.onclick = async () => {
        if (saving || apply.disabled || !changes.length) return;
        saving = true; apply.disabled = true; input.disabled = true;
        let count = 0;
        try {
          for (const {row,contact} of changes) {
            status.textContent = row+'행 저장 중 · '+count+' / '+changes.length+'건 완료';
            await workspaceRpc('mm_showroom_contacts', {p_brand:'ZEEKR',p_contact:contact});
            count++; wrote = true;
          }
          status.textContent = '담당자 '+count+'건을 저장했습니다.';
        } catch (error) {
          status.textContent = '저장 확인 '+count+'건 · '+changes[count].row+'행에서 중단했습니다. '+error.message+' 같은 파일을 다시 선택하면 현재 등록값과 대조합니다.';
          wrote = true;
        } finally { saving = false; changes = []; input.disabled = false; input.value = ''; }
      };
    },
  });
}
