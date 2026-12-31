import {units} from './profit-form.js';
import {months} from './profit-model.js';
import {periods,span} from './expense-model.js';
import {baseQty} from './business-volumes.js';
import {workLabels,baseLine,scenario,aggregate} from './brand-model.js';
import {departments,emptyCase,prepare,simulate,summarize,portBrands,iljinUnit,isIljin} from './business-forecast.js';

const jobsTab='매출·손익 기준표',assumptions='배부와 가정',oldJobs='업무별',oldQty='연간 대수 조정';
const brandTab='브랜드 비교',calendar='월별 및 분기별',other='기타매출 등',monthly='부서별 월 손익';
const check=(ok,msg='비교표의 양식이나 항목을 확인하세요. 내려받은 원본 파일이 필요합니다.')=>{if(!ok)throw Error(msg);};
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const prefix=(row,cols)=>row&&same(row.slice(0,cols.length),cols);
const blank=row=>row.every(v=>v==null);
const numeric=(n,min=0,max=1e10)=>{
 check(Number.isFinite(n)&&n>=min&&n<=max,'대수·단가·비율의 숫자와 입력 범위를 확인하세요.');
 return n;
};
const money=v=>numeric(v,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER);
const near=(a,b)=>Math.abs(a-b)<.01;
const count=n=>{check(Number.isSafeInteger(n),'직접 입력한 계획 대수는 정수여야 합니다.');return numeric(n);};
const unique=(arr,key,msg)=>{
 const values=new Map();
 for(const item of arr){
  const k=key(item);check(k!=null&&!values.has(k),msg||'중복된 업무가 있습니다. 비교표를 확인하세요.');
  values.set(k,item);
 }
 return values;
};
export function comparisonBook(bytes,X){
 return X.read(bytes,{type:'array',sheetRows:501,cellHTML:false,cellFormula:true,
  sheets:[jobsTab,assumptions,calendar,other,monthly,oldJobs,oldQty,brandTab]});
}
function read(wb,X,name,max=250){
 const ws=wb.Sheets[name];
 check(ws?.['!ref'],'‘'+name+'’ 시트를 찾을 수 없습니다. 사업계획의 비교표 엑셀을 선택하세요.');
 const {s,e}=X.utils.decode_range(ws['!fullref']||ws['!ref']);
 check(s.c===0&&s.r===0&&e.r<max&&e.c<50,'비교표의 행과 열 범위를 확인하세요.');
 check(!Object.values(ws).some(c=>c?.f||c?.t==='e'),'수식이나 오류가 있는 파일입니다. 내려받은 비교표 원본을 선택하세요.');
 return X.utils.sheet_to_json(ws,{header:1,raw:true,defval:null,blankrows:true});
}
function readPeriod(name,year){
 const match=/^(\d{4})년 (\S+) 사업계획 시뮬레이션$/.exec(name);
 if(match?.[2]==='년간')match[2]='연간';
 check(match&&periods.includes(match[2]));
 check(+match[1]===year,'파일은 '+match[1]+'년 계획입니다. 계획 연도를 맞춘 뒤 다시 선택하세요.');
 return periods.indexOf(match[2]);
}
const editHeaders=['부서','업무','대수 증감 %','매출단가 증감 %','매입단가 증감 %','대수 입력','본매출 평단','매입 평단'];
function readEdit(row){
 const out={};
 for(const [i,k,abs] of [[2,'q','units'],[3,'s','price'],[4,'b','cost']]){
  check(row[i]==null||row[i+3]==null,'같은 항목에 증감률과 직접 입력값이 모두 있습니다.');
  if(row[i]!=null)out[k]=numeric(row[i],-100,10000);
  if(row[i+3]!=null)out[abs]=abs==='units'?count(row[i+3]):numeric(row[i+3]);
 }
 return out;
}
function settings(wb,X,draft,a){
 const c=read(wb,X,calendar,35),r=read(wb,X,other,40);
 check(prefix(c[0],['기간','입력 가중치'])&&months.every(m=>c[m]?.[0]===m+'월'));
 const weights=months.map(m=>c[m][1]);
 if(!weights.every(v=>v==='원장 기준'))draft.weights=weights.map(n=>numeric(n));
 check(r[6]?.[0]==='적용 비율 (%)'&&['직접 설정','차액 기준'].includes(r[6][2]));
 if(r[6][2]==='직접 설정')draft.rate=numeric(r[6][1],-99.99,10000);
 check(prefix(a[0],['항작업',...portBrands])&&a[1]?.[0]==='방식'&&['직접 설정','월별 대수'].includes(a[1][1]));
 if(a[1][1]==='직접 설정')draft.mix=portBrands.map((_,i)=>numeric(a[2][i+1]));
}
function shares(entries,model,draft,old,plan){
 const manual=entries.filter(r=>r[2]==='직접 설정');
 for(const g of model.definitions){
  const selected=manual.filter(r=>r[0]===units[g.unit]);
  if(!selected.length)continue;
  check(selected.length===g.items.length,'부서 배부 비중의 업무 수가 일치하지 않습니다.');
  const byName=unique(selected,r=>r[1]);
  draft.shares[g.unit]=g.items.map(({id,name})=>{
   const row=byName.get(old?oldName(plan.rows.find(r=>r.id===id)):name);
   check(row,'부서별 배부 업무를 확인하세요.');
   return {id,sale:numeric(row[3]),buy:numeric(row[4]),cost:numeric(row[5])};
  });
 }
 check(Object.values(draft.shares).flat().length===manual.length,'복원할 수 없는 부서 배부 비중이 있습니다.');
}
const oldName=r=>r.port?'PLS 항작업 · '+r.brand:r.id?r.brand+' · '+r.desc.split(' · ').at(-1):r.brand+' · 원장 단독';
const unitName=r=>r.unit==='delta'?'원본 분류 조정':units[r.unit]||'연결 필요';
const keyOf=r=>[r.unlinked?r.site+' · 미연결':unitName(r),r.id?(r.brand==='Tesla'?'테슬라':r.brand):'미분류',r.party,r.port?'PLS 항작업':r.job];
const titleOf=([dept,brand,party,task])=>[dept.replace(/ · 미연결$/,''),brand,task,party].join(' · ');
const sourceUnit=dept=>dept.endsWith(' · 미연결')?'연결 필요':dept;
function restoreLinks(jobs,seed,draft){
 for(const a of jobs){
  check(a.slice(0,4).every(v=>typeof v==='string'));
  if(a[3]==='원장 단독')continue;
  const unit=units.indexOf(a[0]);
  check(departments.includes(unit)||a[0].endsWith(' · 미연결'),'비교표에 알 수 없는 부서가 있습니다.');
  let list=seed.all.filter(r=>r.id&&same(keyOf(r).slice(1),a.slice(1,4)));
  if(unit<0)list=list.filter(r=>a[0]===r.site+' · 미연결');
  if(list.length>1)list=list.filter(r=>baseQty(r)===a[5]);
  check(list.length===1,'부서·브랜드·거래처·업무를 하나로 확인할 수 없습니다.');
  const {id}=list[0];
  check(draft.links[id]==null||draft.links[id]===unit,'같은 업무의 부서가 다릅니다.');
  draft.links[id]=unit;
 }
}
// Old "업무별" exports predate full labels. Require matching department, raw
// work, party and quantity in both old sheets before accepting their inputs.
function legacyItems(wb,X,plan,source,jobs,inputs){
 const qty=read(wb,X,oldQty).slice(2);
 check(qty.length===jobs.length&&qty.length===inputs.length);
 const label=r=>oldName(r.id?{...r,desc:plan.rows.find(x=>x.id===r.id).desc}:r);
 const used=new Set();
 return qty.map((line,i)=>{
  const [dept,brand,,job,status,n]=line,raw=jobs[i],input=inputs[i];
  check(raw[0]===dept&&raw[2]===job&&input[0]===dept&&input[1]===job);
  const match=source.all.filter(r=>unitName(r)===dept&&r.brand===brand&&label(r)===job&&baseQty(r)===n);
  check(match.length===1&&!used.has(match[0].code),'이전 비교표의 업무·기준 대수를 확인하세요.');
  const row=match[0];used.add(row.code);
  check(row.party.replace(/\s/g,'')===raw[1].replace(/\s/g,''));
  return {row,input,status,planned:line[6]};
 });
}
function normalItems(source,jobs,inputs,withCodes){
 const byName=unique(source.all,r=>titleOf(keyOf(r)));
 const byTitle=unique(inputs,r=>r[1]);
 unique(jobs,titleOf);
 check(jobs.length===inputs.length);
 return jobs.map(a=>{
  const label=titleOf(a),row=byName.get(label),input=byTitle.get(label);
  check(row&&input&&input[0]===sourceUnit(a[0])&&prefix(a,keyOf(row))&&(!withCodes||input[8]===row.code),
   '부서·거래처·업무 또는 입력값이 서로 다릅니다. 기준표와 배부와 가정 시트를 확인하세요.');
  return {row,input,status:a[4],planned:a[6],saved:a};
 });
}
function figures(row,i){
 const sales=money(row[i]),cost=money(row[i+2])+money(row[i+3]),op=money(row[i+5]);
 check(near(sales-cost-money(row[i+4]),op),'비교표의 매출과 비용, 영업이익이 일치하지 않습니다.');
 return [sales,cost,sales-cost,op];
}
export function recoverCase(wb,X,reference,plan,year){
 const old=!wb.Sheets[jobsTab]&&!!wb.Sheets[oldJobs];
 const table=read(wb,X,old?oldJobs:jobsTab),a=read(wb,X,assumptions);
 const period=readPeriod(table[0]?.[0],year);
 check(old?table[2]?.[5]==='매출 합계':prefix(table[2],['부서','브랜드','거래처','업무 구분','반영'])&&table[2][6]==='연간 계획 대수'&&table[2][10]==='매출 합계');
 const total=table.at(-1),jobs=table.slice(3,-1);
 check(total[0]===(old?'합계':'전체 합계')&&jobs.length);
 const start=a.findIndex(r=>prefix(r,editHeaders));
 check(start>5,'배부와 가정 시트의 대수·단가 입력 내역을 찾을 수 없습니다.');
 const coded=a[start][8]==='업무 코드';
 const inputs=a.slice(start+1,start+1+jobs.length);
 check(!a[start+1+jobs.length]||blank(a[start+1+jobs.length]));
 const draft=emptyCase();
 settings(wb,X,draft,a);
 if(old)draft.links[30]=-1;
 else restoreLinks(jobs,prepare(reference,plan,draft,year),draft);
 const source=prepare(reference,plan,draft,year);
 check(source.all.length===jobs.length,'기존 비교표와 현재 부서별 업무 수가 다릅니다. 원장과 비교표를 확인하세요.');
 shares(a.slice(5,start),source,draft,old,plan);
 const items=old?legacyItems(wb,X,plan,source,jobs,inputs):normalItems(source,jobs,inputs,coded);
 const counts={units:0,price:0,cost:0,percent:0};
 for(const {row,input,status,planned,saved} of items){
  check(status==='제외'||status===(row.unlinked?'미연결':'포함'),'업무의 포함·제외 표시를 확인하세요.');
  if(status==='제외')draft.off.add(row.code);
  const edit=readEdit(input);
  // Calculated average prices (X/Y) are not manual overrides. In particular
  // the old purchase count in Z must never be applied to a new plan.
  if(status==='포함'){
   numeric(planned);
   if(saved&&edit.units==null&&edit.q==null)check(saved[5]===planned,'기준표의 계획 대수와 저장된 가정을 확인하세요.');
   if(edit.units!=null)check(edit.units===planned,'기준표와 배부와 가정의 입력 대수가 다릅니다.');
   if(saved&&saved.length>=25){
    for(const [key,pct,col] of [['price','s',23],['cost','b',24]]){
     if(edit[key]!=null&&saved[col]!=null)check(near(edit[key],money(saved[col])),'기준표와 배부와 가정의 직접 입력 단가가 다릅니다.');
     if(edit[key]==null&&edit[pct]==null)check(saved[col]===saved[col-2],'기준표에 변경된 단가가 있지만 배부와 가정 시트에 입력 내역이 없습니다.');
    }
   }
  }
  if(Object.keys(edit).length)draft.edits[row.code]=edit;
  for(const k of ['units','price','cost'])if(edit[k]!=null)counts[k]++;
  if(edit.q!=null||edit.s!=null||edit.b!=null)counts.percent++;
 }
 // Only migrate the old automatic split. Respect intentional unlinking on newer exports.
 const mapped=items.find(({row})=>isIljin(row)&&row.unlinked);
 const standalone='unit'+iljinUnit;
 const migrate=year===2027&&!coded&&!wb.Sheets[monthly]?.C1?.v&&mapped?.status==='미연결'&&
  !draft.edits['30']&&source.all.some(r=>r.code===standalone);
 if(migrate){
  delete draft.links[30];
  if(draft.off.delete(standalone))draft.off.add('30');
  if(draft.edits[standalone]){draft.edits['30']=draft.edits[standalone];delete draft.edits[standalone];}
 }
 const index=old?5:10,before=figures(total,index);
 const sum=jobs.map(row=>figures(row,index)).reduce((s,v)=>s.map((x,i)=>x+v[i]),[0,0,0,0]);
 check(before.every((v,i)=>near(v,sum[i])),'기존 비교표의 업무 합계와 전체 합계가 다릅니다.');
 const next=simulate(prepare(reference,plan,draft,year),draft);
 const result=summarize(next.rows,span(period));
 const after=[result[5],result[16],result[34],result[64]].map(money);
 const detail=next.rows.filter(r=>draft.edits[r.code]&&!r.off).map(r=>[titleOf(keyOf(r)),r.units,r.pricing.price,r.pricing.cost]);
 const note='대수 '+counts.units+'건 · 매출단가 '+counts.price+'건 · 매입단가 '+counts.cost+'건 · 증감률 '+counts.percent+'건 · 제외 '+draft.off.size+'건';
 return {draft,period,before,after,detail,note,labels:['매출','매출원가','매출총이익','영업이익'],
  info:'직접 입력한 값과 증감률, 제외·배부 설정을 복원합니다. 자동 단가는 현재 원장과 공통 대수로 계산합니다.'+(migrate?' 일진은 보세운송(부산)에 한 번만 반영합니다.':'')};
}

// Single-sheet brand comparisons only store the displayed rates, not the
// original edit fields. Match them to the same source before replaying deltas.
export function recoverBrands(wb,X,year,sources,dataFor){
 const table=read(wb,X,brandTab,500),period=readPeriod(table[0]?.[0],year);
 const [origin,filter]=String(table[0]?.[1]).split(/\s+\/\s+/);
 const source=sources.findIndex(s=>origin==='2026년 '+s);
 check(source>=0&&filter&&prefix(table[2],['브랜드','업무','매출 대수','계획 매출 대수','매입 대수','계획 매입 대수']));
 const template=source===0||source===3;
 const rows=dataFor(source);
 check(rows?.length,'비교표를 만들 때 사용한 기준자료를 먼저 열거나 배차·마감 자료를 갱신하세요.');
 const base=rows.filter(r=>filter==='전체 브랜드'||r.brand===filter).map(r=>baseLine(r,span(period))).filter(r=>template||r.qty!=null);
 const end=table.findIndex(r=>r[0]==='합계'),detail=[],changes=new Map();
 check(end>3&&end-3===base.length,'비교표와 기준자료의 업무 수가 다릅니다.');
 const edited=table.slice(3,end).map(line=>{
  const match=base.filter(r=>r.brand===line[0]&&(r.desc===line[1]||template&&workLabels(r).desc===line[1]));
  check(match.length===1&&!changes.has(match[0].id),'기준자료와 비교표의 브랜드·업무를 확인하세요.');
  const row=match[0],edit={};
  for(const [k,i,value] of [['units',2,row.qty],['price',6,row.sRate],['cost',8,row.bRate]]){
   check(value===line[i]||Number.isFinite(value)&&Number.isFinite(line[i])&&near(value,line[i]),'비교표의 기준 대수·단가가 다릅니다. 같은 기준자료를 선택하세요.');
   if(line[i+1]!==line[i])edit[k]=k==='units'?count(line[i+1]):numeric(line[i+1]);
  }
  changes.set(row.id,edit);
  const next=scenario(row,edit);
  check(!next.incomplete,'계획 매출단가 또는 매입단가가 누락되었습니다.');
  if(Object.keys(edit).length)detail.push([row.desc,next.qty,next.sRate,next.bRate]);
  return next;
 });
 const total=table[end],sum=aggregate(edited);
 const before=[total[11],total[13],total[14]].map(money);
 check(near(before[0]-before[1],before[2]));
 const after=[sum.sale,sum.buy,sum.gp].map(money);
 return {source,filter:filter==='전체 브랜드'?'':filter,changes,period,before,after,detail,
  labels:['매출','매입','차익'],note:sources[source]+' · '+filter+' · 변경 업무 '+detail.length+'건',
  info:'브랜드 비교 양식입니다. 기준과 달라진 대수와 단가를 같은 기준자료에 적용합니다. 차익에는 기타 원가와 판관비가 빠져 있습니다.'};
}
