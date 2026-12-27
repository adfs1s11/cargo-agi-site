import {esc} from '../../core/utils.js';
import {units} from './profit-form.js';
import {departments,descendants,amount,readPayroll,compose,template,modes} from './payroll-import.js';

const fmt=n=>n==null?'—':n.toLocaleString('ko-KR');
const total=(rows,fn)=>rows.reduce((n,r)=>n+fn(r),0);
const nums=list=>list.map(n=>'<td>'+fmt(n)+'</td>').join('');
const scroll=(heads,body)=>'<div class="pf-scroll"><table><thead><tr>'+heads.map(n=>'<th>'+n+'</th>').join('')+'</tr></thead><tbody>'+body.join('')+'</tbody></table></div>';
const mapOptions=id=>[[-1,'부서 선택'],[-2,'반영 제외'],...departments.map(i=>[i,units[i]])].map(([k,s])=>`<option value="${k}"${id===k?' selected':''}>${esc(s)}</option>`).join('');
export function payrollView(host,{owner,allowed,rpc,year,unit,period,redraw}){
 host.innerHTML=`<div class="pf-tools pf-settings">
 <button id="py-menu" aria-expanded="false">부서별 인건비 업로드</button>
 <label><input id="py-use" type="checkbox" checked> 업로드 계획 반영</label><span id="py-status" aria-live="polite"></span></div>
 <section class="pf-settings" id="py-panel" hidden>
 <div class="pf-tools"><button id="py-template">빈 서식 받기</button>
 <button id="py-open" class="primary">인건비 엑셀 선택</button><input id="py-file" type="file" hidden accept=".xlsx">
 <button id="py-read">저장 계획 다시 조회</button><button id="py-remove" ${owner?'':'hidden'}>선택 부문·기간 저장 해제</button></div>
 <p>선택 연도의 부서별 월 총액을 입력합니다. 인원은 참고용입니다. 월 전체 공란은 유지하고, 입력한 월의 빈 항목은 0원으로 계산합니다. 인건비를 0원으로 바꾸려면 기본급에 0을 입력하세요.</p>
 <p>반영 대상은 파일에 입력된 모든 월입니다. 연간·분기·월 필터는 조회와 저장 해제에만 적용됩니다. 구글시트와 마감 금액은 유지됩니다.</p>
 <div id="py-pending" hidden>
 <div class="pf-tools"><label>기존 원장 대체 범위 <select id="py-mode"><option value="-1">비용 선택</option>${modes.map((v,i)=>'<option value="'+i+'">'+v+'</option>').join('')}</select></label>
 <button id="py-test">화면에 미리 적용</button><button id="py-save" class="primary" ${owner?'':'hidden'}>부서별 계획 저장</button><button id="py-discard">파일 취소</button></div>
 <p>업로드한 급여·4대보험료·퇴직충당금 합계로 선택한 원장 비용을 대체합니다. 복리후생비를 선택하면 해당 계정 전체가 대체됩니다. 기존 비용이 포함된 계정만 선택하세요.</p>
 <div id="py-map"></div><p id="py-count"></p><div id="py-months"></div></div>
 <p id="py-alert" class="pf-warn" role="alert"></p>
 <details><summary>선택 부문·기간의 서버 저장 내역</summary><div id="py-saved"></div></details></section>
 <p id="py-notice"></p>`;
 const get=id=>host.querySelector('#py-'+id);
 const alive=()=>host.isConnected&&allowed();
 let loaded=0,seq=0,revision=0,stored={},draft=null,preview=null,busy=false,error='',stamp='';
 const alert=t=>get('alert').textContent=t;
 const toggle=open=>{get('panel').hidden=!open;get('menu').setAttribute('aria-expanded',String(open));};
 get('menu').onclick=()=>toggle(get('panel').hidden);
 function subset(data){
  const ids=descendants(unit()),ms=period();
  return Object.entries(data).filter(([key])=>{const [i,m]=key.split(':').map(Number);return ids.includes(i)&&ms.includes(m);});
 }
 function display(){
  const saved=subset(stored);
  get('status').textContent=busy?'서버 확인 중…':error||((preview?'미리 적용 중 · ':'')+year()+'년 서버 저장 '+Object.keys(stored).length+'개 부서·월'+stamp);
  get('saved').innerHTML=saved.length?scroll(['부서','월','인원','기존 대체 범위','계획 합계'],saved.map(([key,v])=>{
   const [id,m]=key.split(':');return '<tr><th>'+esc(units[id])+'</th><td>'+m+'월</td><td>'+fmt(v[1])+'</td><td>'+modes[v[0]]+'</td><td>'+fmt(amount(v))+'</td></tr>';
  })): '<p>선택 범위에 저장된 계획이 없습니다.</p>';
  get('remove').disabled=!saved.length||busy||!!error||!!draft;
  for(const id of ['read','open','save','test','discard','mode'])get(id).disabled=busy;
  get('save').disabled=busy||!!error||!preview||!get('use').checked;
  get('pending').hidden=!draft;
  for(const select of host.querySelectorAll('[data-map]'))select.disabled=busy;
 }
 function reset(){draft=preview=null;get('map').replaceChildren();get('months').replaceChildren();get('mode').value='-1';alert('');}
 async function request(changes=null){
  const id=++seq,y=year();
  busy=true;error='';display();
  try{
   const ans=await rpc('mm_payroll_plan',changes?{p_year:y,p_revision:revision,p_changes:changes}:{p_year:y});
   if(!alive()||seq!==id||y!==year())return;
   if(!Number.isInteger(ans?.revision)||!ans.items||Array.isArray(ans.items))throw Error('저장된 계획을 확인할 수 없습니다.');
   stored=ans.items;revision=ans.revision;
   stamp=ans.stamp?' · '+new Date(ans.stamp).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'';
   reset();
   if(changes){get('use').checked=true;alert('저장 완료 · '+Object.keys(changes).length+'개 부서·월');}
  }catch(e){
   if(id===seq&&alive()){error='서버 계획 확인 실패 · 다시 조회하세요.';alert(e.message);}
  }finally{if(id===seq&&alive()){busy=false;display();redraw();}}
 }
 function open(){
  if(loaded!==year()){
   loaded=year();revision=0;stamp='';stored={};reset();get('use').checked=true;
   request();
  }else display();
 }
 get('read').onclick=()=>{if(!draft||confirm('현재 파일 검토를 취소하고 다시 조회할까요?'))request();};
 get('use').onchange=()=>{display();redraw();};
 get('template').onclick=()=>{
  if(!alive())return;
  const X=globalThis.XLSX;X.writeFile(template(X,year()),year()+'년_부서별_인건비계획.xlsx',{compression:true});
 };
 function review(){
  preview=null;alert('');
  const rows=draft.map((r,i)=>`<tr><th>${esc(r.label)}</th><td><select data-map="${i}" aria-label="${r.r}행 부서 연결">${mapOptions(r.unit)}</select></td>${nums([r.count,r.values.filter(Boolean).length,total(r.values.filter(Boolean),a=>total(a,n=>n))])}</tr>`);
  get('map').innerHTML=scroll(['파일 부서','손익 부서','인원','입력 월수','계획 금액'],rows);
  const details=[];
  for(const r of draft)if(r.unit>=0)r.values.forEach((v,i)=>{
   if(!v)return;
   const old=stored[r.unit+':'+(i+1)],value=total(v,n=>n);
   details.push('<tr><th>'+esc(units[r.unit])+'</th><td>'+(i+1)+'월</td>'+nums([value-v[10]-v[11],v[10],v[11],value,old?amount(old):null,old?value-amount(old):null])+'</tr>');
  });
  get('months').innerHTML=details.length?scroll(['손익 부서','월','급여·수당','4대보험','퇴직충당금','파일 합계','기존 저장액','저장액 대비'],details):'';
  get('count').textContent='연결 '+details.length+'개 부서·월 · 부서명이 다른 행은 직접 연결하거나 제외하세요.';
  display();redraw();
 }
 get('map').onchange=e=>{const i=e.target.dataset.map;if(i!=null){draft[i].unit=+e.target.value;review();}};
 get('mode').onchange=review;
 get('open').onclick=()=>get('file').click();
 get('file').onchange=async e=>{
  const file=e.target.files[0],y=year(),id=seq;e.target.value='';
  if(!file||!alive()||busy)return;
  reset();display();redraw();
  try{
   if(file.size>10485760||!file.name.toLowerCase().endsWith('.xlsx'))throw Error('10MB 이하의 xlsx 파일을 선택하세요.');
   const buffer=await file.arrayBuffer();
   if(!alive()||seq!==id||year()!==y)return;
   draft=readPayroll(globalThis.XLSX.read(buffer,{type:'array',sheetRows:506,sheetStubs:true}),y);
   review();
  }catch(e){alert(e.message);}
 };
 get('test').onclick=()=>{
  if(!alive()||!draft||busy)return;
  try{
   preview=compose(draft,+get('mode').value);get('use').checked=true;
   const existing=Object.keys(preview).filter(k=>stored[k]).length;
   alert('미리 적용 · '+Object.keys(preview).length+'개 부서·월 중 기존 '+existing+'개 교체 예정. '+(owner?'검토 후 저장하세요.':'저장은 지정 관리자만 가능합니다.'));
   display();redraw();
  }catch(e){alert(e.message);}
 };
 get('discard').onclick=()=>{reset();display();redraw();};
 get('save').onclick=()=>{
  if(!owner||busy||!alive()||!preview||error||!get('use').checked)return;
  const keys=Object.keys(preview);
  if(confirm(year()+'년 '+keys.length+'개 부서·월 인건비 계획을 저장할까요? 기존 '+keys.filter(k=>stored[k]).length+'개를 교체합니다. '+modes[+get('mode').value]+' 대체 기준입니다.'))request(preview);
 };
 get('remove').onclick=()=>{
  if(!owner||busy||!alive()||draft||error)return;
  const rows=subset(stored);
  if(rows.length&&confirm(year()+'년 '+units[unit()]+' 선택 기간의 저장 계획 '+rows.length+'개를 해제하고 기존 원장 기준으로 돌릴까요?'))request(Object.fromEntries(rows.map(([k])=>[k,null])));
 };
 return {open,active(){
  const state=!get('use').checked?'업로드 반영 해제':busy?'계획 조회 중':error?'저장본 조회 실패':preview?'저장 전 미리보기':'서버 저장본';
  return {blocked:get('use').checked&&(error||busy)?error||'저장된 인건비 계획 확인 중…':'',items:get('use').checked&&!busy&&!error?{...stored,...preview}:{},state};
 },notice(t){get('notice').textContent=t;}};
}
