import {matchMany} from '../../core/multi-search.js';
import {workspaceRpc,workspaceProfile} from '../../core/supabase-session.js';
import {esc,openModal,todayStr,toast} from '../../core/utils.js';
import {company,contractFields,issues,makeContractBook} from '../../core/district-contract.js';

const scopes={unknown:'명의 확인 필요',yes:'회사 명의',no:'대상 외'};
const counts=rows=>rows.reduce((a,r)=>{a[contractFields(r).scope]++;return a;},{unknown:0,yes:0,no:0});
const select=(name,options,value)=>'<select class="input" name="'+name+'">'+Object.entries(options).map(([k,v])=>'<option value="'+k+'" '+(value===k?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select>';
const label=(text,control)=>'<label>'+esc(text)+control+'</label>';
const input=(key,title,value,type='text',attrs='')=>label(title,'<input class="input" name="'+key+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'>');
function edit(row,update){
 const f=contractFields(row);let dirty=false,saving=false;
 const body='<form id="district-entry"><div class="form-grid">'+
 label('차량 명의 · 제출 대상',select('scope',scopes,f.scope))+
 label('고용운전자 해당 여부',select('employment',{unknown:'확인 필요',yes:'해당',no:'해당 없음'},f.employment))+
 input('employee','② 고용운전자 성명',f.employee,'text','maxlength="80"')+input('contract','② 계약일',f.contract,'date')+
 input('driver','③ 실제 운전자 성명',f.driver,'text','maxlength="80"')+
 input('birth','생년월일 6자리',f.birth,'text','pattern="[0-9]{6}" maxlength="6" inputmode="numeric" placeholder="YYMMDD"')+
 input('joined','협회에 제출한 입사일',f.joined,'date')+input('license','운전면허 취득연도',f.license,'text','pattern="(19|20)[0-9]{2}" maxlength="4" inputmode="numeric"')+
 input('cargo','화물자격 취득연도',f.cargo,'text','pattern="(19|20)[0-9]{2}" maxlength="4" inputmode="numeric"')+
 input('drv','④ DRV 입사등록일',f.drv,'date')+'</div>'+
 label('⑤ 사유','<textarea class="input" name="reason" maxlength="500" rows="3">'+esc(f.reason)+'</textarea>')+
 '<p>장비 원장 소속 표기: '+esc(row.affiliation||'미등록')+' · 등록 명의 표기: '+esc(row.owner||'미등록')+'. 차량 명의는 등록원부와 대조하세요. 기사 명부의 입사일 '+esc(row.joined||'미등록')+'은 협회 제출일과 대조 후 입력하세요.</p><p role="status"></p></form>';
 openModal({title:row.plate+' · 계약 현황 입력',sub:row.changedCrew?'승무 또는 차량번호가 바뀌었습니다. 새 운전자 정보를 확인하세요.':'차량 명의와 실제 운전자를 확인한 항목부터 저장할 수 있습니다.',body,foot:'<button class="btn btn-primary" type="submit" form="district-entry">서버에 저장</button>',canDismiss:()=>!saving&&(!dirty||confirm('입력 중인 변경을 닫을까요?')),onMount:(el,close)=>{
  const form=el.querySelector('form'),note=form.querySelector('[role=status]'),button=el.querySelector('[type=submit]');
  function toggle(){const off=form.elements.employment.value!=='yes';for(const k of ['employee','contract'])form.elements[k].disabled=off;}
  toggle();form.oninput=()=>{dirty=true;toggle();};form.onsubmit=async e=>{
   e.preventDefault();if(saving)return;const values={...Object.fromEntries(new FormData(form))};
   for(const k in values)values[k]=values[k].trim();
   if(values.employment!=='yes'){values.employee='';values.contract='';}
   saving=true;button.disabled=true;note.textContent='서버에 저장 중…';
   try{const list=await workspaceRpc('mm_district_contracts',{p_id:row.id,p_version:row.version,p_binding:row.binding,p_fields:values});
    update(list);dirty=false;saving=false;close();toast('계약 현황을 서버에 저장했습니다.');}
   catch(err){note.textContent=err.message;}finally{saving=false;button.disabled=false;}
  };
 }});
}
export function openDistrictContracts(){
 if(!['admin','safety','dispatch'].includes(workspaceProfile()?.role))return;
 const body='<div class="row layout-gap-10px-010670">'+input('day','작성일',todayStr(),'date')+input('author','작성자',workspaceProfile()?.name||'','text','maxlength="60"')+'</div><p><strong>'+company+'</strong> 명의 차량을 지자체 등록자료와 대조하세요. 운전자가 비어 있는 회사 차량도 다운로드에 포함됩니다.</p><div class="row layout-gap-8px-19678f">'+select('filter',{all:'전체 차량',yes:'회사 명의',unknown:'명의 확인 필요',incomplete:'회사 명의 · 입력 확인',no:'대상 외'},'all')+'<input class="input layout-max-width-240px-5c6bfa" name="search" aria-label="차량번호 또는 기사명 검색" placeholder="차량번호·기사명 검색"><button class="btn" data-read>새로 조회</button></div><p role="status">차량·기사 원장 조회 중…</p><div class="table-wrap"><table><thead><tr><th>차량번호</th><th>실운전자</th><th>명의 구분</th><th>확인 항목</th><th>입력</th></tr></thead><tbody></tbody></table></div>';
 openModal({title:'구청 점검 · 운수종사자 계약 현황',size:'wide',body,foot:'<button class="btn btn-primary" data-export disabled>회사 명의 전체 · 서식 4 엑셀</button>',onMount:(el)=>{
  const one=q=>el.querySelector(q),note=one('[role=status]'),download=one('[data-export]');let rows=[],busy=false;
  function paint(){
   const n=counts(rows),filter=one('[name=filter]').value,search=one('[name=search]').value.trim();
   note.textContent='회사 명의 '+n.yes+'대 · 명의 확인 필요 '+n.unknown+'대 · 대상 외 '+n.no+'대';
   const items=rows.map((r,i)=>({r,i,f:contractFields(r)})).filter(({r,f})=>(filter==='all'||filter===f.scope||filter==='incomplete'&&f.scope==='yes'&&(issues(f).length||r.changedCrew))&&matchMany((r.plate+' '+f.driver+' '+r.driver).replace(/\s/g,''), search));
   one('tbody').innerHTML=items.map(({r,i,f})=>'<tr><td>'+esc(r.plate||'번호 미등록')+'</td><td>'+esc(f.driver||'미입력')+'</td><td>'+scopes[f.scope]+'</td><td>'+esc([r.changedCrew?'승무 변경 확인':'',...issues(f)].filter(Boolean).join(' · ')||'입력 완료')+'</td><td><button class="btn btn-sm" data-edit="'+i+'">입력·수정</button></td></tr>').join('')||'<tr><td colspan="5">해당 차량이 없습니다.</td></tr>';
   download.disabled=!n.yes||busy;
  }
  async function reload(){if(busy)return;busy=true;download.disabled=true;one('[data-read]').disabled=true;one('tbody').replaceChildren();note.textContent='서버 원장 조회 중…';try{rows=await workspaceRpc('mm_district_contracts',{});busy=false;paint();}catch(e){rows=[];note.textContent=e.message;}finally{busy=false;one('[data-read]').disabled=false;}}
  one('[name=filter]').onchange=paint;one('[name=search]').oninput=paint;one('[data-read]').onclick=reload;
  one('tbody').onclick=e=>{const b=e.target.closest('[data-edit]');if(b&&!busy)edit(rows[Number(b.dataset.edit)],newRows=>{rows=newRows;paint();});};
  download.onclick=async()=>{
   const day=one('[name=day]').value,author=one('[name=author]').value.trim();
   if(!day||!author){toast('작성일과 작성자를 입력하세요.','warn');return;}
   if(busy)return;busy=true;download.disabled=true;
   try{
    rows=await workspaceRpc('mm_district_contracts',{});paint();const included=rows.filter(r=>contractFields(r).scope==='yes'),unconfirmed=counts(rows).unknown;
    if(!included.length)throw Error('회사 명의로 확인된 차량이 없습니다.');
    const review=included.filter(r=>r.changedCrew||issues(contractFields(r)).length).length;
    if((unconfirmed||review)&&!confirm('회사 명의 '+included.length+'대를 출력합니다. 명의 미확인 '+unconfirmed+'대는 제외되며 포함 차량 중 '+review+'대는 입력 확인이 필요합니다. 현재 내용으로 다운로드할까요?'))return;
    const bytes=await makeContractBook(included,day,author),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');a.href=url;a.download='운수종사자 계약 현황_'+day+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
   }catch(e){note.textContent=e.message;}finally{busy=false;download.disabled=!counts(rows).yes;}
  };reload();
 }});
}
