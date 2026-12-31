import {scenarioPanel} from './scenario-panel.js';
import {baseQty,editableVolume,changeVolume,changePrice,quantityDraft,loadQuantities} from './business-volumes.js';
import {liveMeeting,monthlyData} from './simulation-meeting.js';
import {esc} from '../../core/utils.js';
import {units,labels} from './profit-form.js';
import {detail,months} from './profit-model.js';
import {periods,span} from './expense-model.js';
import {add,emptyCase,readActuals,prepare,simulate,summarize,departments,portBrands,unitSeries,collect,audit,averagePrices,isIljin} from './business-forecast.js';

const fmt=(v,d=0)=>v==null?'—':(Math.abs(v)<.5/10**d?0:v).toLocaleString('ko-KR',{maximumFractionDigits:d});
const signed=v=>(v>=.5?'+':'')+fmt(v);
const rateText=r=>fmt(100*r,4)+'%';
const ratio=v=>v==null?'—':fmt(100*v,2)+'%';
const part=(rows,period,base=false)=>summarize(rows,period,base?'base':'next');
const values=a=>[a[5],a.other,a[22],a[16]-a[22],a[36],a[64],a[65]];
const cols=['매출 합계','그중 기타 등','직접운송비','기타 원가','판관비','영업이익','이익률'];
// Round only for display, keeping visible allocations tied to subtotals.
function balanceDisplay(lines,target,keys=[5,'other',36]){
 if(!lines.length)return;
 for(const k of keys){
  const value=a=>a.display?.[k]??a[k];
  const sorted=lines.map(a=>({a,frac:a[k]-Math.floor(a[k])})).sort((x,y)=>y.frac-x.frac);
  const count=Math.round(value(target))-add(lines,a=>Math.floor(a[k]));
  sorted.forEach(({a},i)=>{(a.display??={})[k]=Math.floor(a[k])+(i<count?1:0);});
 }
}
const cells=a=>values({...a,...a.display}).map((n,i)=>'<td class="'+(n<0?'pf-minus':'')+'">'+(i===6?ratio(n):fmt(n))+'</td>').join('');
const summary=(name,a,cls='total')=>'<tr class="'+cls+'"><th>'+esc(name)+'</th><td>'+fmt(a.qty+a.port,1)+'</td>'+cells(a)+'</tr>';
const table=(head,body)=>'<div class="pf-scroll"><table><thead><tr>'+head.map(t=>'<th>'+esc(t)+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
const field=(label,name,value,min=0,max=10000000000)=>'<label>'+esc(label)+' <input type="number" name="'+esc(name)+'" min="'+min+'" max="'+max+'" step="any" value="'+(value??'')+'" inputmode="decimal"></label>';
const unitName=r=>r.unit==='delta'?'원본 분류 조정':units[r.unit]||'연결 필요';
const displayBrand=brand=>brand==='Tesla'?'테슬라':brand;
const brandName=r=>r.id?displayBrand(r.brand):'미분류';
const title=r=>[r.unlinked?r.site:unitName(r),brandName(r),r.port?'PLS 항작업':r.job,r.party].join(' · ');
const read=(f,k,nullable=false)=>{
 const input=f.elements.namedItem(k);
 if(!input||!input.checkValidity()||input.value===''&&!nullable)throw Error('입력한 숫자와 범위를 확인하세요.');
 return input.value===''?null:input.valueAsNumber;
};
const choices={0:'매출·손익 기준표',2:'거래처별',3:'월별·분기별',4:'원장 대조'};
const card=(label,before,after)=>'<div>'+label+'<strong>'+fmt(after)+'</strong><small>기준 '+fmt(before)+'　/　'+signed(after-before)+'</small></div>';
const balance=(items,key)=>items.some(x=>x[key]==null)?null:add(items,a=>a[key]);
const auditLabels=['승인월','운송사업부 손익','기존 브랜드 계획','계획 − 손익','수입차 손익','거래처 전표','전표 − 손익'];
const auditKeys=['actual','original','gap','imports','journal','variance'];
const auditRows=rows=>[...rows.map(r=>[r.m+'월',...auditKeys.map(k=>r[k])]),['1~11월',...auditKeys.map(k=>balance(rows,k))]];
const calendar=rows=>[...months.map(m=>m+4),1,2,3,4,0].map(p=>({p,name:periods[p],a:part(rows,span(p)),base:part(rows,span(p),true)}));
const groupRows=(rows,key,period)=>collect(rows,key).map(([name,items])=>[name,part(items,period),part(items,period,true)]);
const expenseLines=[...detail,5,16,34,36,64,68].sort((a,b)=>a-b);
const weights=(values)=>values.map(x=>Math.round(x*1000000)/10000);
const meta=label=>'<p class="bs-muted">'+esc(label)+'</p>';
const adminRule='부서 안에서 업무 비중이 바뀌면 연간 매출 비중 50%와 매출원가 비중 50%로 판관비를 다시 나눕니다. 포함한 업무의 판관비 합계는 유지됩니다.';
const priceRule='본매출 = 계획 대수 × 매출 평균단가. 직접운송비 = 같은 계획 대수 × 매입 평균단가. 매출총이익 = 본매출 + 기타매출 − 직접운송비 − 기타 원가.';
const priceLabels={price:'매출 평균단가',cost:'매입 평균단가'};
const priceText=value=>value==null?'':fmt(value,2);
function readPrice(text){
 const v=text.trim();
 if(!v)return null;
 if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v))throw Error('평균단가는 0 이상의 숫자로 입력하세요. 빈칸으로 두면 기준 단가로 복원됩니다.');
 return Number(v.replaceAll(',',''));
}

export function businessPanel(host,{account,rpc,allowed,ledger,division,cloud,refresh,notice}){
 const root=host.querySelector('#br-pnl'),q=s=>host.querySelector(s),val=s=>+q(s).value;
 const cases=new Map();
 let percentMode=false,unitFilter='',undo=null;
 let active=false,tab=0,model=null,plan=null,reference=null,oldData=null,journal=null,status='',serial=0,editing='',tool='',filter='',hide=false;
 const selected=()=>val('#br-period'),year=()=>val('#br-year'),period=()=>span(selected());
 const config=()=>{if(!cases.has(year()))cases.set(year(),emptyCase());return cases.get(year());};
 const live=()=>host.isConnected&&allowed();
 const covered=()=>host.closest('.pf-masked');
 let pinned=null,latest=null,stamp='',stampData=null;
 const savedSource=()=>year()===2027?pinned:null;
 const scene=scenarioPanel(q('#br-scenario'),{
  ready:()=>active&&year()===2027&&live()&&!covered(),
  state:()=>({model,config:config(),ledger:savedSource()?.ledger||ledger(),plan,rpc,stamp:savedSource()?.stamp||stamp}),
  commit,restore(value){
   pinned=value;plan=value?.plan||latest;cases.set(2027,value?.config||emptyCase());
   filter='';hide=false;unitFilter='';undo=null;invalidate();draw();
  }
 });
 const updateScene=()=>scene.refresh(active&&year()===2027);
 // Preserve the accounting template sequence, showing inbound before outbound.
 const order=r=>r.id===12?10.5:r.id??Infinity;
 const ordered=()=>[...model.rows].sort((a,b)=>order(a)-order(b));
 const visible=()=>ordered().filter(r=>(unitFilter===''||String(r.unit)===unitFilter)&&(!filter||r.brand===filter)&&(!hide||!r.off));
 const reconcile=()=>audit(reference,plan,journal);
 const group=(key)=>groupRows(model.rows,key,period());
 const totals=()=>[part(model.rows,period(),true),part(model.rows,period())];
 function invalidate(){
  ++serial;journal=null;status='';reference=null;oldData=null;model=null;
 }
 async function compare(){
  if(!live()||!active||!cloud()||!reference)return;
  const ticket=++serial;
  status='거래처별 전표 조회 중…';journal=null;
  try{
   const result=await division();
   if(!live()||ticket!==serial)return;
   const {parties,actual}=result?.data||{};
   if(!Array.isArray(parties)||!parties.length)throw Error();
   if(!months.slice(0,11).every(m=>departments.every(id=>Math.abs((actual?.[[id,m]]?.[0]??NaN)-reference[id][m-1][5])<.01))){
    status='조회 시점별 손익 총액이 다릅니다. 손익원장을 새로고침하세요.';
   }else{journal=parties;status='거래처별 전표 · '+new Date(result.readAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});}
  }catch{if(ticket===serial)status='거래처별 전표를 확인하지 못했습니다. 손익 배부액만 표시합니다.';}
  if(active&&live()&&ticket===serial)updateAudit();
 }
 function updateAudit(){
  if(!model)return;
  const a=reconcile(),row=auditRows(a).at(-1);
  const line=q('#bs-audit-line');
  if(line)line.textContent='1~11월 실적 대조　기존 브랜드 계획 − 사업부 손익 '+signed(row[3])+'원　·　'+(row[6]==null?status:'수입차 거래처 전표 − 수입차 손익 '+signed(row[6])+'원');
  if(tab===4&&q('#bs-content'))q('#bs-content').innerHTML=auditTable(a);
 }
 function ratesTable(){
  const r=model.reference,source=reconcile(),v=balance(source,'journal'),imports=balance(source,'imports');
  const line=(label,base,total,service)=>'<tr><th>'+label+'</th><td>'+fmt(base)+'</td><td>'+fmt(total)+'</td><td>'+fmt(base==null?null:total-base)+'</td><td>'+(base?rateText((total-base)/base):'—')+'</td><td>'+fmt(service)+'</td></tr>';
  return table(['1~11월 비교','비교 매출','손익 매출','손익 − 비교','차액 ÷ 비교','원장 기타용역 수입'],
   line('운송사업부 · 브랜드 계획',r.core,r.gross,r.service)+line('수입차 · 거래처 전표',v,imports,add(reference[8].slice(0,11),a=>a[13])))+
   meta('기타용역 수입은 손익에 포함된 계정입니다. 비교 차액에는 계획과 실적의 차이 등도 포함될 수 있습니다. 수입차 전표 비율은 대조용이며 사업부에 중복 가산하지 않습니다.');
 }
 function rateForm(){
  const r=model.reference;
  return '<h4>기타매출 등 · 운송사업부 전체</h4>'+ratesTable()+
   meta('기본 비율은 (손익 매출 − 기존 브랜드 계획 매출) ÷ 기존 브랜드 계획 매출입니다. 원장 매출을 1 + 기본 비율로 나눠 본매출을 구합니다. 예상 매출은 조정한 본매출 × (1 + 적용 비율)입니다. 원가와 부서 판관비 총액은 유지합니다.')+
   '<div class="pf-tools">'+field('본매출 대비 반영률 (%)','allowance',config().rate??+(r.rate*100).toFixed(8),-99.99,10000)+
   '<button type="button" data-act="auto-rate">차액 비율 복원 · '+rateText(r.rate)+'</button><button type="button" data-act="service-rate">기타용역 수입만큼 입력</button><button type="button" data-act="zero-rate">0% 입력</button></div>'+
   '<div id="bs-preview" aria-live="polite"></div>';
 }
 function auditTable(rows){
  const list=auditRows(rows),diff=list.at(-1);
  return '<div class="bs-title"><h4>2026년 원본 비교 · 시뮬레이션 변경 전</h4><button data-act="compare" '+(!cloud()?'disabled':'')+'>전표 다시 조회</button></div>'+
   meta('계획과 손익 실적은 서로 다른 기준입니다. 거래처 전표는 수입차 부문만 비교합니다. 12월 추정액은 제외했습니다.')+ratesTable()+
   table(auditLabels,list.map(([label,...nums],i)=>'<tr class="'+(i===11?'total':'')+'"><th>'+label+'</th>'+nums.map((v,j)=>'<td class="'+([2,5].includes(j)&&Math.abs(v)>.01?'pf-minus':'')+'">'+([2,5].includes(j)?signed(v):fmt(v))+'</td>').join('')+'</tr>').join(''))+
   meta(status)+'<p>배부 후 브랜드·거래처별 예상 매출은 같은 원장을 나눈 금액입니다. 전표 차이를 실제 거래처 매출에 가산하지 않습니다.</p>'+
   (diff[6]!=null?'<a href="#/division-results?year=2026">부서별 실적에서 거래처별 전표 확인</a>':'');
 }
 function overview(){
  const [base,now]=totals(),removed=part(model.rows.filter(r=>r.off),period(),true);
  const off=model.rows.filter(r=>r.off).length;
  const a=add(group('brand'),r=>r[1][5]),b=add(group('party'),r=>r[1][5]);
  const ok=Math.abs(now[5]-a)<.01&&Math.abs(now[5]-b)<.01;
  return '<div class="pf-head"><div><b>M&amp;M통운㈜　/　운송사업부</b><h3>'+year()+'년 '+periods[selected()]+' 사업계획 시뮬레이션</h3></div><div class="pf-meta">'+esc(savedSource()?'저장된 원장 기준 · '+savedSource().stamp:notice())+'<br>2026년 1~11월 실적 · 12월은 10월과 11월 평균　/　원 · 공급가</div></div>'+
   '<div class="pf-kpis">'+[[5,'예상 매출'],[16,'매출원가'],[36,'판관비'],[64,'영업이익']].map(([k,label])=>card(label,base[k],now[k])).join('')+'</div>'+
   '<div class="bs-title"><strong class="'+(ok?'bs-ok':'pf-minus')+'">'+(ok?'예상 매출 일치':'예상 매출 차이 확인')+'</strong><span>브랜드별 '+fmt(a)+'　·　거래처별 '+fmt(b)+'　·　영업이익률 '+ratio(now[65])+'</span><span>운송 '+fmt(now.qty,1)+'대　·　항작업 '+fmt(now.port,1)+'대</span></div>'+
   '<div class="bs-title bs-sales"><span>본매출 '+fmt(Math.round(now[5])-Math.round(now.other))+'원 ＋ 기타매출 등 '+fmt(now.other)+'원 <small>본매출 대비 '+rateText(model.rate)+' · '+(config().rate==null?'1~11월 차액 기준':'직접 설정')+' · 추정액</small></span><button data-act="rate">기타매출 비율 조정</button></div>'+
   (off?'<div class="bs-alert"><b>'+off+'개 업무 제외</b>　기준 매출 '+fmt(removed[5])+'원 · 원가 '+fmt(removed[16])+'원 · 판관비 '+fmt(removed[36])+'원 제외　<button data-act="removed">비용별 확인</button> <button data-act="restore">모두 다시 포함</button></div>':'')+
   '<div class="bs-title"><span id="bs-audit-line"></span> <button data-tab="4">차이 확인</button></div>';
 }
 function monthTable(){
  const labels=['기간','매출 비중','기준 매출',...cols,'이익 증감'];
  const sum=part(model.rows,months)[5];
  const lines=calendar(model.rows);
  const quarters=lines.slice(12,16);
  balanceDisplay(quarters.map(r=>r.a),lines.at(-1).a);
  quarters.forEach((q,i)=>balanceDisplay(lines.slice(i*3,i*3+3).map(r=>r.a),q.a));
  const tr=({p,name,a,base})=>'<tr class="'+(p<=4?'total ':'')+(p===selected()?'bs-pick':'')+'"><th><button data-period="'+p+'">'+name+'</button><span class="bs-paper">'+name+'</span></th><td>'+ratio(sum?a[5]/sum:null)+'</td><td>'+fmt(base[5])+'</td>'+cells(a)+'<td>'+signed(a[64]-base[64])+'</td></tr>';
  return table(labels,[0,1,2,3].map(i=>lines.slice(i*3,i*3+3).map(tr).join('')+tr(lines[12+i])).join('')+tr(lines.at(-1)));
 }
 // The table and workbook share the source order and IDs. Filters only
 // affect visible rows; a quantity always addresses one work code.
 function planLines(rows){
  const portRows=rows.filter(r=>r.port),regularRows=rows.filter(r=>!r.port);
  const total=part(rows,period()),ports=part(portRows,period()),other=part(regularRows,period());
  const sales=[5,'other'];
  balanceDisplay([ports,other],total,sales);
  const lines=(items,target)=>{
   const list=items.map(r=>({r,unit:r.unit,a:part([r],period()),base:part([r],period(),true)}));
   balanceDisplay(list.map(x=>x.a),target,sales);
   return list;
  };
  const portLines=lines(portRows,ports),regular=lines(regularRows,other);
  // A rounding remainder in one department must stay within it, even
  // when the work is split between the port and transport sections.
  const admin=collect([...portLines,...regular],'unit').map(([,group])=>({
   items:group.map(x=>x.a),36:+add(group,x=>x.a[36]).toFixed(5)
  }));
  balanceDisplay(admin,total,[36]);
  for(const group of admin)balanceDisplay(group.items,group,[36]);
  if(portLines.length)ports.display[36]=add(portLines,line=>line.a.display[36]);
  return {ports,portRows,portLines,regular,total};
 }
 function planCells(a,b){
  const n={...a,...a.display};
  return [n[5],n[16],n[36],n[64],n[65],n.other,n[22],n[16]-n[22],a[5]-b[5],a[64]-b[64]]
   .map((v,i)=>'<td class="'+(v<0?'pf-minus':'')+'">'+(i===4?ratio(v):i>=8?signed(v):fmt(v))+'</td>').join('');
 }
 function inputValue(r){
  const base=baseQty(r);
  return percentMode&&base?+(100*(r.units/base-1)).toFixed(3):r.units;
 }
 function volumeField(r){
  if(r.off)return '<small>제외됨</small>';
  if(!editableVolume(r))return (r.unlinked?fmt(r.units,1):'')+'<small>'+(r.unlinked?'참고 · 부서 미연결':r.id?'대수·단가 확인':'원장 단독')+'</small>';
  const pct=percentMode&&!!baseQty(r);
  const caption=title(r)+' 연간 '+(pct?'증감률':'계획 대수');
  return '<div class="bs-volume-cell"><input type="number" data-volume="'+r.code+'" aria-label="'+esc(caption)+'" value="'+inputValue(r)+'" min="'+(pct?-100:0)+'" max="'+(pct?10000:1e10)+'" step="'+(pct||!Number.isInteger(r.units)?'any':1)+'" inputmode="'+(pct?'decimal':'numeric')+'">'+
   '<button type="button" data-revert="'+r.code+'" title="기준 대수 복원" aria-label="'+esc(title(r)+' 기준 대수 복원')+'" '+(r.edit.units!=null||r.edit.q!=null?'':'disabled')+'>복원</button></div>'+
   '<small class="'+(pct?'':'bs-paper')+'">'+fmt(r.units,1)+'대</small>';
 }
 function priceField(r,key){
  if(r.off||!r.id||r.unlinked||!editableVolume(r))return '<td>—</td>';
  const sale=key==='price',base=sale?r.pricing.basePrice:r.pricing.baseCost;
  const changed=r.edit[key]!=null||r.edit[sale?'s':'b']!=null;
  const label=esc(title(r)+' 연간 '+priceLabels[key]),value=priceText(r.pricing[key]);
  const restore=changed&&base!=null?'<button type="button" data-price-reset="'+key+'" data-line="'+r.code+'" aria-label="'+label+' 기준 복원">기준 '+fmt(base,2)+' ↺</button>':'';
  return '<td class="bs-price"><input type="text" inputmode="decimal" data-avg="'+key+'" data-line="'+r.code+'" aria-label="'+label+'" value="'+value+'" placeholder="직접 입력" autocomplete="off">'+
   '<small class="bs-paper">'+(value||'—')+'</small>'+restore+'</td>';
 }
 function priceTotals(rows){
  const groups=[['운송',rows.filter(r=>!r.port&&!r.exclude)],['항작업',rows.filter(r=>r.port)],['운송 외',rows.filter(r=>r.exclude)]]
   .map(([name,list])=>[name,averagePrices(list)]).filter(([,a])=>a.price!=null||a.cost!=null);
  return ['price','cost'].map(key=>'<td class="bs-average">'+(groups.map(([name,a])=>'<div>'+name+' '+fmt(a[key],2)+'</div>').join('')||'—')+'</td>').join('');
 }
 function jobHTML({r,a,base}){
  const name=brandName(r);
  const tag=r.off?'bs-off':r.port?'bs-port':'';
  const department=r.unlinked?r.site+' · 미연결':unitName(r);
  const iljin=year()===2027&&r.id&&isIljin(r)&&!r.unlinked;
  const count=baseQty(r);
  return '<tr data-work="'+r.code+'" class="'+tag+'"><th><label><input aria-label="'+esc(title(r)+' 포함')+'" type="checkbox" data-code="'+r.code+'" '+(r.off?'':'checked')+'><span>'+esc(department)+'</span></label></th>'+
   '<td class="bs-job"><b>'+esc(name)+'</b><small>'+(iljin?'부서 실적 배부':esc(r.party))+'</small></td>'+
   '<td class="bs-job"><b>'+esc(r.port?'PLS 항작업':r.job)+'</b><button data-edit="'+r.code+'">'+(r.off?'제외금액':'가정·비용')+'</button></td>'+
   '<td>'+fmt(count,1)+(iljin?'<small>대수 합계 제외</small>':r.exclude&&r.id?'<small>운송 외</small>':'')+'</td><td>'+volumeField(r)+'</td>'+
   priceField(r,'price')+priceField(r,'cost')+planCells(a,base)+'</tr>';
 }
 function planTotal(name,rows,a){
  const base=part(rows,period(),true),annual=part(rows,months),before=part(rows,months,true);
  const onlyPort=rows.every(r=>r.port);
  const refs=rows.filter(r=>r.unlinked&&!r.exclude&&!editableVolume(r));
  function counts(r,isBase){
   if(onlyPort)return '<td>'+fmt(r.port,1)+'</td>';
   const extra=add(refs,x=>isBase?baseQty(x):x.units);
   return '<td>'+fmt(r.qty,1)+(extra?'<small>미연결 포함 '+fmt(extra,1)+'</small>':'')+
    (before.port||annual.port?'<small>항작업 '+fmt(r.port,1)+'</small>':'')+'</td>';
  }
  return '<tr class="total"><th colspan="3">'+esc(name)+'</th>'+counts(before,true)+counts(annual,false)+priceTotals(rows)+planCells(a,base)+'</tr>';
 }
 function jobBody(){
  const rows=visible(),{ports,portRows,portLines,regular,total}=planLines(rows);
  if(!rows.length)return '<tr><td colspan="17">조건에 맞는 업무가 없습니다. 전체 보기를 선택하세요.</td></tr>';
  return portLines.map(jobHTML).join('')+
   (portRows.length?planTotal(filter?'항작업 선택 합계':'PLS 항작업 합계',portRows,ports):'')+
   regular.map(jobHTML).join('')+planTotal(filter||unitFilter?'표시 합계':'전체 합계',rows,total);
 }
 function jobs(){
  const rows=ordered(),depts=collect(rows,'unit'),brands=[...new Set(rows.filter(r=>r.id).map(r=>r.brand))];
  if(!depts.some(([id])=>String(id)===unitFilter))unitFilter='';
  if(!brands.includes(filter))filter='';
  const filters='<div class="pf-tools pf-settings"><label>부서 <select id="bs-unit"><option value="">전체 부서</option>'+depts.map(([id,items])=>'<option value="'+id+'" '+(String(id)===unitFilter?'selected':'')+'>'+esc(unitName(items[0]))+'</option>').join('')+'</select></label>'+
   '<label>브랜드 <select id="bs-filter"><option value="">전체 브랜드</option>'+brands.map(b=>'<option value="'+esc(b)+'" '+(filter===b?'selected':'')+'>'+esc(displayBrand(b))+'</option>').join('')+'</select></label>'+
   '<label><input type="checkbox" id="bs-hide" '+(hide?'checked':'')+'>제외한 업무 숨기기</label><button data-act="show-all">전체 보기</button>'+
   '<button data-act="links">부서 연결</button><button data-act="bulk" '+(visible().some(r=>!r.off)?'':'disabled')+'>표시 업무 일괄 증감</button></div>';
  const toolbar='<div class="pf-tools pf-settings bs-volume-tools"><label>'+year()+'년 입력 <select id="bs-qty-mode"><option value="qty">계획 대수</option><option value="pct" '+(percentMode?'selected':'')+'>기준 대비 증감률 (%)</option></select></label>'+
   '<button data-act="undo-volume" '+(undo?.after===config()?'':'disabled')+'>'+(undo?.restored&&undo.after===config()?'비교표 적용 취소':'직전 대수·단가 변경 취소')+'</button>'+
   '<button data-act="qty-save" class="primary">대수안 저장</button><button data-act="qty-load">대수안 불러오기</button><button data-act="qty-delete">저장본 삭제</button></div>';
  const labels=['포함 · 부서','브랜드 / 거래처','업무 구분','연간 기준','연간 '+(percentMode?'증감률 (%)':'계획 대수'),priceLabels.price,priceLabels.cost,'총매출','매출원가','판관비','영업이익','영업이익률','매출 중 기타 등','직접운송비','기타 원가','매출 증감','이익 증감'];
  return filters+toolbar+meta(priceRule)+
   '<div id="bs-qty-status" role="status" aria-live="polite">'+periods[selected()]+' 손익 · 연간 대수와 평균단가(원)를 입력하고 Enter 또는 Tab으로 반영하세요. 단가를 지우면 기준값으로 돌아갑니다.</div><div id="bs-volumes">'+table(labels,jobBody())+'</div>'+
   meta(adminRule+' 체크를 끄면 해당 업무의 기준 판관비도 제외합니다. 상단 합계는 전체 기준입니다.')+
   meta('평균단가는 연간 금액과 대수 기준이며 화면에는 소수 둘째 자리까지 표시합니다. 합계 행은 운송·항작업·운송 외 업무별로 대수를 가중한 평균입니다. 미연결·수량 없는 고정액은 단가 계산에서 제외합니다.');
 }
 function localVolume(action){
  const key='mm.profit.qty.v1.'+account+'.'+year();
  const message=(text,fail=false)=>{
   const status=q('#bs-qty-status');
   status.className=fail?'pf-minus':'bs-ok';status.textContent=text;
  };
  try{
   const raw=localStorage.getItem(key),label=year()+'년 이 브라우저의 대수안';
   if(action==='qty-save'){
    const values=quantityDraft(model.rows);
    if(!values.length){message('먼저 계획 대수를 조정하세요.',true);return;}
    if(raw&&!confirm(label+'을 현재 변경한 대수로 교체할까요?'))return;
    localStorage.setItem(key,JSON.stringify(values));
    message(label+'에 '+values.length+'개 업무의 대수를 저장했습니다. 단가·배부·제외 설정은 저장하지 않습니다.');
    return;
   }
   if(!raw){message(label+'이 없습니다.',true);return;}
   if(action==='qty-delete'){
    if(confirm(label+'만 삭제할까요? 현재 화면은 유지됩니다.')){
     localStorage.removeItem(key);message('이 브라우저에 저장한 대수안을 삭제했습니다.');
    }
    return;
   }
   const before=config(),after=loadQuantities(model.rows,before,JSON.parse(raw));
   if(!confirm(label+'을 불러와 포함 업무의 대수 변경을 교체할까요? 현재 단가와 비중은 유지됩니다.'))return;
   simulate(model,after);
   undo={before,after};cases.set(year(),after);draw();message(label+'을 불러왔습니다.');
  }catch(e){message(e instanceof DOMException?'브라우저 저장 공간과 권한을 확인하세요.':e.message,true);}
 }
 function applyInline(el,reset=false){
  const key=el.dataset.avg||el.dataset.priceReset;
  const code=key?el.dataset.line:reset?el.dataset.revert:el.dataset.volume;
  const row=model.rows.find(r=>r.code===code);
  if(!row||!editableVolume(row))return;
  const pct=percentMode&&!!baseQty(row),status=q('#bs-qty-status');
  const before=config(),draft=structuredClone(before);
  let updated;
  try{
   if(key){
    const value=reset?null:readPrice(el.value);
    if(value!=null&&el.defaultValue&&value===Number(el.defaultValue.replaceAll(',',''))){
     el.value=el.defaultValue;return;
    }
    changePrice(draft,row,key,value);
   }else{
    if(!reset&&(!el.checkValidity()||el.value===''))throw Error(pct?'증감률을 확인하세요.':'계획 대수는 0 이상의 정수로 입력하세요.');
    changeVolume(draft,row,reset?null:el.valueAsNumber,pct);
   }
   updated=simulate(model,draft);
  }catch(error){
   if(!reset)el.value=el.defaultValue;
   status.className='pf-minus';status.textContent=error.message;return;
  }
  model=updated;cases.set(year(),draft);undo={before,after:draft};updateScene();
  // Keep adjacent editors mounted while tabbing across quantity and rates.
  const body=q('#bs-volumes tbody'),next=document.createElement('tbody');
  next.innerHTML=jobBody();
  Array.from(body.rows).forEach((tr,i)=>{
   const fresh=next.rows[i];
   if(!tr.dataset.work){tr.innerHTML=fresh.innerHTML;return;}
   if(tr.dataset.work===code){
    for(let j=4;j<7;j++){
     if(tr.cells[j].innerHTML!==fresh.cells[j].innerHTML)tr.cells[j].innerHTML=fresh.cells[j].innerHTML;
    }
    if(!reset&&el.isConnected)el.value=el.defaultValue;
   }
   for(let j=7;j<tr.cells.length;j++){
    tr.cells[j].textContent=fresh.cells[j].textContent;
    tr.cells[j].className=fresh.cells[j].className;
   }
  });
  q('[data-act=undo-volume]').disabled=false;
  q('#bs-overview').innerHTML=overview();updateAudit();
  const changed=model.rows.find(r=>r.code===code),x=part([row],period()),y=part([changed],period());
  const detailBox=q('#bs-cost-detail');
  if(detailBox){
   detailBox.innerHTML=costDetail(model.rows.find(r=>r.code===editing));
   if(editing===code){
    const fields=key==='price'?['price','s']:key==='cost'?['cost','b']:['units','q'];
    for(const field of fields)q('#bs-form [name='+field+']').value=changed.edit[field]??'';
   }
  }
  status.className='bs-ok';
  status.textContent=title(row)+' · '+(key?priceLabels[key]+' '+fmt(changed.pricing[key],2)+'원':fmt(changed.units,1)+'대')+' 반영 · '+periods[selected()]+' 매출 '+signed(y[5]-x[5])+'원 · 원가 '+signed(y[16]-x[16])+'원 · 판관비 '+signed(y[36]-x[36])+'원 · 영업이익 '+signed(y[64]-x[64])+'원 · 이익률 '+ratio(x[65])+' → '+ratio(y[65]);
 }
 function content(){
  if(tab===0)return jobs();
  if(tab===3)return monthTable();
  if(tab===4)return auditTable(reconcile());
  const lines=group('party'),all=totals()[1];
  balanceDisplay(lines.map(r=>r[1]),all);
  return meta('부서 손익을 배부한 예상액입니다. 대수는 항작업과 운송을 합친 작업 건수입니다. 미분류 항목까지 포함해 합산합니다.')+
   table(['거래처','작업 대수',...cols],lines.map(([n,a])=>summary(n,a,'')).join('')+summary('전체 합계',all));
 }
 function controls(){
  const data=config();
  if(tool==='rate')return rateForm();
  if(tool==='weights'){
   const current=data.weights||weights(model.defaultWeights);
   return '<h4>월별 가중치 · 연간 합계 유지</h4>'+meta('초기에는 원장 월별 실적을 그대로 사용합니다. 가중치를 적용하면 각 업무의 연간 매출·비용·대수를 입력 비율로 나눕니다. 0인 달은 배분하지 않습니다.')+
    '<div class="bs-grid">'+months.map((m,i)=>field(m+'월','w'+i,current[i])).join('')+'</div><div id="bs-normal"></div>'+
    '<div class="pf-tools"><button type="button" data-act="uniform">균등 입력</button><button type="button" data-act="season">원장 월별로 복원</button></div>';
  }
  if(tool==='mix'){
   const mix=data.mix||weights(model.baseMix);
   return '<h4>PLS 항작업 배부</h4>'+meta('기본은 각 월의 네 브랜드 배송 대수 비율입니다. 직접 입력하면 같은 비율을 12개월의 항작업 대수·매출·원가·판관비에 적용합니다. 완성차 배송은 별도로 유지됩니다.')+
    '<div class="bs-grid">'+portBrands.map((b,i)=>field(b,'w'+i,mix[i])).join('')+'</div><div id="bs-normal"></div><button type="button" data-act="auto-mix">월별 대수 기준 복원</button>';
  }
  if(tool==='shares'){
   const defs=model.definitions.filter(g=>g.items.length>1);
   return '<h4>부서 내 업무별 배부 비중</h4>'+meta('기준 매출과 직접운송비는 기존 계획표의 월별 매출·매입 비중으로, 기타 원가와 기준 판관비는 매출 비중으로 나눕니다. 월별 비중이 없으면 연간 비중을 사용합니다. 표의 기본값은 연간 참고 비율(%)입니다. 체크한 부서는 입력값을 열 합계로 나눠 매월 적용합니다.')+
    meta(adminRule+' 직접 설정한 부서도 이 기준으로 재배부합니다. 양수인 금액만 비중에 사용합니다. 한쪽만 있으면 해당 비중을 쓰고 둘 다 없으면 기준 배부를 유지합니다. 필터로 가린 업무도 포함합니다.')+
    table(['부서 · 직접 설정','업무','매출','직접운송비','기타 원가·기준 판관비'],defs.map(g=>g.items.map((r,i)=>'<tr><th>'+(i?'':'<label><input type="checkbox" name="group'+g.unit+'" '+(g.inputs?'checked':'')+'>'+esc(units[g.unit])+'</label>')+'</th><td>'+esc(r.name)+'</td>'+['sale','buy','cost'].map(k=>'<td>'+field('',k+r.id,+(g.inputs?.[i][k]??r[k]).toFixed(6))+'</td>').join('')+'</tr>').join('')).join(''));
  }
  if(tool==='links'){
   return '<h4>기존 계획 업무와 손익 부서 연결</h4>'+meta('부서가 분명하지 않은 업무는 미연결로 둡니다. 연결할 때 해당 부서의 매출과 비용을 다시 배부합니다. 부서가 변경되면 해당 부서의 직접 배부 비중만 초기화됩니다.')+
    table(['거래처 · 업무','기존 계획 구분','손익 부서'],model.list.map(r=>'<tr><th>'+esc(r.party+' · '+r.brand+' · '+r.job)+'</th><td>'+esc(r.site)+'</td><td><select name="unit'+r.id+'">'+[-1,...departments].map(id=>'<option value="'+id+'" '+(id===r.unit?'selected':'')+'>'+esc(units[id]||'미연결')+'</option>').join('')+'</select></td></tr>').join(''));
  }
  const item=model.rows.find(r=>r.code===editing),edit=item?.edit||{};
  if(tool==='bulk'||item&&!item.off){
   const bulk=tool==='bulk';
   const price=(v,q)=>q?fmt(v/q,2)+'원':'대수 미입력';
   const qty=item&&baseQty(item);
   const box='<h4>'+(bulk?'표시 중인 포함 업무 일괄 증감':esc(title(item))+' · 연간 가정')+'</h4>'+
    (bulk?'':meta('기준 계획 수량 '+fmt(qty,1)+'대 · 본매출 평단 '+price(item.basis[5]/(1+model.reference.rate),qty)+' · 매입 평단 '+price(item.basis[22],qty)))+
    meta('매출 평단은 기타매출을 제외하고 입력하세요. 직접 입력한 값이 증감률보다 우선합니다. 대수나 단가를 바꾸면 본매출과 직접운송비를 같은 월별 대수 비중으로 나눕니다. '+adminRule)+
    '<div class="bs-grid">'+field('대수 증감 %','q',edit.q,-100,10000)+field('매출단가 %','s',edit.s,-100,10000)+field('매입단가 %','b',edit.b,-100,10000)+
    (bulk?'':field('계획 대수','units',edit.units)+field('본매출 평단','price',edit.price)+field('매입 평단','cost',edit.cost))+'</div>';
   if(bulk)return box;
   return box+'<div id="bs-cost-detail">'+costDetail(item)+'</div>';
  }
  return '<h4>'+(item?esc(title(item)):'제외한 업무 전체')+' · '+periods[selected()]+'</h4>'+breakdown(item?[item]:model.rows.filter(r=>r.off));
 }
 function costDetail(item){
  const a=item.adminAllocation;
  const share=a?meta(unitName(item)+' 연간 매출 비중 '+ratio(a.sale)+' · 매출원가 비중 '+ratio(a.cost)+' → 판관비 배부율 '+ratio(a.share)+' (매월 동일)'):'';
  return share+breakdown([item]);
 }
 function breakdown(items){
  const a=part(items,period(),true),b=part(items,period());
  return table(['손익 항목 · '+periods[selected()],'배부 기준','예상','증감'],expenseLines.filter(k=>a[k]||b[k]||[5,16,22,36,64].includes(k)).map(k=>'<tr class="'+(detail.includes(k)?'':'total')+'"><th>'+esc(labels[k])+'</th><td>'+fmt(a[k])+'</td><td>'+fmt(b[k])+'</td><td>'+signed(b[k]-a[k])+'</td></tr>').join(''));
 }
 function preview(){
  if(tool==='rate'){
   const v=q('#bs-form [name=allowance]').valueAsNumber/100,now=totals()[1];
   q('#bs-preview').textContent=Number.isFinite(v)&&v>-1?periods[selected()]+' 예상 매출 '+fmt(now.core*(1+v))+'원 · 기타매출 등 '+fmt(now.core*v)+'원 · 기존 예상 대비 '+signed(now.core*(v-model.rate))+'원':'반영률을 확인하세요.';
   return;
  }
  const bar=q('#bs-normal');
  if(!bar)return;
  const list=[...q('#bs-form').querySelectorAll('input[type=number]')].map(el=>Number(el.value));
  const sum=add(list,v=>v);
  bar.textContent=sum>0?'적용 비중　'+list.map((v,i)=>(tool==='mix'?portBrands[i]:i+1+'월')+' '+ratio(v/sum)).join('　'):'가중치 합계를 0보다 크게 입력하세요.';
 }
 function settings(kind,id){
  tool=kind;editing=id||'';
  const box=q('#bs-form');box.hidden=!kind;
  if(!kind){box.replaceChildren();return;}
  const readOnly=kind==='removed'||kind==='edit'&&config().off.has(editing);
  box.innerHTML='<div class="bs-title">'+(readOnly?'':'<button type="submit" class="primary">적용</button>')+'<button type="button" data-act="close">닫기</button><span role="alert"></span></div>'+controls();
  preview();box.scrollIntoView({block:'nearest'});
 }
 function draw(){
  if(!active||!live())return;
  const scroll=q('#bs-content .pf-scroll'),xy=[scroll?.scrollLeft||0,scroll?.scrollTop||0];
  const data=savedSource()?.ledger||ledger();
  if(!savedSource()&&stampData!==data){
   stampData=data;stamp=data?new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'';
  }
  const changed=data!==oldData;
  if(changed)invalidate();
  q('#br-export').disabled=true;
  try{
   if(!data||!plan)throw Error(!plan&&data&&cloud()?'기존 매출 계획표를 확인하지 못했습니다. 손익원장을 다시 조회하세요.':notice()||'손익원장26과 기존 계획표를 불러오고 있습니다.');
   if(!reference)reference=readActuals(data);
   oldData=data;model=simulate(prepare(reference,plan,config(),year()),config());
   root.innerHTML='<div id="bs-overview">'+overview()+'</div><div class="pf-tools pf-settings bs-actions"><button data-act="weights">월별 가중치 · '+(model.weights?'직접 설정':'원장 기준')+'</button><button data-act="mix">항작업 비중</button><button data-act="shares">부서 배부 비중</button><button data-act="reset">시뮬레이션 초기화</button><button data-act="refresh">원장 새로고침</button></div>'+
    '<div class="bs-tabs" role="group" aria-label="예상 실적 보기">'+[0,2,3,4].map(i=>'<button data-tab="'+i+'" aria-pressed="'+(tab===i)+'">'+choices[i]+'</button>').join('')+'</div>'+
    '<form id="bs-form" class="pf-settings" hidden></form><div id="bs-content">'+content()+'</div>'+
    meta('금액은 원 단위로 표시하며 매출과 판관비의 반올림 차이는 소수 부분이 큰 순서로 배분합니다. 대수는 기존 계획표 기준이며 브랜드·거래처별 예상액은 부서 실적을 배부한 추정치입니다. 원본은 변경되지 않습니다. 대수안 저장은 이 브라우저의 계정별 대수만 보관합니다. 2027년 전체 가정은 위의 서버 저장 기능으로 보관할 수 있습니다.');
   q('#br-export').disabled=false;q('#br-meeting').disabled=false;
   tool='';editing='';
   const grid=q('#bs-content .pf-scroll');if(grid){grid.scrollLeft=xy[0];grid.scrollTop=xy[1];}
   if(!cloud())status='브라우저 원장 · 거래처 전표는 구글시트에서만 확인할 수 있습니다.';
   else if(!status)compare();
   updateAudit();
  }catch(e){
   model=null;q('#br-meeting').disabled=true;root.innerHTML='<p role="status">'+esc(e.message)+'</p><button data-act="refresh">원장 다시 조회</button>';
  }
  updateScene();
 }
 function commit(draft){
  simulate(prepare(reference,plan,draft,year()),draft);
  cases.set(year(),draft);draw();
 }
 root.oninput=event=>{
  if(event.target.matches('[data-volume],[data-avg]'))return;
  if(tool==='shares'&&event.target.type==='number'){
   const id=Number(event.target.name.replace(/\D/g,''));
   const unit=model.list.find(r=>r.id===id)?.unit;
   q('#bs-form').elements.namedItem('group'+unit).checked=true;
  }
  preview();
 };
 root.onsubmit=e=>{
  e.preventDefault();if(!live()||covered()||!model)return;
  const f=e.target,draft=structuredClone(config());
  try{
   if(tool==='rate'){
    const rate=read(f,'allowance');
    draft.rate=rate===+(model.reference.rate*100).toFixed(8)?null:rate;
   }
   if(tool==='weights'||tool==='mix')draft[tool]=(tool==='weights'?months:portBrands).map((_,i)=>read(f,'w'+i));
   if(tool==='shares'){
    draft.shares={};
    for(const g of model.definitions)if(f.elements.namedItem('group'+g.unit)?.checked){
     draft.shares[g.unit]=g.items.map(({id})=>({id,sale:read(f,'sale'+id),buy:read(f,'buy'+id),cost:read(f,'cost'+id)}));
    }
   }
   if(tool==='links'){
    for(const r of model.list){
     const unit=+f.elements.namedItem('unit'+r.id).value;
     if(unit===r.unit)continue;
     if(r.id===5&&unit===-1)throw Error('항작업 합계를 배부할 부서를 선택하세요.');
     delete draft.shares[unit];delete draft.shares[r.unit];draft.links[r.id]=unit;
    }
   }
   if(tool==='edit'||tool==='bulk'){
    const rows=tool==='bulk'?visible().filter(r=>!r.off):model.rows.filter(r=>r.code===editing&&!r.off);
    for(const r of rows){
     const edit=tool==='bulk'?{...draft.edits[r.code]}:{};
     for(const [key,abs] of [['q','units'],['s','price'],['b','cost']]){
      const val=read(f,key,true),manual=tool==='edit'?read(f,abs,true):null;
      if(abs==='units'&&manual!=null&&!Number.isSafeInteger(manual))throw Error('계획 대수는 정수로 입력하세요.');
      if(manual!=null)edit[abs]=manual;
      else if(val!=null){edit[key]=val;delete edit[abs];}
     }
     draft.edits[r.code]=edit;
    }
   }
   commit(draft);
  }catch(error){f.querySelector('[role=alert]').textContent=error.message;}
 };
 root.onkeydown=e=>{
  if(!e.target.matches('[data-volume],[data-avg]'))return;
  if(e.key==='Enter'){e.preventDefault();e.target.blur();}
  if(e.key==='Escape'){e.preventDefault();e.target.value=e.target.defaultValue;e.target.blur();}
 };
 root.onchange=e=>{
  if(!live()||covered()||!model)return;
  const el=e.target,draft=structuredClone(config());
  if(el.matches('[data-volume],[data-avg]')){applyInline(el);return;}
  if(el.id==='bs-unit'){unitFilter=el.value;q('#bs-content').replaceChildren();draw();return;}
  if(el.id==='bs-qty-mode'){percentMode=el.value==='pct';draw();return;}
  if(el.dataset.code){
   const code=el.dataset.code;
   if(el.checked)draft.off.delete(code);else draft.off.add(code);
   try{commit(draft);}catch(e){el.checked=!el.checked;alert(e.message);}return;
  }
  if(el.id==='bs-filter'){filter=el.value;q('#bs-content').replaceChildren();draw();}
  if(el.id==='bs-hide'){hide=el.checked;draw();}
 };
 root.onclick=e=>{
  const button=e.target.closest('button');if(!button||!live()||covered())return;
  const {act,tab:next,edit,period:p}=button.dataset;
  if(act==='refresh'&&savedSource()&&model){alert('저장 기준이 고정되어 있습니다. 최신 원장으로 새로 시작한 뒤 새로고침하세요.');return;}
  if(act==='refresh'){refresh();return;}
  if(!model)return;
  if(p!=null){q('#br-period').value=p;draw();return;}
  if(button.matches('[data-revert],[data-price-reset]')){applyInline(button,true);return;}
  if(act==='undo-volume'&&undo?.after===config()){cases.set(year(),undo.before);undo=null;draw();return;}
  if(next!=null){tab=+next;q('#bs-content').replaceChildren();draw();return;}
  if(act==='show-all'){unitFilter='';filter='';hide=false;q('#bs-content').replaceChildren();draw();return;}
  if(edit){settings('edit',edit);return;}
  if(!act)return;
  if(act.startsWith('qty-')){localVolume(act);return;}
  if(act==='compare'){compare();return;}
  if(act==='close'){settings('');return;}
  if(act==='uniform'){for(const input of q('#bs-form').querySelectorAll('input'))input.value=1;preview();return;}
  const draft=structuredClone(config());
  if(act==='reset'){if(confirm('선택 연도에 적용한 회사 양식·직접 입력·판관비·배부 비중·가중치·업무 제외·증감 가정을 모두 초기화할까요? 저장한 버전은 유지됩니다.')){filter='';hide=false;unitFilter='';undo=null;commit(emptyCase());}return;}
  if(act==='auto-rate'){draft.rate=null;commit(draft);return;}
  if(act==='service-rate'||act==='zero-rate'){
   q('#bs-form [name=allowance]').value=act==='zero-rate'?0:+(100*model.reference.service/model.reference.core).toFixed(8);
   preview();return;
  }
  if(act==='restore'){draft.off.clear();commit(draft);return;}
  if(act==='season'){draft.weights=null;commit(draft);return;}
  if(act==='auto-mix'){draft.mix=null;commit(draft);return;}
  settings(act);
 };
 function download(){
  if(!model||!live()||covered())return;
  const X=globalThis.XLSX,wb=X.utils.book_new();
  const append=(name,rows)=>{
   const ws=X.utils.aoa_to_sheet(rows);
   ws['!cols']=Array.from({length:Math.max(...rows.map(r=>r.length))},(_,i)=>({wch:i<3?26:20}));
   for(const cell of Object.values(ws))if(cell?.t==='n')cell.z='#,##0.##;[Red](#,##0.##);0';
   X.utils.book_append_sheet(wb,ws,name);
  };
  const [base,now]=totals(),name=year()+'년 '+periods[selected()]+' 사업계획 시뮬레이션';
  const headings=[...cols.slice(0,-1),'영업이익률 (%)'];
  const nums=a=>[...values(a).slice(0,-1),a[65]==null?null:a[65]*100];
  const jobRows=ordered().map(r=>{
   const ref=part([r],period(),true),a=part([r],period());
   const p=r.id&&!r.off&&!r.unlinked&&editableVolume(r)?r.pricing:null;
   return [r.unlinked?r.site+' · 미연결':unitName(r),brandName(r),r.party,r.port?'PLS 항작업':r.job,r.off?'제외':r.unlinked?'미연결':'포함',
    baseQty(r),r.units,r.port?'항작업':r.exclude?'운송 외':'운송',a.qty,a.port,...nums(a),ref[5],ref[16],ref[36],ref[64],
    p?.basePrice,p?.baseCost,p?.price,p?.cost,p?.buyQty,a[16]];
  });
  const header=['부서','브랜드','거래처','업무 구분','반영','연간 기준 대수','연간 계획 대수','대수 구분','기간 운송','기간 항작업',...headings,'기준 매출','기준 원가','기준 판관비','기준 이익',
   '기준 매출 평균단가','기준 매입 평균단가','연간 매출 평균단가','연간 매입 평균단가','연간 매입 대수','기간 매출원가'];
  const sum=['전체 합계',null,null,null,null,null,null,null,now.qty,now.port,...nums(now),base[5],base[16],base[36],base[64],null,null,null,null,null,now[16]];
  append('매출·손익 기준표',[[name,notice()],['2026년 1~11월 실적 및 10·11월 평균으로 추정한 12월 · 공급가 원 · 업무별 배부 추정'],header,...jobRows,sum]);
  const ws=wb.Sheets['매출·손익 기준표'];
  ws['!autofilter']={ref:'A3:'+X.utils.encode_col(header.length-1)+(jobRows.length+3)};
  append('거래처별',[[name,'부서 실적 배부 추정'],['거래처','기준 매출',...headings],...group('party').map(([n,a,b])=>[n,b[5],...nums(a)]),['합계',base[5],...nums(now)]]);
  append('월별 및 분기별',[['기간','입력 가중치','기준 매출',...headings,'이익 증감'],...calendar(model.rows).map(({name,p,a,base})=>[name,p>4?model.weights?config().weights[p-5]:'원장 기준':null,base[5],...nums(a),a[64]-base[64]])]);
  const excluded=part(model.rows.filter(r=>r.off),period(),true);
  append('손익 세부',[['항목','기준','제외 업무 기준액','예상','증감'],...expenseLines.map(k=>[labels[k],base[k],excluded[k],now[k],now[k]-base[k]])]);
  const ref=model.reference;
  append('기타매출 등',[['운송사업부 · 1~11월', '금액 또는 비율'],['손익 매출',ref.gross],['기존 브랜드 계획 매출',ref.core],['차액',ref.gross-ref.core],['원장 기타용역 수입 (참고)',ref.service],['기본 비율 (%)',ref.rate*100],['적용 비율 (%)',model.rate*100,config().rate==null?'차액 기준':'직접 설정'],['계획 매출 합계에 이미 포함된 추정액입니다. 수입차 전표 차액은 별도 가산하지 않습니다.'],[],['기간','본매출','기타매출 등','예상 매출'],...calendar(model.rows).map(({name,a})=>[name,a.core,a.other,a[5]])]);
  append('원장 대조',[['원본 간 비교 · 배부 전',status],auditLabels,...auditRows(reconcile())]);
  const sharePct=v=>v==null?null:v*100;
  append('배부와 가정',[
   ['항작업',...portBrands],['방식',config().mix?'직접 설정':'월별 대수'],
   ['입력 또는 연간 참고 비중',...(config().mix||weights(model.baseMix))],[],
   ['부서','업무','계산 기준','매출','직접운송비','기타 원가·기준 판관비'],
   ...model.definitions.flatMap(g=>g.items.map((r,i)=>{
    const a=g.inputs?.[i]||r;
    return [units[g.unit],r.name,g.inputs?'직접 설정':'월별 자동 · 연간 참고 %',a.sale,a.buy,a.cost];
   })),[],
   ['부서','업무','대수 증감 %','매출단가 증감 %','매입단가 증감 %','대수 입력','본매출 평단','매입 평단','업무 코드'],
   ...model.rows.map(r=>[unitName(r),title(r),...['q','s','b','units','price','cost'].map(k=>r.edit[k]??null),r.code]),[],
   ...(year()===2027?scene.info():[]),[priceRule],[adminRule],['재배부 부서','업무','연간 매출 비중 (%)','연간 원가 비중 (%)','판관비 배부율 (%)'],
   ...ordered().filter(r=>r.adminAllocation).map(r=>{
    const a=r.adminAllocation;
    return [unitName(r),title(r),sharePct(a.sale),sharePct(a.cost),sharePct(a.share)];
   })
  ]);
  if(year()===2027&&!selected())append('부서별 월 손익',monthlyData(liveMeeting(model,year())));
  X.writeFile(wb,name+'.xlsx',{compression:true});
 }
 return {
  set(enabled,source){
   active=enabled;root.hidden=!enabled;
   latest=source;
   const origin=savedSource()?.plan||source;
   if(origin!==plan){plan=origin;invalidate();}
   if(enabled)draw();else updateScene();
  },
  download,compare,
  basis:()=>active&&model?{reference,plan}:null,
  restore(draft){
   const before=config(),key=year();
   undo={before,after:draft,restored:true};
   cases.set(key,draft);
   tab=0;filter='';unitFilter='';hide=false;percentMode=false;
   return ()=>{if(cases.get(key)===draft){cases.set(key,before);undo=null;}};
  },
  meeting(){
   if(!active||!model||!live()||covered()||year()!==2027)return null;
   return {...liveMeeting(model,year()),origin:scene.label()};
  },
  applyExpense(rule){
   if(!active||year()!==2027||!live()||covered()||!model)throw Error('2027년 손익 실적 기반 시뮬레이션을 먼저 여세요.');
   const draft=structuredClone(config());
   draft.adjust=[...(draft.adjust||[]),rule];
   commit(draft);
  },
  bridge(unit=37){
   if(!active||!model||!live())return null;
   const {rows,baseline,calendar}=unitSeries(model,unit);
   const before=part(rows,period(),true),after=part(rows,period());
   return {year:year(),period:selected(),impact:{label:units[unit]+' · '+(year()===2027?scene.label():'원장 기반 시뮬레이션'),sale:after[5]-before[5],buy:after[16]-before[16],
    baseline,calendar,excluded:rows.filter(r=>r.off).length,weighted:!!model.weights}};
  }
 };
}
