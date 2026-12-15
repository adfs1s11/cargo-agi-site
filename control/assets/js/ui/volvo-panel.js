import {groups,defaults} from './volvo-detail.js';
import {esc,openModal,toast} from '../core/utils.js';
import {displayStages} from './truck-stages.js';

export function voyages(host,rows,key,choose,bulk){
 const list=groups(rows);
 if(!list.some(g=>g.key===key))key='';
 host.innerHTML=`<div class="row"><h3>선박별 입항 계획</h3><button class="btn btn-sm ${key?'':'btn-primary'}" data-group="-1">전체 ${rows.length}대</button></div>
 <div class="layout-overflow-auto-e2c857"><table class="data layout-width-100--b600d0"><thead><tr><th>선명 · 항차</th><th>입항 예정</th><th>계획</th><th>입항·하역 대기</th><th>검수 대기</th><th>운송 대기</th><th>운송 중</th><th>도착 완료</th><th>도착 생략</th><th>일괄 변경</th></tr></thead><tbody>
 ${list.map((g,i)=>{
 const n=[0,0,0,0,0,0];
 for(const r of g.rows){const s=displayStages(r);n[s.도착?(s.도착.skipped?5:4):s.운송?3:s.검수?2:s['입항·하역']?1:0]++;}
 return `<tr><td><button class="btn btn-sm ${key===g.key?'btn-primary':''}" data-group="${i}">${esc(g.vessel||'선명 미입력')} · ${esc(g.voyage||'항차 미정')}</button></td><td>${esc(g.eta)}</td><td><strong>${g.rows.length}대</strong></td>${n.map(c=>'<td>'+c+'</td>').join('')}<td><button class="btn btn-sm" data-bulk="${i}">항차·경로</button></td></tr>`;
 }).join('')}</tbody></table></div><p>선명을 누르면 해당 입항분만 조회합니다. 항차·경로 변경은 해당 묶음 전체에 적용됩니다.</p>`;
 host.onclick=e=>{
 const b=e.target.closest('button');
 if(b?.hasAttribute('data-group'))choose(list[b.dataset.group]?.key||'');
 if(b?.hasAttribute('data-bulk'))bulk(list[b.dataset.bulk]);
 };
 return key;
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
