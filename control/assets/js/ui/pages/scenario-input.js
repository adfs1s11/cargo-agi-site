import {compute,detail,groups,months,sheet} from './profit-model.js';
import {parseAnnual,planData,aggregateGaps,planTabs,planIds} from './annual-plan.js';
import {readPlan} from './brand-model.js';
import {costs,payGroups} from './expense-model.js';
import {compose,readPayroll,descendants} from './payroll-import.js';
import {units} from './profit-form.js';

const sum=(a,f)=>a.reduce((n,r,i)=>n+f(r,i),0);
const won=x=>Math.round(x).toLocaleString('ko-KR')+'원';
const zero=()=>months.map(()=>compute(()=>0));
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const sumLine=lines=>compute(k=>sum(lines,a=>a[k]));
const companyMap={0:[0],39:[1],2:[2],3:[3],4:[4],6:[6],9:[9],10:[10],14:[11,12,13],18:[15,16,17],20:[20],21:[21],40:[23],24:[24],29:[29],30:[30],32:[32],33:[33],34:[34]};
function fractions(values){
 const total=sum(values,n=>Math.abs(n));
 return total?values.map(n=>Math.abs(n)/total):values.map((_,j)=>j===0?1:0);
}
// The total supplied by finance is authoritative. Keep intermediate discrepancies
// for department reports without assigning them again to a job.
export function companyLedger(actual,items,leaves){
 const data=planData(items,23),book={0:{plan:data}},out={};
 for(const id of units.keys())out[id]=zero();
 for(const [key,ids] of Object.entries(companyMap)){
  for(const m of months){
   const i=m-1,source=sheet(book,0,'plan',+key,[m]);
   const split=Object.fromEntries(detail.map(k=>{
    const local=ids.map(d=>actual[d][i][k]);
    const ratios=fractions(local.some(Boolean)?local:ids.map(d=>sum(actual[d],a=>Math.abs(a[k]))));
    return [k,ratios.map(s=>s*source[k])];
   }));
   ids.forEach((d,j)=>{out[d][i]=compute(k=>split[k][j]);});
  }
 }
 for(const key of Object.keys(groups)){
  const id=+key;
  out[id]=months.map((m,i)=>[19,28,31,35,36,37].includes(id)?sheet(book,0,'plan',id,[m]):sumLine(descendants(id).map(d=>out[d][i])));
 }
 out.delta=months.map((m,i)=>compute(k=>out[37][i][k]-sum(leaves,d=>out[d][i][k])));
 return out;
}
export function parseCompany(wb,kind,plan,mode){
 if(kind==='annual'){
  const {year,items}=parseAnnual(wb);
  check([2026,2027].includes(year),'2026년 또는 2027년 사업계획서를 선택하세요.');
  const gaps=aggregateGaps(planData(items,23)).filter(g=>[5,16,36].includes(g.r));
  const notes=gaps.map(g=>planTabs[planIds.indexOf(g.id)]+' '+({5:'매출',16:'원가',36:'판관비'})[g.r]+' '+won(g.diff));
  return {kind,year,items,note:year+'년 손익계획 · 25개 부서·집계표 × 12개월 · 일진은 보세운송(부산), 경기지사(지원)는 통합관제팀으로 임시 연결합니다. KG·렌터카는 기존 계정 비중으로 나눕니다. 하위 합계 차이 '+(notes.join(' / ')||'없음')+'. 총계 유지, 차이 중복 반영 없음.'};
 }
 if(kind==='pay'){
  const rows=readPayroll(wb,2027);
  check(rows.every(r=>r.unit>=0),'인건비 부서명을 손익 부서와 일치시켜 주세요. 연결 불가 부서가 있습니다.');
  const raw=compose(rows,mode),pay={};
  for(const [k,v] of Object.entries(raw))pay[k]=[sum(v.slice(2,12),n=>n)+v[14],mode&1?v[13]:null,mode&2?v[12]:null];
  return {kind,pay,note:'2027년 인건비 · '+Object.keys(pay).length+'개 부서·월 · 입력 월만 대체합니다. 이전 급여 파일은 해제됩니다.'};
 }
 const input=readPlan(wb),s=wb.Sheets[wb.SheetNames.find(n=>/매출추정\s*2026\s*매출/.test(n))];
 const gaps=[];
 for(const [j,r,label] of [[1,41,'매출'],[3,88,'매입']]){
  for(const [i,m] of months.entries()){
   const letter=(i<9?'':'A')+String.fromCharCode(65+(9+i*2)%26);
   const expected=s[letter+r]?.v;
   for(const row of input.rows){
    const cell=s[letter+(row.id+(j===3?47:0))];
    check(!cell?.f||Number.isFinite(cell.v),label+' '+m+'월 수식을 엑셀에서 계산하여 저장하세요.');
   }
   check(Number.isFinite(expected),label+' '+m+'월 합계가 없습니다.');
   const amount=sum(input.rows,row=>{
    const orig=plan.rows.find(a=>a.id===row.id);
    check(orig?.brand===row.brand&&orig.desc===row.desc,row.id+'행의 사업장·거래처·업무·브랜드가 기존 양식과 다릅니다.');
    const line=row.monthly[i];
    check(line.every(n=>n==null||Number.isFinite(n)&&Math.abs(n)<=1e14),row.id+'행 금액을 확인하세요.');
    check(!line[j-1]||line[j]!=null,row.id+'행 '+m+'월 '+label+' 금액이 비었습니다.');
    return line[j]??0;
   });
   if(Math.abs(amount-expected)>.01)gaps.push(m+'월 '+label+' '+won(amount-expected));
  }
 }
 const delta=input.original.map((v,j)=>Number.isFinite(v)?won(sum(input.rows,r=>sum(r.monthly,m=>m[1+2*j]||0))-v):'확인 필요');
 const dif=input.rows.filter(r=>r.monthly.some(m=>(m[0]||0)!==(m[2]||0))).length;
 return {kind,rows:input.rows,note:'2026년 매출·매입 29개 업무 · 원본 대수가 다른 업무 '+dif+'개. 매출과 직접운송비를 세부행 합계로 대체하고 기타매출률은 0%로 시작합니다. KG 기타와 보세 기타는 각각 KG 공란·보세운송 공란에 연결합니다. 원본 년간 합계 대비 매출 '+delta[0]+' / 매입 '+delta[1]+'. 월 합계 대비 차이 '+(gaps.join(' / ')||'없음')+'.'};
}
export function assumeFile(draft,file,name){
 const {kind,items,rows,pay,note}=file;
 draft.files={...draft.files,[kind]:{name,note}};
 if(kind==='annual')draft.annual=items;
 if(kind==='pay')draft.pay=pay;
 if(kind==='brand'){
  draft.preBrand??={rate:draft.rate,links:{...draft.links}};
  draft.brand=rows;draft.rate=0;
  for(const [id,unit] of [[26,17],[31,26],[32,26]])if(draft.links[id]==null)draft.links[id]=unit;
 }
 return draft;
}
// A brand file replaces the two variable amounts. The source rows retain
// separate buy quantities for audit. New rates use the common planned volume.
export function applyBrand(rows,options,allocate){
 const jobs=new Map(options.brand.map(r=>[r.id,r]));
 for(const r of rows){
  const job=jobs.get(r.id);
  check(!r.unlinked,'매출 파일 사용 시 미연결 업무를 먼저 배부하세요.');
  r.qty=months.map((m,i)=>job?.monthly[i][0]??0);
  r.base=r.base.map((a,i)=>compute(k=>k<16?k===10?job?.monthly[i][1]??0:0:k===22?job?.monthly[i][3]??0:a[k]));
 }
 const ports=rows.filter(r=>r.port);
 for(const i of months.keys()){
  const counts=[6,7,8,9].map(id=>jobs.get(id).monthly[i][0]||0);
  const mix=fractions(options.mix|| (counts.some(Boolean)?counts:[1,1,1,1]));
  const q=allocate(ports[0].qty[i],mix,true);
  ports.forEach((r,j)=>{
   const a=r.base[i];r.qty[i]=q[j];
   r.base[i]=compute(k=>k===10||k===22?a[k]*mix[j]:a[k]);
  });
 }
}
export function applyCosts(rows,options){
 const active=rows.filter(r=>!r.off&&r.unit!=='delta');
 const applied=new Set();
 function change(unit,m,keys,amount,replace=false){
  const ids=descendants(unit),targets=active.filter(r=>ids.includes(r.unit)),i=m-1;
  check(targets.length&&months.includes(m)&&Number.isFinite(amount),'판관비 대상 부서·월·금액을 확인하세요. 전체 업무가 제외된 부서의 조정은 먼저 해제하세요.');
  for(const id of ids)for(const k of keys){
   const key=[id,m,k].join('/');
   if(replace)applied.add(key);
   else check(!applied.has(key),units[id]+' '+m+'월에 급여 업로드와 수동 인력·비용 조정을 중복 적용할 수 없습니다.');
  }
  const cells=targets.flatMap(r=>keys.map(k=>({r,k,n:r.next[i][k]})));
  const total=sum(cells,c=>c.n),delta=replace?amount-total:amount;
  check(total<0||total+delta>=-.01,units[unit]+' '+m+'월 감액이 기존 비용을 초과합니다.');
  const parts=fractions(cells.some(c=>c.n)?cells.map(c=>c.n):cells.map(c=>c.k===keys[0]?c.r.next[i][5]:0));
  cells.forEach(({r,k,n},j)=>{r.next[i][k]=n+delta*parts[j];});
 }
 for(const [key,values] of Object.entries(options.pay||{})){
  const [d,m]=key.split(':').map(Number);
  values.forEach((v,j)=>{if(v!=null)change(d,m,[[37],[38],[40]][j],v,true);});
 }
 for(const rule of options.adjust||[]){
  const {unit,used,edit}=rule;
  for(const m of used){
   costs.forEach(([,keys],j)=>{
    if(!edit.rates[j]&&!edit.extra[j])return;
    const base=sum(active.filter(r=>descendants(unit).includes(r.unit)),r=>sum(keys,k=>r.next[m-1][k]));
    change(unit,m,keys,base*edit.rates[j]/100+edit.extra[j]);
   });
   for(const staff of edit.staff){
    if(m<staff.start||m>staff.end||!staff.count)continue;
    check(descendants(staff.unit).every(d=>descendants(unit).includes(d)),'인력계획 소속 부서를 확인하세요.');
    for(let j=0;j<3;j++){
     const amount=staff.count*sum(staff.pay,(v,i)=>payGroups[i]===j?v:0);
     if(amount)change(staff.unit,m,costs[j][1],amount);
    }
   }
  }
 }
 if(options.pay||options.adjust?.length)for(const r of active){
  r.next=r.next.map(a=>compute(k=>a[k]));r.annual=sumLine(r.next);
 }
}
