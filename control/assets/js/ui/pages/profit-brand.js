import {comparisonBook,recoverCase,recoverBrands} from './business-restore.js';
import {readActuals} from './business-forecast.js';
import {businessPanel} from './business-panel.js';
import {esc} from '../../core/utils.js';
import {months} from './profit-model.js';
import {workLabels,readPlan,fromFacts,baseLine,scenario,aggregate} from './brand-model.js';

const fmt=(v,p=0)=>v==null?'—':(Math.abs(v)<0.5/10**p?0:v).toLocaleString('ko-KR',{maximumFractionDigits:p});
const diff=(a,b)=>a==null||b==null?null:a-b;
const signed=(v,p=0)=>v==null?'—':(v>=0.5/10**p?'+':'')+fmt(v,p);
const percent=v=>v==null?'—':fmt(v*100,2)+'%';
const periods=['연간','1분기','2분기','3분기','4분기',...months.map(m=>m+'월')];
const sources=['첨부 매출계획','배차 · 정산 금액 확인분','매출·매입 양쪽 마감분','직접 연 계획표','배정 대수 · 단가 직접 입력'];
const names=['운송대수','매출 평균단가','매입 평균단가'];
const cols=['브랜드 / 업무','기준 대수','계획 대수','매출 평단','계획 평단','매입 평단','계획 매입단가','계획 매출','계획 매입','매출−매입','차익 증감'];
const editable=['q','s','b','units','price','cost'];
const options=list=>list.map((v,i)=>`<option value="${i}">${esc(v)}</option>`).join('');
const sum=(list,key)=>list.reduce((n,a)=>n+(a[key]??0),0);
const numberBox=(k,name,v,i,abs=false)=>`<input type="number" step="any" inputmode="decimal" data-index="${i}" data-field="${k}" aria-label="${esc(name)}" min="${abs?0:-100}" max="${abs?9999999999:10000}" placeholder="${abs?'자동':'0'}" value="${v??''}">`;
const pair=(x,y)=>`<td>${fmt(x,2)}</td><td><b>${fmt(y,2)}</b><small>${signed(diff(y,x),2)}</small></td>`;
const result=(label,old,next,p=0)=>`<div>${label}<strong>${fmt(next,p)}</strong><small>기준 ${fmt(old,p)}　/　${signed(diff(next,old),p)}</small></div>`;

export function brandView(host,{account,rpc,allowed,actual,cloud,ledger,division,refresh,notice}){
 host.innerHTML=`<div class="pf-tools pf-settings">
 <label>계획 연도 <select id="br-year"><option>2027</option><option>2026</option></select></label>
 <label>기준자료 <select id="br-source"><option value="5" selected>2026년 손익 실적 · 업무별 배부</option>${options(sources)}</select></label>
 <select id="br-period" aria-label="시뮬레이션 기간">${options(periods)}</select>
 <select id="br-name" aria-label="브랜드"></select>
 <button id="br-sync">배차·마감 갱신</button><button id="br-open">매출계획 원본 열기</button><input id="br-file" type="file" hidden accept=".xlsx">
 <button id="br-op" class="primary">판관비·영업이익 검토</button><button id="br-restore" type="button">비교표 불러오기</button><input id="br-restore-file" type="file" hidden accept=".xlsx"><button id="br-export">비교표 엑셀 저장</button><button id="br-meeting" hidden>2027년 회의자료</button></div>
 <section class="pf-settings" id="br-review" aria-live="polite" hidden></section>
 <div id="br-legacy" hidden>
 <div class="pf-head"><div><b>M&amp;M통운㈜　/　운송사업부</b><h3></h3></div><div class="pf-meta"></div></div>
 <div class="pf-kpis"></div><div class="pf-line" id="br-note"></div>
 <div class="pf-tools pf-settings" id="br-bulk"><b>선택 범위 일괄 증감</b>
 ${names.map((n,i)=>`<label>${n} ${numberBox(editable[i],'일괄 '+n+' 증감률',null,-1)} %</label>`).join('')}
 <button id="br-apply" class="primary">적용</button><button id="br-clear">변경 취소</button>
 <label><input id="br-direct" type="checkbox"> 대수·단가 직접 입력</label></div>
 <p class="pf-settings" id="br-guide"></p><p aria-live="polite" id="br-msg"></p>
 <div class="pf-scroll"><table id="br-table"></table></div>
 <div class="pf-notes"></div><details id="br-ledger"><summary>2026년 손익 원장 대조 · 운송사업부 전체</summary><div></div></details></div><section id="br-scenario" class="pf-settings" hidden></section><div id="br-pnl"></div>`;
 const get=s=>host.querySelector(s),val=s=>+get(s).value;
 const msg=t=>get('#br-msg').textContent=t;
 const alive=()=>host.isConnected&&allowed();
 let plan=null,local=null,records=null,error='',failed=false,pending=false,opened=false,shown=[],exportRows=[];
 let bridge=null;
 const panel=businessPanel(host,{account,rpc,allowed,ledger,division,cloud,refresh,notice});
 const projected=()=>val('#br-source')===5;
 const cases=new Map();
 const current=()=>[val('#br-source'),val('#br-year'),val('#br-period')].join('.');
 const edits=()=>{const k=current();if(!cases.has(k))cases.set(k,new Map());return cases.get(k);};
 const scope=()=>{const p=val('#br-period');return !p?months:p<=4?months.slice(p*3-3,p*3):[p-4];};
 const review=get('#br-review'),picker=get('#br-restore-file');
 let revision=0;
 const available=()=>alive()&&!host.hidden&&!host.closest('.pf-masked');
 function clearReview(){
  revision++;
  review.hidden=true;review.replaceChildren();
 }
 // A preview must never overwrite edits made while the file was being read.
 for(const type of ['input','change','click','submit'])host.addEventListener(type,e=>{
  if(e.target.closest('#br-pnl,#br-legacy,#br-scenario'))clearReview();
 },true);
 const errorReview=e=>{
  clearReview();review.hidden=false;
  review.innerHTML='<p class="pf-minus" role="alert"></p>';
  review.firstChild.textContent='불러오기 실패 · '+e.message+' 현재 입력값은 유지됩니다.';
 };
 const showTable=(cols,lines)=>'<div class="pf-scroll"><table><thead><tr>'+cols.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
  lines.map(([name,...values])=>'<tr><th>'+esc(name)+'</th>'+values.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 function preview(file,candidate,ticket){
  const {before,after,labels,detail,source,period}=candidate;
  const year=val('#br-year'),isPanel=source==null;
  const lines=labels.map((label,i)=>[label,fmt(before[i]),fmt(after[i]),signed(Math.round(after[i])-Math.round(before[i]))]);
  const list=detail.map(([name,...values])=>[name,...values.map(v=>fmt(v,2))]);
  review.hidden=false;
  review.innerHTML='<div class="pf-line"><b>'+year+'년 '+(period?periods[period]+' ':'')+'사업계획 재계산 미리보기</b><span>'+esc(file.name)+'</span></div>'+
   '<p>'+esc(candidate.note)+'</p>'+showTable(['구분','파일 금액(원)','재계산(원)','증감(원)'],lines)+
   (list.length?'<details><summary>변경 업무별 대수·단가 확인 ('+list.length+'건)</summary>'+showTable(['업무','계획 대수','매출단가','매입단가'],list)+'</details>':'')+
   '<p>'+esc(candidate.info)+'</p><p>적용하면 '+(isPanel?'해당 연도의 시뮬레이션 전체':'선택한 기준자료의 해당 브랜드')+' 입력값을 교체합니다. 원장과 등록 계획은 변경되지 않습니다.</p>'+
   '<div class="pf-tools"><button type="button" id="br-restore-apply" class="primary">재계산 결과 적용</button><button type="button" id="br-restore-cancel">취소</button></div>';
  review.scrollIntoView({block:'nearest'});
  get('#br-restore-cancel').onclick=clearReview;
  get('#br-restore-apply').onclick=()=>{
   if(!available()||ticket!==revision||year!==val('#br-year'))return;
   const previous=['source','period','name'].map(id=>get('#br-'+id).value);
   const direct=get('#br-direct').checked;
   let revert;
   get('#br-period').value=String(period);
   get('#br-source').value=String(source??5);
   if(isPanel)revert=panel.restore(candidate.draft);
   else{
    const key=current(),old=edits(),fresh=new Map(old);
    for(const [id,edit] of candidate.changes){
     if(Object.keys(edit).length)fresh.set(id,edit);else fresh.delete(id);
    }
    cases.set(key,fresh);get('#br-direct').checked=true;
    revert=()=>cases.set(key,old);
   }
   draw();
   if(!isPanel){get('#br-name').value=candidate.filter;draw();}
   const applied=revision;
   review.hidden=false;
   review.innerHTML='<div class="pf-tools" role="status"><b>비교표 적용 완료</b><span>'+esc(file.name)+' · 대수와 단가를 이어서 수정하세요.</span><button type="button" id="br-restore-undo">적용 취소</button></div>';
   get('#br-restore-undo').onclick=()=>{
    if(!available()||applied!==revision)return;
    revert();
    get('#br-source').value=previous[0];get('#br-period').value=previous[1];get('#br-direct').checked=direct;
    draw();if(!projected()){get('#br-name').value=previous[2];draw();}
   };
  };
 }
 get('#br-restore').onclick=()=>{if(available())picker.click();};
 picker.onchange=async()=>{
  const file=picker.files[0];picker.value='';
  if(!file||!available())return;
  clearReview();
  const ticket=revision,year=val('#br-year'),raw=ledger();
  try{
   if(!/\.xlsx$/i.test(file.name)||!file.size||file.size>5*1024*1024)throw Error('5MB 이하의 비교표 엑셀(.xlsx)을 선택하세요.');
   const bytes=await file.arrayBuffer();
   if(!available()||revision!==ticket||ledger()!==raw)return;
   const X=globalThis.XLSX,wb=comparisonBook(bytes,X);
   const basis=panel.basis();
   const candidate=wb.Sheets['브랜드 비교']
    ?recoverBrands(wb,X,year,sources,s=>s===0?plan?.rows:s===3?local?.rows:records?fromFacts((s===4?records.volumes:records.rows)||[],s===2,s===4):null)
    :recoverCase(wb,X,basis?.reference??readActuals(raw),basis?.plan??plan,year);
   preview(file,candidate,ticket);
  }catch(e){if(available()&&ticket===revision)errorReview(e);}
 };
 function draw(){
  clearReview();
  if(!opened||!alive())return;
  const useActual=projected();
  get('#br-legacy').hidden=useActual;
  get('#br-open').textContent=useActual?'매출계획 별도 조회':'계획표 열기';
  for(const id of ['name','sync'])get('#br-'+id).hidden=useActual;
  panel.set(useActual,plan);
  get('#br-meeting').hidden=!useActual||val('#br-year')!==2027;
  get('#br-meeting').disabled=get('#br-export').disabled;
  if(useActual){bridge=null;return;}
  const s=val('#br-source'),period=scope(),periodName=periods[val('#br-period')],src=s===0?plan:s===3?local:null;
  const facts=(s===4?records?.volumes:records?.rows)??[];
  const data=src?.rows??([1,2,4].includes(s)?fromFacts(facts,s===2,s===4):[]);
  const filter=get('#br-name'),prev=filter.value;
  const brands=[...new Set(data.map(r=>r.brand))];
  filter.innerHTML='<option value="">전체 브랜드</option>'+brands.map(name=>`<option>${esc(name)}</option>`).join('');
  if(brands.includes(prev))filter.value=prev;
  const selection=filter.value;
  const matrix=data.filter(r=>!selection||r.brand===selection).map(r=>baseLine(src?{...r,...workLabels(r)}:r,period));
  shown=matrix.filter(r=>src||r.qty!=null);
  const direct=get('#br-direct').checked,keys=direct?editable.slice(3):editable.slice(0,3);
  const changes=edits();
  const entries=shown.map((a,i)=>{
   const edit=changes.get(a.id)||{},b=scenario(a,edit);
   const delta=diff(diff(b.sale,b.buy),diff(a.sale,a.buy));
   const fields=keys.map((k,j)=>numberBox(k,a.brand+' '+names[j]+(direct?' 계획':' 증감률'),edit[k],i,direct));
   const cells=[a.qty,a.sRate,a.bRate].map((x,j)=>{
    const y=[b.qty,b.sRate,b.bRate][j];
    const fixed=a.fs||a.fb;
    return pair(x,y).replace('</td><td>','</td><td>'+(!a.qty&&fixed?'':`<div class="pf-box">${fields[j]}${direct?'':'%'}</div>`));
   }).join('');
   const note=a.qty!==a.bq||b.qty!==b.bq?'매입 '+fmt(a.bq,2)+' → '+fmt(b.bq,2)+'대':'';
   const label=[a.exclude?'대수 합계 제외':'',a.fs||a.fb?'고정액 포함':'',note,b.incomplete?'단가 확인 필요':''].filter(Boolean).join(' · ');
   const row=`<tr><th>${esc(a.brand)} <small>${esc(a.desc)}</small>${label?'<small class="pf-warn">'+esc(label)+'</small>':''}</th>${cells}<td>${fmt(b.sale)}</td><td>${fmt(b.buy)}</td><td>${fmt(diff(b.sale,b.buy))}</td><td class="${delta<0?'pf-minus':''}">${signed(delta)}</td></tr>`;
   return {b,row,excel:[a.brand,a.desc,a.qty,b.qty,a.bq,b.bq,a.sRate,b.sRate,a.bRate,b.bRate,a.sale,b.sale,a.buy,b.buy,diff(b.sale,b.buy),delta,label]};
  });
  const a=aggregate(shown),b=aggregate(entries.map(e=>e.b));
  const changed=shown.some(r=>changes.has(r.id));
  const ready=changed&&s!==4&&a.gp!=null&&b.gp!=null;
  bridge={year:val('#br-year'),period:val('#br-period'),
   impact:ready?{sale:b.sale-a.sale,buy:b.buy-a.buy,label:sources[s]+' · '+(selection||'전체 브랜드')}:null,
   reason:!changed?'브랜드 조정 없음 · 매출과 매출원가는 비교 기준을 유지합니다.':
    s===4?'배정 대수는 기준 단가가 없어 증감액을 반영하지 않았습니다.':'매출·매입 단가가 미입력되어 브랜드 증감 반영을 보류했습니다.'};
  const stats=(records?.stats||[]).filter(x=>period.includes(x.m));
  const included=facts.filter(x=>period.includes(x.m)&&(s!==2||x.closed)&&(!selection||x.brand===selection));
  const empty=s===0?(failed?'첨부 기준표 조회 실패 · 원장 새로고침 또는 계획표 열기를 이용하세요.':'첨부 기준표 조회 중…'):s===3?'매출추정 2026 매출 시트가 있는 계획표를 열어 주세요.':pending?'관제 집계 조회 중…':error||'선택 기간에 조건을 충족한 배차가 없습니다.';
  get('h3').textContent=val('#br-year')+'년 '+periodName+' 사업계획 시뮬레이션';
  get('.pf-meta').textContent='2026년 '+sources[s]+'　/　'+(selection||'전체 브랜드')+'　/　대 · 원 (공급가)';
  get('.pf-kpis').innerHTML=result('운송대수',a.qty,b.qty,2)+result('매출',a.sale,b.sale)+result('매입',a.buy,b.buy)+result('매출−매입',a.gp,b.gp);
  const incomplete=entries.filter(e=>e.b.incomplete).length;
  const average=(rows,q,k)=>{
   const items=rows.filter(r=>!r.exclude&&r[q]>0&&r[k]!=null);
   return items.length?items.reduce((n,r)=>n+r[q]*r[k],0)/sum(items,q):null;
  };
  const averages=[['qty','sRate','매출'],['bq','bRate','매입']].map(([q,k,name])=>name+' 평단 '+fmt(average(shown,q,k),2)+' → '+fmt(average(entries.map(e=>e.b),q,k),2)).join('　·　');
  get('#br-note').textContent=(shown.length?'차익률 '+percent(a.margin)+' → '+percent(b.margin)+'　·　'+shown.length+'개 항목　·　'+averages+(incomplete?'　·　단가 확인 필요 '+incomplete+'건, 입력분만 집계':''):empty)+(src||!records?'':'　/　기간 전체 '+fmt(sum(stats,'n'))+'건'+(s===4?'':' 중 대수·금액 미확인 '+fmt(sum(stats,'held'))+'건')+'　/　선택 조건 반영 '+fmt(sum(included,'n'))+'건');
  get('#br-guide').textContent=(direct?'빈칸은 기준값을 사용합니다. 대수가 없던 항목은 대수와 양쪽 단가를 함께 입력하세요.':'각 행의 % 칸에 증감률을 입력하세요. 일괄 적용은 입력한 항목만 바꿉니다.')+' 변경은 기준자료·연도·기간별로 이 화면에서만 유지됩니다. 보관할 때는 비교표 엑셀을 저장하세요.';
  get('#br-export').disabled=!shown.length;
  get('#br-table').innerHTML=shown.length?`<thead><tr>${cols.map(t=>'<th>'+t+'</th>').join('')}</tr></thead><tbody>${entries.map(e=>e.row).join('')}<tr class="total"><th>선택 합계</th><td>${fmt(a.qty,2)}</td><td>${fmt(b.qty,2)}</td><td colspan="4">차익률　${percent(b.margin)}</td><td>${fmt(b.sale)}</td><td>${fmt(b.buy)}</td><td>${fmt(b.gp)}</td><td>${signed(diff(b.gp,a.gp))}</td></tr></tbody>`:'';
  const notes=['평단은 수량이 있는 금액 합계 ÷ 해당 대수이며 전체 평단은 운송대수 산입 항목만 반영합니다. 계획 매출과 매입은 같은 대수를 사용합니다. 원본 대수가 다르면 기준 매입금액에서 고정액을 뺀 뒤 기준 매출 대수로 나눠 계획 매입 평단을 구합니다. 차익에는 기타 원가와 판관비가 빠져 있습니다.'];
  if(s===4){
   notes.push('배정된 차량 중 수량이 있는 건만 포함합니다. 양쪽 단가를 입력해야 차익이 계산됩니다.');
  }else if(src){
   notes.push('GM 관리(VDC)와 일진은 운송대수 합계에서 제외하고 금액은 포함합니다. 수량 없는 고정액은 유지합니다.');
   if(!selection&&period.length===12){
    const [sale,buy]=src.original;
    notes.push('원본 연간 합계　매출 '+fmt(sale)+'원 · 매입 '+fmt(buy)+'원　/　세부 재집계 차이　매출 '+signed(diff(a.sale,sale))+'원 · 매입 '+signed(diff(a.buy,buy))+'원');
    if(s===0)notes.push('원본 GM 소계에서 빠진 일부 배송 행과 월별 소계 차이가 있어 시뮬레이션은 세부 행을 합산합니다.');
   }
  }else notes.push('경영진 배차 집계에서 대수와 양쪽 금액이 확인된 건만 사용합니다. 마감분은 해당 건 중 양쪽 마감이 완료된 자료입니다. 두 기준은 합산하지 않습니다.');
  get('.pf-notes').innerHTML=notes.map(t=>'<p>'+esc(t)+'</p>').join('');
  const entered=period.filter(m=>actual([m])[5]!=null);
  const actuals=actual(entered);
  get('#br-ledger summary').textContent='2026년 운송사업부 손익 대조　·　'+(cloud()?'구글시트':'브라우저 원장')+'　·　'+(entered.length?entered.join('·')+'월':'해당 월 미입력');
  const metric=[[5,'매출액'],[22,'판매직접운송비'],[16,'매출원가'],[34,'매출총이익'],[36,'판관비'],[64,'영업이익']];
  get('#br-ledger div').innerHTML='<div class="pf-scroll"><table><thead><tr>'+metric.map(([,l])=>'<th>'+l+'</th>').join('')+'</tr></thead><tbody><tr>'+metric.map(([r])=>'<td>'+fmt(actuals[r])+'</td>').join('')+'</tr></tbody></table></div><p>손익은 부서 단위입니다. 브랜드별 금액으로 임의 배분하지 않습니다.</p>';
  exportRows=[[get('h3').textContent,get('.pf-meta').textContent],[get('#br-note').textContent],['브랜드','업무','매출 대수','계획 매출 대수','매입 대수','계획 매입 대수','매출 평단','계획 매출 평단','매입 평단','계획 매입 평단','기준 매출','계획 매출','기준 매입','계획 매입','계획 차익','차익 증감','비고'],...entries.map(e=>e.excel),['합계',null,a.qty,b.qty,null,null,null,null,null,null,a.sale,b.sale,a.buy,b.buy,b.gp,diff(b.gp,a.gp)],...notes.map(n=>[n]),[get('#br-ledger summary').textContent],metric.map(v=>v[1]),metric.map(v=>actuals[v[0]])];
 }
 function update(indices,values){
  if(!alive())return;
  for(const i of indices){
   const key=shown[i].id,edit={...edits().get(key)};
   for(const [name,v] of Object.entries(values)){
    const j=editable.indexOf(name);
    delete edit[editable[(j+3)%6]];
    if(v==null)delete edit[name];else edit[name]=v;
   }
   edits().set(key,edit);
  }
  msg('');draw();
 }
 function valid(input){
  if(!input.checkValidity()||input.value&&input.dataset.field==='units'&&!Number.isSafeInteger(+input.value)){
   msg('대수는 0 이상의 정수, 단가는 0 이상, 증감률은 −100~10,000%로 입력하세요.');return false;
  }
  return true;
 }
 get('#br-table').onchange=e=>{
  const el=e.target;
  if(!el.dataset.field)return;
  if(!valid(el)){draw();return;}
  const focus=document.activeElement,where=get('.pf-scroll'),x=where.scrollLeft,y=where.scrollTop;
  update([+el.dataset.index],{[el.dataset.field]:el.value===''?null:+el.value});
  where.scrollLeft=x;where.scrollTop=y;
  if(focus?.dataset?.field)get('#br-table [data-index="'+focus.dataset.index+'"][data-field="'+focus.dataset.field+'"]')?.focus();
 };
 get('#br-apply').onclick=()=>{
  const values={};
  for(const el of host.querySelectorAll('#br-bulk input[data-field]')){
   if(!valid(el))return;
   if(el.value!=='')values[el.dataset.field]=+el.value;
  }
  if(!Object.keys(values).length){msg('일괄 적용할 증감률을 한 칸 이상 입력하세요.');return;}
  update(shown.map((_,i)=>i),values);
  get('#br-direct').checked=false;draw();
 };
 get('#br-clear').onclick=()=>{
  for(const a of shown)edits().delete(a.id);
  for(const el of host.querySelectorAll('#br-bulk input[data-field]'))el.value='';
  msg('');draw();
 };
 get('#br-export').onclick=()=>{
  if(!alive())return;
  if(projected())return panel.download();
  if(!shown.length)return;
  const X=globalThis.XLSX,wb=X.utils.book_new(),ws=X.utils.aoa_to_sheet(exportRows);
  ws['!cols']=Array.from({length:17},(_,i)=>({wch:i===1||i===16?48:21}));
  for(const [k,c] of Object.entries(ws))if(c.t==='n')c.z='#,##0.00;[Red](#,##0.00);0';
  X.utils.book_append_sheet(wb,ws,'브랜드 비교');X.writeFile(wb,get('h3').textContent+'.xlsx');
 };
 get('#br-open').onclick=()=>get('#br-file').click();
 get('#br-file').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  try{
   const data=readPlan(globalThis.XLSX.read(await f.arrayBuffer(),{type:'array'}));
   if(!alive()||local&&!confirm('직접 연 계획표와 해당 시뮬레이션을 교체할까요?'))return;
   for(const k of cases.keys())if(k.startsWith('3.'))cases.delete(k);
   local=data;get('#br-source').value='3';get('#br-name').value='';msg('이 화면에서만 적용됩니다.');draw();
  }catch(e){msg(e.message);}
 };
 async function sync(){
  if(pending||!alive())return;
  pending=true;error='';get('#br-sync').disabled=true;
  try{
   const value=await rpc('mm_finance_brand_26');
   if(!alive())return;
   if(!Array.isArray(value?.rows)||!Array.isArray(value.stats))throw Error();
   records=value;msg('배차·마감 기준자료를 갱신했습니다.');
  }catch{error='배차·마감 집계를 가져오지 못했습니다.';if(alive())msg(error+(records?' 직전 조회분 유지':''));}
  finally{pending=false;get('#br-sync').disabled=false;draw();}
 }
 get('#br-sync').onclick=sync;
 for(const id of ['source','period','year','name','direct'])get('#br-'+id).onchange=()=>{
  msg('');
  if(id==='source'||id==='year'||id==='period'||id==='name')for(const el of host.querySelectorAll('#br-bulk input[data-field]'))el.value='';
  if(id==='source'){
   get('#br-name').value='';
   get('#br-direct').checked=val('#br-source')===4;
   if([1,2,4].includes(val('#br-source'))&&!records)sync();
  }
  draw();
 };
 return {applyExpense:panel.applyExpense,meeting:()=>projected()?panel.meeting():null,bridge:unit=>projected()?panel.bridge(unit):bridge,open(selection){
  if(selection&&(val('#br-year')!==selection.year||val('#br-period')!==selection.period)){
   get('#br-year').value=selection.year;get('#br-period').value=selection.period;
   for(const el of host.querySelectorAll('#br-bulk input[data-field]'))el.value='';
   msg('');
  }
  opened=true;draw();
 },source(data){plan=data;failed=!data;},update:draw,fail(){failed=true;draw();}};
}
