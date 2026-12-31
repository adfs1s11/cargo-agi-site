import {payrollView} from './payroll-upload.js';
import {replacement,keys as payrollKeys} from './payroll-import.js';
import {esc} from '../../core/utils.js';
import {labels,units} from './profit-form.js';
import {groups,months} from './profit-model.js';
import {costs,payItems,periods,span,fresh,blankTeam,teamTotal,baseline,forecast} from './expense-model.js';

const fmt=n=>n==null?'—':(Math.round(n)||0).toLocaleString('ko-KR');
const pct=v=>v==null?'—':(100*v).toFixed(2)+'%';
const sign=(v,rate=false)=>v==null?'—':(v>=(rate ? .00005 : .5)?'+':'')+(rate?(100*v).toFixed(2)+'%p':fmt(v));
const options=(items,value)=>items.map(([i,s])=>`<option value="${i}"${i===value?' selected':''}>${esc(s)}</option>`).join('');
const indexed=list=>list.map((s,i)=>[i,s]);
const monthList=months.map(m=>[m,m+'월']);
const subunits=id=>groups[id]?groups[id].flatMap(subunits):[id];
const when=ms=>!ms.length?'없음':ms.length>1&&ms.at(-1)-ms[0]+1===ms.length?ms[0]+'~'+ms.at(-1)+'월':ms.join('·')+'월';
const money=(key,label,value,extra='')=>`<input type="number" aria-label="${esc(label)}" data-x="${key}" value="${value||''}" placeholder="0" ${extra}>`;
const headers=['구분','2026 실적','비교 기준','증감률 (%)','월 증감액','인원 변동액','계획','기준 대비'];
const metrics=[['sale','매출액'],['cost','매출원가'],['gp','매출총이익'],['admin','판매비와관리비'],...costs.map(([n],i)=>[i,n]),['op','영업이익'],['margin','영업이익률']];
const columns=[['기준 판관비',r=>r.ref.admin],['인원 증감 (명)',r=>r.head],['인원 변동액',r=>r.people.reduce((n,v)=>n+v,0)],...costs.map(([label],i)=>[label,r=>r.next.values[i]]),['계획 판관비',r=>r.next.admin],['판관비 증감',r=>r.next.admin-r.ref.admin]];
const fields=metrics.map(([k,name])=>{
 const detail=typeof k==='number';
 const input=(field,unit,attrs)=>`<td><span class="xp-edit">${money(field+'-'+k,name+' '+unit,0,attrs)}</span><span class="xp-value" data-label="${field}-${k}"></span></td>`;
 return `<tr data-result="${k}" class="${detail?'xp-detail':['sale','cost'].includes(k)?'':'total'}"><th>${name}</th><td></td><td></td>${detail?input('rates','증감률','min="-100" max="10000" step="any"')+input('extra','월 증감액','step="1"')+'<td></td>':'<td></td><td></td><td></td>'}<td></td><td></td></tr>`;
}).join('');

export function expenseView(host,{allowed,ledger,origin,brand,rpc,owner,applyExpense}){
 host.innerHTML=`<div class="pf-tools pf-settings">
 <label>계획 연도 <select id="xp-year"><option>2027</option><option>2026</option></select></label>
 <select id="xp-span" aria-label="판관비 기간">${options(indexed(periods),0)}</select>
 <select id="xp-unit" aria-label="판관비 부문">${options(indexed(units),37)}</select>
 <label><input type="checkbox" id="xp-project" checked> 미마감 월 추정</label>
 <label><input type="checkbox" id="xp-link" checked> 브랜드 증감 반영</label>
 <button id="xp-apply" hidden>2027년 시뮬레이션에 반영</button><button id="xp-jump">인력계획 ↓</button><button id="xp-clear">판관비 초기화</button><button class="primary" id="xp-download">손익 비교 엑셀</button></div>
 <div id="xp-payroll"></div>
 <div class="pf-head"><div><b>M&amp;M통운㈜　/　운송사업부</b><h3></h3></div><div class="pf-meta"></div></div>
 <div id="xp-kpi" class="pf-kpis" aria-live="polite"></div>
 <div id="xp-basis" class="pf-line"></div><p id="xp-error" role="alert"></p>
 <div class="pf-scroll"><table id="xp-summary"><thead><tr>${headers.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${fields}</tbody></table></div>
 <p id="xp-brand"></p>
 <p id="xp-manual-guide" class="pf-settings">기준액에 증감률을 적용한 뒤 월 증감액과 인원 변동액을 더합니다. 감액은 음수로 입력하세요. 연도·부문별 가정은 해당 연도의 모든 월에 적용되며 다른 부문과 독립적입니다.</p>
 <details class="pf-settings"><summary>판관비 항목별 원장 계정</summary>${costs.map(([name,ids])=>'<p><b>'+name+'</b>　'+ids.map(i=>esc(labels[i].replaceAll(' ',''))).join(' · ')+'</p>').join('')}</details>
 <div id="xp-manual"><div class="xp-title"><h4>인력계획</h4><button id="xp-add" class="pf-settings">＋ 증원·감원 추가</button></div>
 <p class="pf-settings">기존 급여는 위 인건비에 포함됩니다. 변동 인원만 입력하세요. 1인당 월 비용은 급여·수당, 복리후생비(4대보험), 퇴직충당금으로 각각 한 번씩 반영됩니다.</p>
 <div id="xp-staff" class="pf-settings"></div><p class="pf-warn pf-settings" id="xp-staff-warning"></p><div id="xp-team-totals"></div></div>
 <div class="xp-title"><h4>월별 판관비 계획</h4></div><div class="pf-scroll" id="xp-calendar"></div>
 <p class="pf-settings">저장한 업로드 계획 외의 수동 가정은 이 화면에서만 유지됩니다. 새로고침 전 손익 비교 엑셀로 저장하세요. 원장과 마감 금액은 유지됩니다.</p>`;
 const get=s=>host.querySelector(s),num=id=>+get('#xp-'+id).value;
 const cases=new Map(),alive=()=>host.isConnected&&allowed();
 let edit,lines,current=null,problem='',report=null;
 const unit=()=>num('unit'),period=()=>span(num('span'));
 const payroll=payrollView(get('#xp-payroll'),{owner,allowed,rpc,year:()=>num('year'),unit,period,redraw:draw});
 const cache=new Map();
 const getLedger=id=>{if(!cache.has(id))cache.set(id,ledger(id));return cache.get(id);};
 const title=()=>num('year')+'년 '+periods[num('span')]+' 판관비·영업이익';
 const team=(r,i)=>`<section class="xp-person"><div class="pf-tools">
 <b>인력계획 ${i+1}</b><select data-x="unit-${i}" aria-label="인력계획 ${i+1} 부서">${options([...new Set([unit(),...subunits(unit())])].map(k=>[k,units[k]]),r.unit)}</select>
 <label>증감 인원 ${money('count-'+i,'인력계획 '+(i+1)+' 증감 인원',r.count,'step="1" min="-10000" max="10000"')} 명</label>
 <label>시작 <select data-x="start-${i}">${options(monthList,r.start)}</select></label><label>종료 <select data-x="end-${i}">${options(monthList,r.end)}</select></label>
 <button data-remove="${i}">삭제</button></div>
 <div class="xp-pay">${payItems.map((name,j)=>`<label>${name}${money('pay-'+i+'-'+j,name+' 월 비용',r.pay[j],'min="0" step="1"')}</label>`).join('')}</div></section>`;
 function teams(){get('#xp-staff').innerHTML=edit.staff.map(team).join('');}
 function load(){
  const k=num('year')+'.'+unit();
  if(!cases.has(k))cases.set(k,fresh());
  edit=cases.get(k);
  for(const field of ['rates','extra'])edit[field].forEach((n,i)=>get('[data-x="'+field+'-'+i+'"]').value=n||'');
  get('#xp-project').checked=edit.project;
  get('#xp-link').checked=edit.link;
  teams();payroll.open();refresh();
 }
 function refresh(){
  if(host.hidden||!alive())return;
  cache.clear();problem='';
  try{const source=ledger(unit());if(!source)problem='2026년 구글시트 손익원장을 불러오고 있습니다.';else lines=baseline(source);}catch(e){problem=e.message;}
  draw();
 }
 function clearOutput(message){
  current=report=null;get('#xp-apply').hidden=true;
  get('#xp-error').textContent=message;
  get('#xp-staff-warning').textContent=edit.staff.length?message:'';
  get('#xp-download').disabled=true;
  for(const id of ['kpi','basis','brand','team-totals','calendar'])get('#xp-'+id).replaceChildren();
  for(const row of host.querySelectorAll('[data-result]'))for(const i of [1,2,5,6,7])row.cells[i].textContent='—';
 }
 function draw(){
  if(!alive())return;
  get('h3').textContent=title();
  get('.pf-meta').textContent=units[unit()]+'　/　'+origin()+'　/　원 · 공급가';
  const link=brand(unit()),same=unit()===37&&link?.year===num('year')&&link?.period===num('span');
  const impact=link?.year===num('year')&&link.impact?.calendar?link.impact:same?link.impact:null;
  get('#xp-link').disabled=unit()!==37&&!impact?.calendar;
  const series=edit.link&&impact?.calendar;
  const payrollState=payroll.active();
  let input=edit,uploaded={changes:{},rows:[]},notice='';
  payroll.notice('');
  const setManual=enabled=>{
   get('#xp-manual').hidden=!enabled;get('#xp-jump').hidden=!enabled;get('#xp-manual-guide').hidden=!enabled;
   get('#xp-summary thead th:nth-child(6)').textContent=enabled?'인원 변동액':'업로드 증감';
   for(const el of host.querySelectorAll('#xp-staff input'))el.disabled=!enabled;
   for(const field of ['rates','extra'])for(const i of [0,1,2]){
    const el=get('[data-x="'+field+'-'+i+'"]');
    el.disabled=!enabled;el.parentElement.hidden=!enabled;
    if(!enabled)get('[data-label="'+field+'-'+i+'"]').textContent='—';
   }
  };
  for(const field of ['rates','extra'])edit[field].forEach((v,i)=>get('[data-label="'+field+'-'+i+'"]').textContent=field==='rates'?v+'%':fmt(v));
  try{
   if(problem)throw Error(problem);
   if(!series&&payrollState.blocked)throw Error(payrollState.blocked);
   const activeMonths=period().filter(m=>edit.project||lines[m-1]);
   if(!series)uploaded=replacement(payrollState.items,unit(),activeMonths,getLedger);
   else notice='업무별로 배부한 판관비를 사용합니다. 업로드한 인건비 계획은 브랜드 증감 반영을 해제하면 적용됩니다.';
   setManual(!uploaded.rows.length);
   if(uploaded.rows.length){
    input={...edit,rates:edit.rates.map((v,i)=>i<3?0:v),extra:edit.extra.map((v,i)=>i<3?0:v),staff:[]};
    notice=payrollState.state+' · '+uploaded.rows.length+'개 부서·월 대체 · 미입력 월과 부서는 원장 기준 유지 · 기존 급여·퇴직·복리 증감 및 수동 인력계획 일시 중지';
   }else if(!series&&payrollState.state!=='서버 저장본')notice=payrollState.state+' · 현재 조회 범위는 원장 기준';
   payroll.notice(notice);
   if(host.querySelector('input:invalid'))throw Error('입력한 값의 단위와 허용 범위를 확인하세요.');
   current=forecast(lines,period(),input,impact,uploaded.changes);
  }catch(e){clearOutput(e.message);return;}
  const {actual,source,missing,entered,used,base,plan,calendar,impact:applied}=current;
  get('#xp-error').textContent='';get('#xp-staff-warning').textContent='';get('#xp-download').disabled=false;
  const estimate=series&&missing.length===1&&missing[0]===12&&lines[9]&&lines[10]?'10·11월 평균':when(source)+' 월평균';
  const basis='2026년 실적 '+when(entered)+'　·　'+(missing.length?(edit.project?when(missing)+'은 '+estimate+'으로 추정':when(missing)+' 제외'):'선택 기간 실적 전체 반영')+(series?'　·　업무 '+impact.excluded+'개 제외 · '+(impact.weighted?'월별 가중치 적용':'원장 월별 흐름'):'');
  get('#xp-basis').textContent=basis;
  const note=applied?applied.label+'　·　매출 '+sign(applied.sale)+'원 / 매출원가 '+sign(applied.buy)+'원 반영':
   unit()!==37&&!impact?.calendar?'부서별 대수를 반영하려면 같은 연도의 손익 실적 기반 시뮬레이션을 여세요.':
   !edit.link?'브랜드 증감 반영 해제':!link?'브랜드 조정 전 · 매출과 매출원가는 2026년 원장 기준입니다.':!same?'브랜드 증감 미반영 · 같은 연도와 기간에서 브랜드를 조정하세요.':
   impact?'실적월과 브랜드 기간이 달라 미반영':link.reason;
  get('#xp-brand').textContent=note;
  get('#xp-kpi').innerHTML=[['gp','매출총이익'],['admin','판관비'],['op','영업이익'],['margin','영업이익률']].map(([k,n])=>{
   const rate=k==='margin',format=rate?pct:fmt,v=plan[k],d=v==null||base[k]==null?null:v-base[k];
   return `<div>${n}<strong class="${v<0?'pf-minus':''}">${format(v)}</strong><small>기준 ${format(base[k])}　/　${sign(d,rate)}</small></div>`;
  }).join('');
  const rows=metrics.map(([k,n])=>{
   const item=typeof k==='number',rate=k==='margin',read=a=>item?a?.values[k]:a?.[k];
   const before=read(base),next=read(plan),delta=next==null||before==null?null:next-before;
   const staffing=item?calendar.reduce((sum,r)=>sum+r.people[k]+(r.imported[k]??0),0):null;
   const row=get('[data-result="'+k+'"]'),format=rate?pct:fmt;
   row.cells[1].textContent=format(read(actual));row.cells[2].textContent=format(before);
   row.cells[5].textContent=item?sign(staffing):'';
   row.cells[6].textContent=format(next);row.cells[7].textContent=sign(delta,rate);
   row.cells[7].classList.toggle('pf-minus',delta!=null&&(item||k==='cost'||k==='admin'?delta>0:delta<0));
   return [n,read(actual)??null,before,item?input.rates[k]/100:null,item?input.extra[k]:null,staffing,next,rate&&delta!=null?delta*100:delta];
  });
  const roster=input.staff.map(r=>[units[r.unit],r.count,r.start,r.end,...r.pay,teamTotal(r,used)]);
  get('#xp-team-totals').innerHTML=roster.length?roster.map((r,i)=>`<p>${i+1}. ${esc(r[0])}　${sign(r[1])}명　·　${r[2]}~${r[3]}월　·　1인 월 ${fmt(edit.staff[i].pay.reduce((a,n)=>a+n,0))}원　·　선택 기간 ${sign(r.at(-1))}원</p>`).join(''):'<p>인원 변동 없음</p>';
  const planColumns=uploaded.rows.length?[columns[0],['업로드 증감',r=>r.imported.reduce((n,v)=>n+v,0)],...columns.slice(3)]:columns;
  const calendarRows=[['항목',...calendar.map(r=>r.m+'월'+(r.projected?' (추정)':''))],...planColumns.map(([n,f])=>[n,...calendar.map(f)])];
  const tr=r=>'<tr><th>'+r[0]+'</th>'+r.slice(1).map(v=>typeof v==='number'?'<td>'+fmt(v)+'</td>':'<th>'+v+'</th>').join('')+'</tr>';
  get('#xp-calendar').innerHTML='<table><thead>'+tr(calendarRows[0])+'</thead><tbody>'+calendarRows.slice(1).map(tr).join('')+'</tbody></table>';
  report={basis,note,rows,calendarRows,roster,applied,uploaded,notice};
  get('#xp-apply').hidden=!(series&&num('year')===2027&&applyExpense);
  get('#xp-apply').disabled=![...edit.rates,...edit.extra,...edit.staff.map(r=>r.count)].some(Boolean);
  if(series&&num('year')===2027)get('#xp-brand').textContent+=' · 이 화면의 수동 조정은 반영 버튼을 눌러야 회의자료에 포함됩니다. 급여 파일은 시뮬레이션의 회사 양식 업로드에서 반영합니다.';
 }
 get('#xp-apply').onclick=()=>{
  if(!alive()||host.hidden)return;
  draw();
  if(!report||get('#xp-apply').hidden||get('#xp-apply').disabled)return;
  if(!confirm(units[unit()]+' '+current.used.join('·')+'월의 이번 증감분을 추가하고 입력란을 비울까요?'))return;
  try{
   applyExpense({unit:unit(),used:current.used,edit:structuredClone(edit)});
   cases.delete(num('year')+'.'+unit());
  }catch(e){get('#xp-error').textContent=e.message;}
 };
 host.addEventListener('input',e=>{
  const t=e.target;
  if(!alive()||!t.dataset.x)return;
  const [field,i,j]=t.dataset.x.split('-'),n=+t.value;
  if(field==='rates'||field==='extra')edit[field][i]=n;
  else if(field==='pay')edit.staff[i].pay[j]=n;
  else edit.staff[i][field]=n;
  draw();
 });
 for(const name of ['unit','year'])get('#xp-'+name).onchange=load;
 get('#xp-span').onchange=draw;
 for(const name of ['project','link'])get('#xp-'+name).onchange=e=>{edit[name]=e.target.checked;draw();};
 get('#xp-jump').onclick=()=>get('#xp-add').scrollIntoView({block:'center'});
 get('#xp-add').onclick=()=>{
  if(!alive())return;
  const person=blankTeam(unit());person.start=period()[0];person.end=period().at(-1);
  edit.staff.push(person);teams();draw();
  get('[data-x="count-'+(edit.staff.length-1)+'"]').focus();
 };
 get('#xp-staff').onclick=e=>{
  const i=e.target.dataset.remove;
  if(i==null||!alive())return;
  edit.staff.splice(+i,1);teams();draw();
 };
 get('#xp-clear').onclick=()=>{
  if(!alive()||!confirm(num('year')+'년 '+units[unit()]+'의 판관비 가정과 인력계획을 초기화할까요?'))return;
  cases.delete(num('year')+'.'+unit());load();
 };
 get('#xp-download').onclick=()=>{
  if(!alive()||!report)return;
  const X=globalThis.XLSX,wb=X.utils.book_new();
  const {basis,note,rows,calendarRows,roster,applied,uploaded,notice}=report;
  const add=(name,body,widths)=>{
   const s=X.utils.aoa_to_sheet(body);
   s['!cols']=widths.map(wch=>({wch}));
   for(const [key,c] of Object.entries(s))if(c.t==='n'){
    const {r,c:index}=X.utils.decode_cell(key);
    c.z=name==='손익 비교'&&r===rows.length+4&&index===7?'0.00" %p"':
     name==='손익 비교'&&(r===rows.length+4||index===3)?'0.00%':'#,##0;[Red](#,##0);0';
   }
   X.utils.book_append_sheet(wb,s,name);
  };
  add('손익 비교',[[title()+' · '+units[unit()]], [origin()+' · 원 / 공급가'],[basis],[note],uploaded.rows.length?headers.map((n,i)=>i===5?'업로드 증감':n):headers,...rows,[notice],
   ['월 증감액은 반영 월마다 가산합니다. 인력계획은 적용 월과 겹치는 기간만 포함합니다.'],
   ['영업이익률 증감 단위는 %p입니다.'],['브랜드 매출 증감',applied?.sale??0],['브랜드 원가 증감',applied?.buy??0]],[28,20,20,15,18,18,20,20]);
  add('월별 판관비',calendarRows,[26,...calendarRows[0].slice(1).map(()=>19)]);
  if(uploaded.rows.length)add('부서별 인건비',[
   ['부서','월','인원','대체 범위',...payrollKeys,'계획 합계','원장 대체액','증감액'],...uploaded.rows
  ],[28,9,10,42,...Array(16).fill(18)]);
  else add('인력계획',[['부문','증감 인원','시작월','종료월',...payItems,'기간 변동액'],...roster,['비용은 1인당 월 금액입니다.']], [28,13,11,11,...payItems.map(()=>17),21]);
  X.writeFile(wb,title()+'_'+units[unit()]+'.xlsx',{compression:true});
 };
 return {selection:()=>({year:num('year'),period:num('span')}),open(fromBrand){
  if(fromBrand){
   const link=brand();
   if(link){get('#xp-year').value=link.year;get('#xp-span').value=link.period;get('#xp-unit').value=37;}
  }
  load();
 },refresh};
}
