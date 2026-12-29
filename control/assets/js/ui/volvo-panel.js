import {groups,defaults} from './volvo-detail.js';
import {esc,openModal,toast} from '../core/utils.js';

// Planning groups are used only for explicit bulk edits. Browsing never selects one automatically.
export function voyages(host,rows,bulk){
 const list=groups(rows);
 host.innerHTML=`<details><summary>항차·경로 일괄 변경</summary>
 <p>선명·항차·입항예정일이 같은 입항분 전체를 변경합니다. 검색어, 단계, 차량 체크는 적용되지 않습니다.</p>
 <label>변경할 입항분 <select class="select"><option value="">입항분 선택</option>
 ${list.map((g,i)=>`<option value="${i}">${esc([g.vessel||'선명 미입력',g.voyage||'항차 미정',g.eta||'입항일 미정',g.rows.length+'대'].join(' · '))}</option>`).join('')}</select></label>
 <button class="btn btn-sm" type="button" disabled>차량 확인 및 변경</button></details>`;
 const select=host.querySelector('select'),button=host.querySelector('button');
 select.onchange=()=>{button.disabled=!select.value;};
 button.onclick=()=>{if(select.value&&list[select.value])bulk(list[select.value]);};
}

export function review(result,save,bulk=false){
 const list=groups(result.rows);
 if(!list.length)return toast('기등록 '+result.skipped.length+'대 · 기존 단계와 경로를 유지했습니다.');
 const input=(name,label,value,required=false)=>`<label>${label}<input class="input" name="${name}" maxlength="160" value="${esc(value)}" ${required?'required':''}></label>`;
 openModal({title:bulk?'항차·운송 경로 일괄 변경':'볼보 이동리스트 확인',size:'wide',body:`
 <p>${bulk?'기존 단계는 유지됩니다. 빈칸은 차량별 기존 값 유지입니다.':'신규 '+result.rows.length+'대 · 기존 '+result.skipped.length+'대 제외 · 입항·하역 대기로 등록됩니다.'}</p>
 <form>${bulk?'':input('customer','거래처',defaults.customer,true)}
 ${list.map((g,i)=>`<fieldset><legend><strong>${esc(g.vessel)} · ${esc(g.eta)} · ${g.rows.length}대</strong></legend>
 <div class="form-grid">${input('voyage'+i,'항차 (미입력 시 미정)',g.voyage)}${input('origin'+i,'출발지',bulk?'':defaults.origin,!bulk)}${input('via'+i,'경유지 (선택)','')}${input('destination'+i,'도착지',bulk?'':defaults.destination,!bulk)}</div>
 <details><summary>차량 ${g.rows.length}대 확인</summary>${g.rows.map(r=>`<p>${esc(r.vin)} · ${esc(r.contract)} · ${esc(r.model)} · ${esc(r.bl)} · ${esc(r.origin)} → ${esc(r.destination)}</p>`).join('')}</details></fieldset>`).join('')}
 <button class="btn btn-primary" type="submit">${result.rows.length}대 ${bulk?'변경':'등록'}</button><p role="status"></p></form>`,onMount(el,close){
 el.querySelector('form').onsubmit=async e=>{
 e.preventDefault();
 const f=new FormData(e.target),v=k=>String(f.get(k)||'').trim(),button=e.target.querySelector('button'),msg=e.target.querySelector('[role=status]');
 if(button.disabled)return;
 button.disabled=true;
 try{
 const rows=list.flatMap((g,i)=>g.rows.map(r=>{
 const [from,...via]=r.origin.split(' → ');
 const origin=[v('origin'+i)||(bulk?from:''),v('via'+i)||via.join(' → ')].filter(Boolean).join(' → ');
 const destination=v('destination'+i)||(bulk?r.destination:'');
 const customer=bulk?r.customer:v('customer');
 if(!customer||!origin||!destination||(!bulk&&!v('origin'+i)))throw Error('거래처와 출발·도착지를 확인하세요.');
 return {...r,customer,voyage:v('voyage'+i)||r.voyage,origin,destination};
 }));
 if(rows.length>500)throw Error('한 번에 최대 500대까지 저장할 수 있습니다.');
 msg.textContent='저장 중…';
 await save(rows);close();
 }catch(err){msg.textContent=err.message;button.disabled=false;}
 };
 }});
}
