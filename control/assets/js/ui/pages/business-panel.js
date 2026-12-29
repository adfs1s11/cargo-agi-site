import {esc} from '../../core/utils.js';
import {units,labels} from './profit-form.js';
import {detail,months} from './profit-model.js';
import {periods,span} from './expense-model.js';
import {add,emptyCase,readActuals,prepare,simulate,summarize,departments,portBrands,compact,collect,audit} from './business-forecast.js';

const fmt=(v,d=0)=>v==null?'—':(Math.abs(v)<.5/10**d?0:v).toLocaleString('ko-KR',{maximumFractionDigits:d});
const signed=v=>(v>=.5?'+':'')+fmt(v);
const rateText=r=>fmt(100*r,4)+'%';
const ratio=v=>v==null?'—':fmt(100*v,2)+'%';
const part=(rows,period,base=false)=>summarize(rows,period,base?'base':'next');
const values=a=>[a[5],a.other,a[22],a[16]-a[22],a[36],a[64],a[65]];
const cols=['매출 합계','그중 기타 등','직접운송비','기타 원가','판관비','영업이익','이익률'];
// Round for display only. Distribute remaining won by fractional part so
// adding visible sales reproduces the displayed subtotal exactly.
function balanceDisplay(lines,target){
 if(!lines.length)return;
 for(const k of [5,'other']){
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
const title=r=>r.port?'PLS 항작업 · '+r.brand:r.brand+' · '+r.job;
const read=(f,k,nullable=false)=>{
 const input=f.elements.namedItem(k);
 if(!input||!input.checkValidity()||input.value===''&&!nullable)throw Error('입력한 숫자와 범위를 확인하세요.');
 return input.value===''?null:input.valueAsNumber;
};
const choices=['업무별','브랜드별','거래처별','월별·분기별','원장 대조'];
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

export function businessPanel(host,{allowed,ledger,division,cloud,refresh,notice}){
 const root=host.querySelector('#br-pnl'),q=s=>host.querySelector(s),val=s=>+q(s).value;
 const cases=new Map();
 let active=false,tab=0,model=null,plan=null,reference=null,oldData=null,journal=null,status='',serial=0,editing='',tool='',filter='',hide=false;
 const selected=()=>val('#br-period'),year=()=>val('#br-year'),period=()=>span(selected());
 const config=()=>{if(!cases.has(year()))cases.set(year(),emptyCase());return cases.get(year());};
 const live=()=>host.isConnected&&allowed();
 const covered=()=>host.closest('.pf-masked');
 const visible=()=>model.rows.filter(r=>(!filter||r.brand===filter)&&(!hide||!r.off));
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
   meta('기본 비율은 (손익 매출 − 기존 브랜드 계획 매출) ÷ 기존 브랜드 계획 매출입니다. 원장 매출을 1 + 기본 비율로 나눠 본매출을 구합니다. 예상 매출은 조정한 본매출 × (1 + 적용 비율)입니다. 원가와 판관비는 비율을 바꿔도 유지합니다.')+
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
  return '<div class="pf-head"><div><b>M&amp;M통운㈜　/　운송사업부</b><h3>'+year()+'년 '+periods[selected()]+' 사업계획 시뮬레이션</h3></div><div class="pf-meta">'+esc(notice())+'<br>2026년 1~11월 실적 · 12월은 10월과 11월 평균　/　원 · 공급가</div></div>'+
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
 function rowHTML(row,a){
  const ref=part([row],period(),true);
  return '<tr class="'+(row.off?'bs-off':row.port?'bs-port':'')+'"><th><label><input aria-label="'+esc(title(row)+' 포함')+'" type="checkbox" data-code="'+row.code+'" '+(row.off?'':'checked')+'><span>'+esc(title(row))+'</span></label><small>'+esc(row.party+' · '+unitName(row))+'</small>'+
   (row.off?'<small>제외됨 · 기준 매출 '+fmt(ref[5])+'</small>':row.unlinked?'<small class="pf-warn">손익 미연결 · 대수만 참고</small>':Object.keys(row.edit).length?'<small>가정 변경</small>':'')+'</th><td>'+fmt(a.qty+a.port,1)+'</td>'+cells(a)+'<td><button data-edit="'+row.code+'">'+(row.off?'제외금액':'가정·비용')+'</button></td></tr>';
 }
 function jobs(){
  const rows=visible(),ports=rows.filter(r=>r.port),rest=rows.filter(r=>!r.port);
  const all=part(rows,period()),port=part(ports,period()),other=part(rest,period());
  balanceDisplay([port,other],all);
  const render=(items,total)=>{
   const lines=items.map(r=>part([r],period()));
   balanceDisplay(lines,total);
   return items.map((r,i)=>rowHTML(r,lines[i])).join('');
  };
  const subtotal=(label,total)=>summary(label,total).replace('</tr>','<td></td></tr>');
  const brands=[...new Set(model.rows.map(r=>r.brand))];
  const top='<div class="pf-tools pf-settings"><label>업무 찾기 <select id="bs-filter"><option value="">전체 브랜드</option>'+brands.map(b=>'<option '+(filter===b?'selected':'')+'>'+esc(b)+'</option>').join('')+'</select></label><label><input type="checkbox" id="bs-hide" '+(hide?'checked':'')+'>제외한 업무 숨기기</label><button data-act="bulk">표시 업무 일괄 증감</button><button data-act="links">부서 연결</button></div>';
  return top+meta('포함 체크를 끄면 해당 업무의 매출과 직접운송비, 기타 원가, 판관비가 함께 빠집니다. 필터는 아래 표에만 적용됩니다.')+
   table(['포함 · 브랜드 / 업무','대수',...cols,'세부'],render(ports,port)+(ports.length?subtotal(filter?'항작업 선택 합계':'PLS 항작업 합계',port):'')+render(rest,other)+subtotal(filter?'표시 합계':'전체 합계',all))+
   meta('항작업 대수는 완성차 배송과 분리합니다. GM 관리·일진은 대수 합계에서 제외합니다. 미연결 업무의 금액은 부서 원장에 그대로 남으며 부서 연결에서 조정할 수 있습니다.');
 }
 function content(){
  if(tab===0)return jobs();
  if(tab===3)return monthTable();
  if(tab===4)return auditTable(reconcile());
  const key=tab===1?'brand':'party',lines=group(key),all=totals()[1];
  balanceDisplay(lines.map(r=>r[1]),all);
  return meta('부서 손익을 배부한 예상액입니다. 대수는 항작업과 운송을 합친 작업 건수입니다. 미분류 항목까지 포함해 합산합니다.')+
   table([tab===1?'브랜드':'거래처','작업 대수',...cols],lines.map(([n,a])=>summary(n,a,'')).join('')+summary('전체 합계',all));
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
   return '<h4>부서 내 업무별 배부 비중</h4>'+meta('월별 기존 계획표의 매출·매입 비중으로 매출·직접운송비를 나눕니다. 나머지 원가와 판관비 등은 매출 비중을 사용합니다. 월별 비중이 없으면 연간 비중을 우선 사용합니다. 표시한 기본값은 연간 참고 비율(%)입니다. 직접 설정할 부서만 체크하면 해당 열 합계로 나눈 비중을 매월 적용합니다.')+
    table(['부서 · 직접 설정','업무','매출','직접운송비','기타 원가·판관비'],defs.map(g=>g.items.map((r,i)=>'<tr><th>'+(i?'':'<label><input type="checkbox" name="group'+g.unit+'" '+(g.inputs?'checked':'')+'>'+esc(units[g.unit])+'</label>')+'</th><td>'+esc(r.name)+'</td>'+['sale','buy','cost'].map(k=>'<td>'+field('',k+r.id,+(g.inputs?.[i][k]??r[k]).toFixed(6))+'</td>').join('')+'</tr>').join('')).join(''));
  }
  if(tool==='links'){
   return '<h4>기존 계획 업무와 손익 부서 연결</h4>'+meta('부서가 분명하지 않은 업무는 미연결로 둡니다. 연결할 때 해당 부서의 매출과 비용을 다시 배부합니다. 부서가 변경되면 해당 부서의 직접 배부 비중만 초기화됩니다.')+
    table(['거래처 · 업무','기존 계획 구분','손익 부서'],model.list.map(r=>'<tr><th>'+esc(r.party+' · '+r.brand+' · '+r.job)+'</th><td>'+esc(r.site)+'</td><td><select name="unit'+r.id+'">'+[-1,...departments].map(id=>'<option value="'+id+'" '+(id===r.unit?'selected':'')+'>'+esc(units[id]||'미연결')+'</option>').join('')+'</select></td></tr>').join(''));
  }
  const item=model.rows.find(r=>r.code===editing),edit=item?.edit||{};
  if(tool==='bulk'||item&&!item.off){
   const bulk=tool==='bulk';
   const price=(v,q)=>q?fmt(v/q,2)+'원':'대수 미입력';
   const qty=item&&add(item.qty,v=>v),bq=item&&add(item.bq,v=>v);
   const box='<h4>'+(bulk?'표시 중인 포함 업무 일괄 증감':esc(title(item))+' · 연간 가정')+'</h4>'+
    (bulk?'':meta('기준 계획 수량 '+fmt(qty,1)+'대 · 본매출 평단 '+price(item.basis[5]/(1+model.reference.rate),qty)+' · 매입 평단 '+price(item.basis[22],bq)))+
    meta('매출 평단에는 기타매출 등을 제외한 단가를 입력하세요. 변경은 연간 기준이며 월·분기에 함께 적용됩니다. 대수 증감은 매출과 직접운송비에 적용하고 그 외 원가와 판관비는 유지합니다. 직접 입력한 값이 증감률보다 우선합니다.')+
    '<div class="bs-grid">'+field('대수 증감 %','q',edit.q,-100,10000)+field('매출단가 %','s',edit.s,-100,10000)+field('매입단가 %','b',edit.b,-100,10000)+
    (bulk?'':field('계획 대수','units',edit.units)+field('본매출 평단','price',edit.price)+field('매입 평단','cost',edit.cost))+'</div>';
   if(bulk)return box;
   return box+breakdown([item]);
  }
  return '<h4>'+(item?esc(title(item)):'제외한 업무 전체')+' · '+periods[selected()]+'</h4>'+breakdown(item?[item]:model.rows.filter(r=>r.off));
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
  const data=ledger();
  const changed=data!==oldData;
  if(changed)invalidate();
  q('#br-export').disabled=true;
  try{
   if(!data||!plan)throw Error(!plan&&data&&cloud()?'기존 매출 계획표를 확인하지 못했습니다. 손익원장을 다시 조회하세요.':notice()||'손익원장26과 기존 계획표를 불러오고 있습니다.');
   if(!reference)reference=readActuals(data);
   oldData=data;model=simulate(prepare(reference,plan,config()),config());
   root.innerHTML=overview()+'<div class="pf-tools pf-settings bs-actions"><button data-act="weights">월별 가중치 · '+(model.weights?'직접 설정':'원장 기준')+'</button><button data-act="mix">항작업 비중</button><button data-act="shares">부서 배부 비중</button><button data-act="reset">시뮬레이션 초기화</button><button data-act="refresh">원장 새로고침</button></div>'+
    '<div class="bs-tabs" role="group" aria-label="예상 실적 보기">'+choices.map((v,i)=>'<button data-tab="'+i+'" aria-pressed="'+(tab===i)+'">'+v+'</button>').join('')+'</div>'+
    '<form id="bs-form" class="pf-settings" hidden></form><div id="bs-content">'+content()+'</div>'+
    meta('금액은 원 단위로 표시하며 매출 행의 반올림 차이는 소수 부분이 큰 순서로 배분합니다. 대수는 기존 계획표 기준이며 브랜드·거래처별 예상액은 부서 실적을 배부한 추정치입니다. 원본은 변경되지 않습니다. 변경한 가정은 이 화면의 계획 연도별로 유지하며 비교표 엑셀로 보관할 수 있습니다.');
   q('#br-export').disabled=false;
   tool='';editing='';
   const grid=q('#bs-content .pf-scroll');if(grid){grid.scrollLeft=xy[0];grid.scrollTop=xy[1];}
   if(!cloud())status='브라우저 원장 · 거래처 전표는 구글시트에서만 확인할 수 있습니다.';
   else if(!status)compare();
   updateAudit();
  }catch(e){
   model=null;root.innerHTML='<p role="status">'+esc(e.message)+'</p><button data-act="refresh">원장 다시 조회</button>';
  }
 }
 function commit(draft){
  simulate(prepare(reference,plan,draft),draft);
  cases.set(year(),draft);draw();
 }
 root.oninput=event=>{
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
 root.onchange=e=>{
  if(!live()||covered()||!model)return;
  const el=e.target,draft=structuredClone(config());
  if(el.dataset.code){
   const code=el.dataset.code;
   if(el.checked)draft.off.delete(code);else draft.off.add(code);
   commit(draft);return;
  }
  if(el.id==='bs-filter'){filter=el.value;draw();}
  if(el.id==='bs-hide'){hide=el.checked;draw();}
 };
 root.onclick=e=>{
  const button=e.target.closest('button');if(!button||!live()||covered())return;
  const {act,tab:next,edit,period:p}=button.dataset;
  if(act==='refresh'){refresh();return;}
  if(!model)return;
  if(p!=null){q('#br-period').value=p;draw();return;}
  if(next!=null){tab=+next;draw();return;}
  if(edit){settings('edit',edit);return;}
  if(!act)return;
  if(act==='compare'){compare();return;}
  if(act==='close'){settings('');return;}
  if(act==='uniform'){for(const input of q('#bs-form').querySelectorAll('input'))input.value=1;preview();return;}
  const draft=structuredClone(config());
  if(act==='reset'){if(confirm('선택 연도의 배부 비중·가중치·업무 제외·증감 가정을 모두 초기화할까요?')){filter='';hide=false;commit(emptyCase());}return;}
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
  const jobRows=rows=>rows.map(r=>{
   const ref=part([r],period(),true),a=part([r],period());
   return [unitName(r),r.party,title(r),r.off?'제외':'포함',a.qty+a.port,...nums(a),ref[5],ref[16],ref[36],ref[64]];
  });
  const jobHeader=['부서','거래처','업무','반영','작업 대수',...headings,'기준 매출','기준 원가','기준 판관비','기준 이익'];
  const subtotal=(a,b)=>['합계',null,null,null,a.qty+a.port,...nums(a),b[5],b[16],b[36],b[64]];
  const ports=model.rows.filter(r=>r.port);
  append('업무별',[[name,notice()],['2026년 손익 1~11월 및 10·11월 평균으로 추정한 12월 · 공급가 원 · 업무별 배부 추정'],jobHeader,...jobRows(model.rows),subtotal(now,base)]);
  append('PLS 항작업',[jobHeader,...jobRows(ports),subtotal(part(ports,period()),part(ports,period(),true))]);
  for(const k of ['brand','party'])append(k==='brand'?'브랜드별':'거래처별',[[name,'부서 실적 배부 추정'],[k==='brand'?'브랜드':'거래처','기준 매출',...headings],...group(k).map(([n,a,b])=>[n,b[5],...nums(a)]),['합계',base[5],...nums(now)]]);
  append('월별 및 분기별',[['기간','입력 가중치','기준 매출',...headings,'이익 증감'],...calendar(model.rows).map(({name,p,a,base})=>[name,p>4?model.weights?config().weights[p-5]:'원장 기준':null,base[5],...nums(a),a[64]-base[64]])]);
  const excluded=part(model.rows.filter(r=>r.off),period(),true);
  append('손익 세부',[['항목','기준','제외 업무 기준액','예상','증감'],...expenseLines.map(k=>[labels[k],base[k],excluded[k],now[k],now[k]-base[k]])]);
  const ref=model.reference;
  append('기타매출 등',[['운송사업부 · 1~11월', '금액 또는 비율'],['손익 매출',ref.gross],['기존 브랜드 계획 매출',ref.core],['차액',ref.gross-ref.core],['원장 기타용역 수입 (참고)',ref.service],['기본 비율 (%)',ref.rate*100],['적용 비율 (%)',model.rate*100,config().rate==null?'차액 기준':'직접 설정'],['계획 매출 합계에 이미 포함된 추정액입니다. 수입차 전표 차액은 별도 가산하지 않습니다.'],[],['기간','본매출','기타매출 등','예상 매출'],...calendar(model.rows).map(({name,a})=>[name,a.core,a.other,a[5]])]);
  append('원장 대조',[['원본 간 비교 · 배부 전',status],auditLabels,...auditRows(reconcile())]);
  append('배부와 가정',[['항작업',...portBrands],['방식',config().mix?'직접 설정':'월별 대수'],['입력 또는 연간 참고 비중',...(config().mix||weights(model.baseMix))],[],['부서','업무','계산 기준','매출','직접운송비','나머지 비용'],...model.definitions.flatMap(g=>g.items.map((r,i)=>{const a=g.inputs?.[i]||r;return [units[g.unit],r.name,g.inputs?'직접 설정':'월별 자동 · 연간 참고 %',a.sale,a.buy,a.cost];})),[],['부서','업무','대수 증감 %','매출단가 증감 %','매입단가 증감 %','대수 입력','본매출 평단','매입 평단'],...model.rows.map(r=>[unitName(r),title(r),...['q','s','b','units','price','cost'].map(k=>r.edit[k]??null)])]);
  X.writeFile(wb,name+'.xlsx',{compression:true});
 }
 return {
  set(enabled,source){
   active=enabled;root.hidden=!enabled;
   if(source!==plan){plan=source;invalidate();}
   if(enabled)draw();
  },
  download,compare,
  bridge(){
   if(!active||!model||!live())return null;
   const [before,after]=totals();
   return {year:year(),period:selected(),impact:{label:'원장 기반 시뮬레이션',sale:after[5]-before[5],buy:after[16]-before[16],
    baseline:model.monthly.map(compact),calendar:model.plan.map(compact),excluded:config().off.size,weighted:!!model.weights}};
  }
 };
}
