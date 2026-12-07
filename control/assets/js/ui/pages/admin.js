import {sharedOnlineMode} from '../../core/shared-auth.js';
import {supabaseMode,workspaceProfile,workspaceRpc} from '../../core/supabase-session.js';
import { accountName, changeAccount, logout, sharedMode } from '../../core/auth.js';
import { state, seedDemo, clearDemoData, saveSettings } from '../../core/data.js';
import { esc, nf, toast, confirmBox } from '../../core/utils.js';
import { pageHead } from '../components.js';

function mountFileCapacity(grid) {
  const card=document.createElement('section');
  card.className='card card-pad';
  card.innerHTML='<h3>사진·파일 저장 현황</h3><button type="button" class="btn btn-ghost">용량 확인</button> <a href="https://supabase.com/dashboard/org/uvaqcevrfmamokyefiij/usage" target="_blank" rel="noopener">조직 사용량·전송량</a><p role="status"></p><div data-capacity></div>';
  grid.append(card);
  const button=card.querySelector('button'),status=card.querySelector('[role=status]'),details=card.querySelector('[data-capacity]');
  const size=bytes=>bytes<1e9?(bytes/1e6).toLocaleString('ko-KR',{maximumFractionDigits:1})+' MB':(bytes/1e9).toLocaleString('ko-KR',{maximumFractionDigits:2})+' GB';
  button.onclick=async()=>{
    button.disabled=true;status.textContent='파일 용량 집계 중…';
    try{
      const r=await workspaceRpc('mm_file_capacity',{});
      const forecast=r.bytes+r.weekBytes*30/7;
      const level=r.bytes>=85e9?'용량 대책 필요':r.bytes>=70e9||forecast>=70e9?'증가 추세 확인':'점검선 미만';
      status.textContent=level+' · '+new Date(r.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' 기준';
      details.replaceChildren();
      for(const line of [
        '이 프로젝트 파일 '+nf(r.objects)+'개 · '+size(r.bytes)+(r.unknown?' · 크기 미확인 '+nf(r.unknown)+'개':''),
        '현재 남아 있는 신규 파일 용량 · 최근 7일 '+size(r.weekBytes)+' / 최근 30일 '+size(r.monthBytes),
        '최근 7일 속도가 이어질 때 30일 뒤 예상 '+size(forecast)+' · 내부 점검선 70 GB / 85 GB',
        '별도 원장 사진 '+nf(r.ledgerPhotos)+'건 · 조직 전체 요금과 내려받기 사용량은 위 링크에서 확인하세요.'
      ]){const p=document.createElement('p');p.textContent=line;details.append(p);}
    }catch{details.replaceChildren();status.textContent='용량을 조회하지 못했습니다. 다시 시도하거나 조직 사용량을 확인하세요.';}
    finally{button.disabled=false;}
  };
}

export default function renderAdmin(view) {
  if(supabaseMode()){
    const person=workspaceProfile();
    view.innerHTML=`${pageHead('관리자 페이지','개인 계정·직원 권한·공용 원장을 관리합니다.','<button class="btn btn-ghost" id="admin-logout">로그아웃</button>')}<div class="admin-grid"><section class="card card-pad"><h3>직원 계정·권한</h3><p>${esc(person.name)} · 관리자</p><p>관리자 / 경영진 / 배차 담당 / 차량·안전 담당 / 정산 담당으로 구분합니다. 직원별 이메일 초대와 권한 변경·계정 중지를 관리합니다.</p><a class="btn btn-primary" href="./supabase-pilot/staff.html" target="_blank" rel="noopener">직원 계정 관리</a><p class="small muted">계정 관리 화면에서는 개인 관리자 인증을 별도로 확인합니다.</p></section><section class="card card-pad"><h3>운영 원장</h3><p>배차·기사·차량·단가·정산은 Supabase 공용 원장에서 조회합니다. 하단의 ‘자료 기준 · 저장 상태’로 저장 결과를 확인하세요.</p><p>배차 ${nf(state.dispatch.length)}건 · 기사 ${nf(state.drivers.length)}명 · 차량 ${nf(state.equipment.length)}대</p><a class="btn btn-ghost" href="#/settings" data-link>데이터 백업·연동 설정</a></section></div>`;
    if(person.role==='admin')mountFileCapacity(view.querySelector('.admin-grid'));
    view.querySelector('#admin-logout').onclick=logout;return;
  }
  view.innerHTML = `${pageHead('관리자 페이지', '관리자 계정과 운영 자료 설정을 관리합니다.', '<button class="btn btn-ghost" id="admin-logout">로그아웃</button>')}
    <div class="admin-grid">
      <form id="admin-account" class="card card-pad admin-form"><h3>관리자 계정 설정</h3><p class="muted">${sharedMode()?'회사 공용 계정을 변경합니다. 변경 후 모든 직원이 새 계정으로 다시 로그인해야 합니다.':'변경 후 새 계정으로 다시 로그인합니다.'}</p>
        <label for="admin-id">로그인 아이디</label><input class="input" id="admin-id" autocomplete="username" required maxlength="40" value="${esc(accountName())}">
        <label for="admin-current">현재 비밀번호</label><input class="input" id="admin-current" type="password" autocomplete="current-password" required>
        <label for="admin-new">새 비밀번호</label><input class="input" id="admin-new" type="password" autocomplete="new-password" minlength="4" maxlength="128" placeholder="현재 비밀번호 유지 시 비워두세요">
        <label for="admin-confirm">새 비밀번호 확인</label><input class="input" id="admin-confirm" type="password" autocomplete="new-password" maxlength="128">
        <p id="admin-error" class="login-error" role="alert" aria-live="polite"></p><button class="btn btn-primary" type="submit">계정 설정 저장</button>
      </form>
      <div class="stack"><section class="card card-pad"><h3>샘플 자료 관리</h3><p class="muted">가상 기사·차량·배차·상품·사고 자료입니다. 실제 연락처나 운영 원장은 포함하지 않습니다.</p><div class="admin-counts"><span>배차 <b>${nf(state.dispatch.length)}건</b></span><span>기사 <b>${nf(state.drivers.length)}명</b></span><span>차량 <b>${nf(state.equipment.length)}대</b></span></div><div class="row" style="gap:10px;flex-wrap:wrap"><button class="btn btn-ghost" id="admin-seed">샘플 자료 넣기</button><button class="btn btn-ghost" id="admin-clear-sample">샘플 자료 삭제</button></div><p class="small muted">샘플은 자동으로 입력되지 않습니다. 직접 등록·업로드한 자료는 유지됩니다. 같은 샘플을 다시 넣어도 중복 추가하지 않습니다.</p><a class="link" href="#/dashboard" data-link>배차 현황 확인 →</a></section>
      <section class="card card-pad"><h3>사용 환경 안내</h3><p class="muted">${sharedMode()?('회사 공용 계정을 서버에서 확인합니다. 1차에는 모든 메뉴를 함께 사용합니다. 단가·정산의 직원별 권한 분리는 다음 단계입니다. '+(sharedOnlineMode()?'로그인 후 같은 온라인 원장을 사용합니다. 수정은 자동 전송되며 충돌이 생기면 PC의 대기 자료를 보존합니다.':'공용 원장 연결 준비 중입니다.')):'현재는 브라우저별 로그인입니다. 공용 로그인 서버 연결 전에는 계정 변경과 자료가 다른 PC에 공유되지 않습니다.'}</p><a class="btn btn-ghost" href="#/settings" data-link>데이터 백업·연동 설정</a></section></div>
    </div>`;
  view.querySelector('#admin-logout').onclick = logout;
  view.querySelector('#admin-account').onsubmit = async (event) => {
    event.preventDefault();
    const error = view.querySelector('#admin-error'); error.textContent = '';
    const button = event.submitter; button.disabled = true;
    try {
      const password = view.querySelector('#admin-new').value;
      if (password !== view.querySelector('#admin-confirm').value) throw Error('새 비밀번호 확인이 일치하지 않습니다.');
      await changeAccount({ username: view.querySelector('#admin-id').value, currentPassword: view.querySelector('#admin-current').value, password });
      location.hash = '#/dashboard'; logout();
    } catch (e) { error.textContent = e.message; }
    finally { button.disabled = false; }
  };
  view.querySelector('#admin-seed').onclick = async (event) => {
    const button = event.currentTarget; button.disabled = true;
    try { const result = await seedDemo(); await saveSettings({ demo: true }); toast(`샘플 배차 ${nf(result.dispatch)}건을 확인할 수 있습니다.`, 'success'); renderAdmin(view); }
    catch (e) { toast(e.message, 'warn'); }
    finally { button.disabled = false; }
  };
  view.querySelector('#admin-clear-sample').onclick = async () => {
    if (!await confirmBox('샘플 자료만 삭제할까요? 직접 업로드한 자료는 유지됩니다.', { title: '샘플 자료 삭제', ok: '삭제', danger: true })) return;
    try { await clearDemoData(); await saveSettings({ demo: false }); toast('샘플 자료를 삭제했습니다.', 'success'); renderAdmin(view); }
    catch (e) { toast(e.message, 'warn'); }
  };
}
