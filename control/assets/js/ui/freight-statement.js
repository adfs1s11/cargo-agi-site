import {workspaceRpc} from '../core/supabase-session.js';
import {esc,nf,exportXlsx} from '../core/utils.js';

export function bindFreight(panel,drivers,{side,period,refresh}){
 const get=k=>panel.querySelector('[data-'+k+']');
 const host=get('freight');
 host.innerHTML=(side==='purchase'?'<details><summary><b>기사 사업자 · 소속회사 설정</b></summary><label>운송 기사 <select class="select" data-bdriver><option value="">기사 선택</option>'+drivers.map(d=>'<option value="'+esc(d.id)+'">'+esc(d.name)+' · '+esc(d.vehicleNo||'차량 미등록')+'</option>').join('')+'</select></label><fieldset disabled data-bfields><label>정산 방식 <select class="select" data-bbasis><option value="driver">기사 개인사업자</option><option value="company">소속회사 합산</option></select></label> <label>계산서 상호·소속회사명 <input class="input" maxlength="160" data-bname></label> <label>사업자등록번호 <input class="input" maxlength="12" data-bnumber placeholder="000-00-00000"></label> <button class="btn" data-bsave>사업자 설정 저장</button></fieldset><p data-bmsg role="status"></p><h4>소속회사 마감 · 기사 앱 공개 설정</h4><p>선택한 기사와 회사에만 적용됩니다. 기본값은 운송 내역만 공개입니다.</p><div data-disclosures></div><p data-policy-msg role="status"></p></details>':'')+
 '<h4>운송료 정산서 · 계산서 확인</h4><p>위에서 대상과 운송 기간을 선택하세요. 마감 확정 금액으로 정산서를 만들고, 실제 발급한 계산서의 번호를 기록할 수 있습니다.</p><button class="btn" data-stread>기간 정산서 조회</button> <button class="btn" disabled data-ste>정산서 엑셀</button><p data-stmsg role="status"></p><div data-strows></div>';
 let ver=null,rows=[],generation=0,bgen=0;
 const msg=get('stmsg');
 function reset(){generation++;rows=[];get('ste').disabled=true;get('strows').replaceChildren();msg.textContent='';}
 for(const k of ['mode','target','from','to'])get(k).addEventListener('change',reset);
 if(side==='purchase'){
  const driver=get('bdriver'),fields=get('bfields');
  async function disclosure(id,seq){const box=get('disclosures');box.replaceChildren();get('policy-msg').textContent='';if(!id)return;
   try{const records=await workspaceRpc('mm_freight_disclosure',{p_driver:id});if(seq!==bgen)return;box.innerHTML=records.map((r,i)=>'<div><label>'+esc(r.name)+' <select class="select" data-scope="'+i+'"><option value="details">운송 내역만 공개</option><option value="amount" '+(r.show?'selected':'')+'>기사별 금액까지 공개</option></select></label> <button class="btn" data-update="'+i+'">공개 설정 저장</button></div>').join('')||'연결된 소속회사 또는 소속회사 마감 이력이 없습니다.';
   for(const b of box.querySelectorAll('[data-update]'))b.onclick=async()=>{const i=Number(b.dataset.update),r=records[i],show=box.querySelector('[data-scope="'+i+'"]').value==='amount';b.disabled=true;try{await workspaceRpc('mm_freight_disclosure',{p_driver:id,p_company:r.company,p_show:show,p_expected:r.show});if(seq===bgen){await disclosure(id,seq);if(seq===bgen)get('policy-msg').textContent='기사 앱 공개 설정을 저장했습니다.';}}catch(e){if(seq===bgen)get('policy-msg').textContent=e.message;}finally{b.disabled=false;}};
   }catch(e){if(seq===bgen)get('policy-msg').textContent=e.message;}}
  driver.onchange=async()=>{const seq=++bgen;disclosure(driver.value,seq);fields.disabled=true;ver=null;get('bname').value='';get('bnumber').value='';get('bmsg').textContent='';if(!driver.value)return;
   try{const r=await workspaceRpc('mm_freight_business',{p_driver:driver.value});if(seq!==bgen)return;get('bbasis').value=r.basis;get('bname').value=r.name;get('bnumber').value=r.number;ver=r.version;fields.disabled=false;}catch(e){if(seq===bgen)get('bmsg').textContent=e.message;}};
  const requested=new URLSearchParams(location.hash.split('?')[1]).get('freightDriver');
  if(requested&&drivers.some(d=>d.id===requested)){driver.closest('details').open=true;driver.value=requested;driver.dispatchEvent(new Event('change'));}
  get('bsave').onclick=async()=>{if(ver===null)return;const id=driver.value;driver.disabled=fields.disabled=true;
   try{const r=await workspaceRpc('mm_freight_business',{p_driver:id,p_version:ver,p_value:{basis:get('bbasis').value,name:get('bname').value.trim(),number:get('bnumber').value.trim()}});ver=r.version;reset();await refresh();await disclosure(id,bgen);get('bmsg').textContent='저장 완료 · 이후 확정하는 운송 건에 적용합니다.';}catch(e){get('bmsg').textContent=e.message;}finally{driver.disabled=fields.disabled=false;}};
 }
 const args=()=>{if(!get('target').value)throw Error('마감 대상을 선택하세요.');return {p_side:side,p_mode:get('mode').value,p_target:get('target').value,...period()};};
 const head=['운송일','기사','마감 대상','계산서 상호','사업자등록번호','도착지','차대번호','공급가','부가세','합계','계산서 확인번호','운송 ID'];
 const line=r=>[r.day,r.driver,r.party,r.name||'',r.number||'',r.destination,r.vin,r.amount,r.vat,r.amount+r.vat,r.reference||'',r.id];
 async function read(){reset();const seq=generation;
  try{const a=args();msg.textContent='마감 확정 내역 조회 중…';const result=await workspaceRpc('mm_freight_statement',a);if(seq!==generation)return;
   rows=result;const total=rows.reduce((n,r)=>n+r.amount+r.vat,0),pending=rows.filter(r=>!r.reference).length;
   msg.textContent='마감 '+nf(rows.length)+'건 · 합계 '+nf(total)+'원 · 계산서 미확인 '+nf(pending)+'건';get('ste').disabled=!rows.length;
   if(!rows.length)return;
   get('strows').innerHTML='<div class="table-scroll" style="max-height:420px;overflow:auto"><table class="data"><thead><tr><th>확인 선택</th><th>운송일·기사</th><th>거래처·도착지</th><th>공급가 / 부가세</th><th>계산서</th></tr></thead><tbody>'+rows.map((r,i)=>'<tr><td>'+(r.reference?'':'<input type="checkbox" data-invoice="'+i+'" aria-label="'+esc(r.id)+' 선택">')+'</td><td>'+esc(r.day)+' · '+esc(r.driver||'기사 미기록')+'</td><td>'+esc(r.name||r.party)+' · '+esc(r.destination||'')+'</td><td>'+nf(r.amount)+' / '+nf(r.vat)+'</td><td><span class="badge '+(r.reference?'green':'amber')+'">'+(r.reference?'발급 확인':'미확인')+'</span> '+esc(r.reference||'')+'</td></tr>').join('')+'</tbody></table></div><label>실제 발급한 계산서 번호 <input class="input" data-ref maxlength="100"></label> <button class="btn" data-verify>선택 건 발급 확인 기록</button>';
   get('verify').onclick=async e=>{const btn=e.currentTarget,ids=Array.from(host.querySelectorAll('[data-invoice]:checked'),c=>rows[Number(c.dataset.invoice)].id),ref=get('ref').value.trim();if(!ref||!ids.length){msg.textContent='계산서 번호와 해당 운송 건을 선택하세요.';return;}btn.disabled=true;try{await workspaceRpc('mm_freight_statement',{...a,p_ids:ids,p_reference:ref});if(seq===generation)await read();}catch(e){if(seq===generation)msg.textContent=e.message;}finally{btn.disabled=false;}};
  }catch(e){if(seq===generation)msg.textContent=e.message;}
 }
 get('stread').onclick=read;get('ste').onclick=()=>{if(!rows.length)return;const a=args(),target=get('target').selectedOptions[0].text;
  const total=rows.reduce((s,r)=>[s[0]+r.amount,s[1]+r.vat],[0,0]);
  exportXlsx({'정산 요약':[['구분','대상','시작일','종료일','건수','공급가','부가세','합계'],[side==='sale'?'매출':'매입',target,a.p_from,a.p_to,rows.length,...total,total[0]+total[1]]],'운송 상세':[head,...rows.map(line)]},'운송료정산서_'+a.p_from+'_'+a.p_to+'.xlsx');};
}
