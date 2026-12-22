import {state} from '../../core/data.js';
import {issueDriverAccount,workspaceRpc} from '../../core/supabase-session.js';
import {accountPreview} from '../../core/driver-account-preview.js';
import {esc,openModal,toast} from '../../core/utils.js';
async function currentBatch(){
 const [scope,records]=await Promise.all([workspaceRpc('mm_driver_recent_batch',{},{timeoutMs:30000}),workspaceRpc('tms_driver_admin',{p_action:'list',p_payload:{}})]);
 if(!scope?.dates||!Array.isArray(records?.access))throw Error('운행 또는 계정 조회에 실패했습니다.');
 // Run all identity and equipment checks against the complete directory.
 const rows=accountPreview(state.drivers,state.equipment,records.access).filter(r=>Object.hasOwn(scope.dates,r.driverId));
 return {scope,rows};
}
let opening=false;
export async function openDriverAccountBatch(_records,reload){
 if(opening)return;
 opening=true;
 let data;
 try{toast('최근 3개월 운행 이력 확인 중…');data=await currentBatch();}
 catch(e){toast('발급 대상 확인 실패 · '+e.message);return;}
 finally{opening=false;}
 const {rows,scope}=data,eligible=rows.filter(r=>r.eligible);
 openModal({title:'휴대폰 번호 기사 계정 일괄 발급',size:'wide',body:`<p><strong>최근 3개월 운행 ${rows.length}명</strong> · ${esc(scope.from)} ~ ${esc(scope.to)} (한국시간)<br>유효 배차 또는 운송 이력 1건 이상 · 취소·미출고·미배차·미래 배차 제외</p><p>신규 발급 가능 ${eligible.length}명 / 기존 계정·확인 필요 ${rows.length-eligible.length}명. 기존 비밀번호는 변경하지 않습니다.</p><p>기사·차량이 명확히 연결된 경우만 차량 권한을 부여합니다. 차량 미연결 기사는 본인에게 직접 배정된 배차·공지·할 일만 이용하며, 이후 차량을 연결할 수 있습니다.</p><label>신규 계정 공통 초기 비밀번호<input class="input" id="batch-password" type="password" autocomplete="new-password" minlength="6" maxlength="72"></label><label><input type="checkbox" id="batch-all" checked>발급 가능한 기사 전체 선택</label><div data-ui-layout="layout-max-height-45vh-8ac295"><table class="table"><thead><tr><th>선택</th><th>기사</th><th>최근 운행일</th><th>휴대폰 아이디</th><th>연결·발급 상태</th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td><input type="checkbox" data-batch="${i}" ${r.eligible?'checked':'disabled'} aria-label="${esc(r.name)} 발급 선택"></td><td>${esc(r.name)}</td><td>${esc(scope.dates[r.driverId])}</td><td>${esc(r.phone)}</td><td data-batch-result="${i}">${esc(r.eligible?[r.vehicleLabels.join(', '),r.note].filter(Boolean).join(' · '):r.reasons.join(' · '))}</td></tr>`).join('')}</tbody></table></div><p role="status" id="batch-progress"></p>`,foot:'<button class="btn" data-close>닫기</button><button class="btn btn-primary" id="batch-start">선택한 신규 계정 발급</button>',onMount(el){
 let running=false;const q=s=>el.querySelector(s);if(!eligible.length){for(const key of ['#batch-all','#batch-password','#batch-start'])q(key).disabled=true;q('#batch-all').checked=false;q('#batch-progress').textContent='현재 신규 발급 가능한 기사가 없습니다.';}q('#batch-all').onchange=e=>el.querySelectorAll('[data-batch]:not(:disabled)').forEach(c=>c.checked=e.target.checked);
 q('#batch-start').onclick=async()=>{if(running)return;let password=q('#batch-password').value;const selected=[...el.querySelectorAll('[data-batch]:checked:not(:disabled)')].map(c=>({row:rows[Number(c.dataset.batch)],index:c.dataset.batch}));if(password.length<6||password.length>72||!selected.length){q('#batch-progress').textContent='신규 기사와 6~72자 초기 비밀번호를 확인하세요.';return;}if(!confirm(`${selected.length}명의 신규 기사 계정을 발급합니다. 차량 연결 보류 기사는 차량 자료가 보이지 않습니다. 진행할까요?`))return;
 running=true;el.querySelectorAll('button,input').forEach(x=>x.disabled=true);let done=0;try{const latest=await currentBatch();const allowed=new Map(latest.rows.filter(r=>r.eligible).map(r=>[r.driverId,r.phone]));const known=new Set();for(const {row,index} of selected){if(!el.isConnected)throw Error('발급 창이 닫혀 추가 발급을 중단했습니다.');if(known.has(row.driverId)||allowed.get(row.driverId)!==row.phone){q(`[data-batch-result="${index}"]`).textContent='운행 기준·계정 변경 · 건너뜀';continue;}q('#batch-progress').textContent=`${done}/${selected.length}명 발급 중 · 창을 닫지 마세요`;const result=await issueDriverAccount({driverId:row.driverId,phone:row.phone,vehicleIds:row.vehicleIds,password});if(!result.ok||result.warning)throw Error(result.warning||'발급 결과 확인 필요');q(`[data-batch-result="${index}"]`).textContent='발급 완료 · '+row.note;known.add(row.driverId);done++;}q('#batch-progress').textContent=`신규 ${done}명 발급 완료. 기사 앱에서 본인 휴대폰 번호와 설정한 초기 비밀번호로 로그인하세요.`;await reload();}catch(error){q('#batch-progress').textContent=`${done}명 처리 후 중단: ${error.message} 기존 발급 내역을 새로 조회한 후 남은 대상만 진행하세요.`;}finally{password='';q('#batch-password').value='';el.querySelectorAll('[data-close]').forEach(b=>b.disabled=false);q('#batch-start').hidden=true;running=false;}}
 }});
}
