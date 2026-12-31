import {companyLedger,applyBrand,applyCosts} from './scenario-input.js';
import {workLabels} from './brand-model.js';
import {compute,detail,groups,months,sheet} from './profit-model.js';
import {units} from './profit-form.js';
import {costs} from './expense-model.js';

// The row IDs belong to the validated 2026 sales-estimate template, not to the ledger.
// Only the verified Busan container job gets a 2027 default. An explicit -1 still unlinks it.
export const iljinUnit=units.indexOf('보세운송(부산)');
export const isIljin=r=>r.id===30&&r.brand?.trim()==='일진'&&r.party==='일진'&&r.job==='컨테이너수송'&&r.site?.replace(/\s/g,'')==='보세운송부산';
const mapping={5:3,6:3,7:3,8:3,9:3,10:3,11:4,12:4,13:2,14:2,15:6,16:6,18:11,19:11,20:11,22:9,24:15,25:16,28:20,29:20,34:29,35:30,37:32,38:33,39:34};
export const departments=units.map((_,i)=>i).filter(i=>!groups[i]);
export const portBrands=['VOLVO','HONDA','POLSTAR','BYD'];
export const add=(rows,fn)=>rows.reduce((s,r,i)=>s+fn(r,i),0);
export const emptyCase=()=>({weights:null,rate:null,shares:{},links:{},off:new Set(),edits:{},mix:null});
const number=x=>{if(!Number.isFinite(x)||Math.abs(x)>Number.MAX_SAFE_INTEGER)throw Error('금액 또는 수량의 입력 범위를 확인하세요.');return x;};
function ratios(values){
 const sum=add(values,v=>number(v));
 if(!sum||values.some(v=>v<0))throw Error('비중은 음수 없이 합계가 0보다 크게 입력하세요.');
 return values.map(v=>v/sum);
}
const positive=values=>values.some(v=>v>0);
const ratio=(values,backup)=>ratios(positive(values)?values:backup);
const total=lines=>compute(k=>add(lines,r=>r[k]));
const estimate=(oct,nov)=>compute(k=>(oct[k]+nov[k])/2);
function amount(n){
 // Keep half-won arithmetic for the Oct/Nov mean, including negative adjustments.
 return Math.sign(n)*Math.round(Math.abs(number(n))*2)/2;
}
export function allocate(value,parts,whole=false){
 // Largest remainders keep small allocations nonnegative, even when there
 // are fewer vehicles than months. Retain any fractional source balance.
 const magnitude=Math.abs(number(value)),scale=whole?1:2;
 const raw=parts.map(v=>magnitude*v*scale),row=raw.map(Math.floor);
 const rank=raw.map((v,i)=>({i,remainder:v-row[i]})).filter(r=>parts[r.i]>0)
  .sort((a,b)=>b.remainder-a.remainder||a.i-b.i);
 let left=magnitude*scale-add(row,v=>v);
 for(const {i} of rank){
  if(left<=0)break;
  const portion=Math.min(1,left);row[i]+=portion;left-=portion;
 }
 if(left)row[parts.indexOf(Math.max(...parts))]+=left;
 return row.map(v=>v?Math.sign(value)*v/scale:0);
}
export function readActuals(data){
 const book={2026:{actual:data}};
 if(!data)throw Error('2026년 손익원장을 불러온 뒤 사용할 수 있습니다.');
 const ledger={};
 for(const id of units.keys()){
  const line=months.slice(0,11).map(m=>{
   const a=sheet(book,2026,'actual',id,[m]);
   if(!detail.every(r=>Number.isFinite(a[r])))throw Error('손익원장26의 '+units[id]+' '+m+'월 세부 항목을 확인하세요. 미입력 값을 0원으로 계산하지 않았습니다.');
   return a;
  });
  line.push(estimate(line[9],line[10]));
  ledger[id]=line;
 }
 ledger.delta=months.map((_,i)=>compute(k=>ledger[37][i][k]-add(departments,d=>ledger[d][i][k])));
 return ledger;
}
function planned(row,i,k){
 const amount=j=>Math.max(0,number(row.monthly[j]?.[k]??0));
 return i<11?amount(i):(amount(9)+amount(10))/2;
}
// Split revenue already included in the P&L. Never add the plan-to-actual
// gap again, or combine it with the overlapping import voucher comparison.
export function salesReference(ledger,plan){
 const actual=total(ledger[37].slice(0,11));
 const core=add(plan.rows,r=>add(r.monthly.slice(0,11),m=>number(m[1]??0)));
 if(!(core>0&&actual[5]>0))throw Error('기타매출 비율을 계산할 1~11월 매출을 확인하세요.');
 return {gross:actual[5],service:actual[13],core,rate:(actual[5]-core)/core};
}
function allowance(ref,options){
 const rate=options.rate==null?ref.rate:number(options.rate)/100;
 if(rate<=-1||rate>100)throw Error('기타매출 비율은 −100% 초과, 10,000% 이하로 입력하세요.');
 return rate;
}
export function prepare(ledger,plan,options,year=2027){
 const source=prepareBase(ledger,plan,options,year);
 if(!options.annual&&!options.brand&&!options.amounts)return source;
 const target=options.annual?companyLedger(ledger,options.annual,departments):ledger;
 const projection=prepareBase(target,plan,options,year);
 const base=new Map(source.all.map(r=>[r.code,r]));
 const ids=new Set(projection.all.map(r=>r.code));
 const zeros=()=>months.map(()=>compute(()=>0));
 for(const r of source.all)if(!ids.has(r.code))projection.all.push({...r,base:zeros()});
 if(options.brand)applyBrand(projection.all,options,allocate);
 for(const [key,amounts] of Object.entries(options.amounts||{})){
  const [code,m]=key.split(':'),r=projection.all.find(a=>a.code===code);
  if(!r||r.unlinked||!months.includes(+m))throw Error('직접 입력 금액의 부서 또는 업무 연결을 확인하세요.');
  const line=r.base[m-1];
  r.base[m-1]=compute(k=>{
   if(k===10&&amounts[0]!=null)return line[k]+amounts[0]-line[5];
   if(k===22&&amounts[1]!=null)return amounts[1];
   if(k===21&&amounts[2]!=null)return line[k]+amounts[2]-(line[16]-line[22]);
   return line[k];
  });
 }
 for(const r of projection.all)r.originalBase=base.get(r.code)?.base||zeros();
 return {...source,all:projection.all,target,projectionRate:options.brand?0:source.reference.rate};
}
function prepareBase(ledger,plan,options,year){
 const rows=plan?.rows;
 if(!rows?.length)throw Error('브랜드 배부에 필요한 기존 매출계획을 불러오지 못했습니다.');
 const list=rows.map(r=>{
  const job={...r,...workLabels(r)};
  const unit=options.links[r.id]??mapping[r.id]??(year===2027&&isIljin(job)?iljinUnit:-1);
  return {...job,unit,code:String(r.id)};
 });
 const port=list.find(r=>r.id===5),four=[6,7,8,9].map(id=>list.find(r=>r.id===id));
 if(!port||!departments.includes(port.unit)||four.some((r,i)=>r?.brand!==portBrands[i]))throw Error('PLS 항작업과 브랜드 네 개의 계획표 분류를 확인하세요.');
 const annual=(row,k)=>add(months,m=>planned(row,m-1,k));
 const volume=four.map(r=>annual(r,0));
 const mix=options.mix?ratios(options.mix):null;
 const baseMix=ratios(positive(volume)?volume:[1,1,1,1]);
 const portRows=four.map((r,i)=>({...port,brand:r.brand,code:'port'+i,port:true,monthly:undefined,base:[]}));
 const definitions=[],all=[],unassigned=[];
 function insert(r){
  const lines=r.base||months.map(()=>compute(()=>0));
  const a={...r,base:lines,qty:months.map((m,i)=>r.monthly?planned(r,i,0):0)};
  all.push(a);return a;
 }
 const portItems=portRows.map(insert);
 const fallback=(unit,name)=>({unit,brand:name,party:'거래처 미분류',job:'원장 단독',site:name,code:'unit'+unit,exclude:true});
 for(const unit of departments){
  const mapped=list.filter(r=>r.unit===unit);
  if(!mapped.length){
   if(ledger[unit].some(a=>detail.some(k=>a[k]!==0))){
    insert({...fallback(unit,units[unit]),base:ledger[unit]});unassigned.push(unit);
   }
   continue;
  }
  const lines=mapped.map(r=>r.id===5?null:insert(r));
  const equal=mapped.map(()=>1);
  const sale=ratio(mapped.map(r=>annual(r,1)),equal);
  const buy=ratio(mapped.map(r=>annual(r,3)),sale);
  const manual=options.shares[unit];
  const inputs=manual?.map(r=>r.id).join()===mapped.map(r=>r.id).join()?manual:null;
  const custom=inputs&&['sale','buy','cost'].map(k=>ratios(inputs.map(r=>r[k])));
  definitions.push({unit,items:mapped.map((r,i)=>({id:r.id,name:(r.id===5?'PLS':r.brand)+' · '+r.job+(r.id===5?'':' · '+r.party),sale:sale[i]*100,buy:buy[i]*100,cost:sale[i]*100})),inputs});
  for(let i=0;i<12;i++){
   const s=ratio(mapped.map(r=>planned(r,i,1)),sale),b=ratio(mapped.map(r=>planned(r,i,3)),buy);
   const [saleShare,buyShare,commonShare]=custom||[s,b,s];
   const parts=Object.fromEntries(detail.map(k=>[k,allocate(ledger[unit][i][k],k<16?saleShare:k===22?buyShare:commonShare)]));
   mapped.forEach((r,j)=>{
    if(r.id!==5){lines[j].base[i]=compute(k=>parts[k][j]);return;}
    const distribution=mix||ratio(four.map(z=>planned(z,i,0)),baseMix);
    const group=Object.fromEntries(detail.map(k=>[k,allocate(parts[k][j],distribution)]));
    const q=allocate(planned(port,i,0),distribution,true);
    portItems.forEach((item,h)=>{
     item.base[i]=compute(k=>group[k][h]);item.qty[i]=q[h];
    });
   });
  }
 }
 for(const r of list)if(r.unit<0)insert({...r,unlinked:true});
 if(ledger.delta.some(a=>detail.some(k=>a[k]!==0)))insert({...fallback('delta','원본 분류 조정'),base:ledger.delta});
 const monthly=months.map((m,i)=>{
  const combined=total(all.map(r=>r.base[i]));
  if(detail.some(k=>Math.abs(combined[k]-ledger[37][i][k])>.01))throw Error(m+'월 배부액과 손익원장 금액을 다시 확인하세요.');
  return combined;
 });
 const defaultWeights=ratio(monthly.map(a=>Math.max(0,a[5])),months.map(()=>1));
 return {all,ledger,monthly,definitions,list,baseMix,defaultWeights,unassigned,reference:salesReference(ledger,plan)};
}
function series(base,weights,n,parts){
 const value=number(n);
 if(weights)return allocate(value,weights);
 const sum=add(base,v=>v);
 if(Math.abs(sum-value)<.00001)return base;
 if(!sum)return allocate(value,parts);
 const out=base.map(v=>amount(value*v/sum));
 const key=base.map(Math.abs).indexOf(Math.max(...base.map(Math.abs)));
 out[key]+=value-add(out,v=>v);
 return out;
}
function project(row,options,weights,defaults,refRate,rate){
 const edit=options.edits[row.code]||{},off=options.off.has(row.code);
 const q=add(row.qty,v=>v);
 const units=off?0:edit.units??(edit.q!=null?Math.round(q*(1+edit.q/100)):q);
 const factor=q?units/q:1;
 const basis=total(row.base);
 // Rates are annual supply prices. Keep the unrounded ledger allocation
 // for untouched amounts, including fixed jobs with no quantity.
 const basePrice=q?basis[5]/(1+refRate)/q:null;
 // Normalize both rates to the same volume while preserving the source amounts.
 const baseCost=q?basis[22]/q:null;
 const price=edit.price??(basePrice==null?null:basePrice*(1+(edit.s??0)/100));
 const cost=edit.cost??(baseCost==null?null:baseCost*(1+(edit.b??0)/100));
 const multiplier=rate===refRate?1:(1+rate)/(1+refRate);
 const sale=off?0:edit.price!=null?units*edit.price*(1+rate):basis[5]*factor*(1+(edit.s??0)/100)*multiplier;
 const buy=off?0:edit.cost!=null?units*edit.cost:basis[22]*factor*(1+(edit.b??0)/100);
 if(!off&&units>0&&!q&&(!basis[5]&&edit.price==null||!basis[22]&&edit.cost==null))throw Error(row.brand+' 신규 물량의 매출·매입 단가를 모두 입력하세요.');
 const nextQ=weights?allocate(units,weights,true):units===q?row.qty:allocate(units,ratio(row.qty,defaults),true);
 // Keep untouched ledger months intact. For a revised plan, allocate
 // variable revenue and direct transport cost by the very same monthly units.
 const revised=units>0&&(weights||units!==q||price!==basePrice||cost!==baseCost);
 const byAccount={};
 for(const k of detail){
  const n=off?0:k===22?buy:k<16?(basis[5]?basis[k]*sale/basis[5]:basis[k]+(k===10?sale:0)):basis[k];
  const variable=k===22?cost!=null:k<16&&price!=null;
  byAccount[k]=off?months.map(()=>0):revised&&variable
   ?nextQ.map(count=>number(n*count/units))
   :series(row.base.map(v=>v[k]),weights,n,defaults);
 }
 const next=months.map((m,i)=>compute(k=>byAccount[k][i]));
 const annual=total(next);
 const pricing={basePrice,baseCost,price,cost,buyQty:units};
 return {...row,off,next,nextQ,basis,annual,units,edit,refRate,rate,pricing};
}
export function averagePrices(rows){
 const active=rows.filter(r=>!r.off&&r.id&&!r.unlinked);
 const weighted=key=>{
  const items=active.filter(r=>r.pricing[key]!=null&&r.units>0);
  const count=add(items,r=>r.units);
  return count?add(items,r=>r.units*r.pricing[key])/count:null;
 };
 return {price:weighted('price'),cost:weighted('cost')};
}
// Distribute each expense account within the edited leaf department only.
// The yearly mix is independent of filters, rounding and monthly weights.
const adminKeys=costs.flatMap(([,keys])=>keys);
function redistributeAdmin(rows,definitions){
 const manual=new Set(definitions.filter(g=>g.inputs).map(g=>g.unit));
 for(const [unit,items] of collect(rows.filter(r=>!r.off),'unit')){
  if(!departments.includes(unit)||items.length<2)continue;
  const shares=(field,key)=>{
   const values=items.map(r=>Math.max(0,number(r[field][key])));
   return positive(values)?ratios(values):null;
  };
  const sale=shares('annual',5),cost=shares('annual',16);
  if(!sale&&!cost)continue;
  const changed=(after,before)=>!!after!==!!before||after?.some((v,i)=>Math.abs(v-before[i])>1e-10);
  if(!manual.has(unit)&&!changed(sale,shares('basis',5))&&!changed(cost,shares('basis',16)))continue;
  const parts=sale&&cost?sale.map((v,j)=>(v+cost[j])/2):sale||cost;
  // Keep fractional estimates until display. Rounding each month and
  // account separately would change annual profit when reweighting.
  const largest=parts.indexOf(Math.max(...parts));
  for(const i of months.keys()){
   const splits=new Map(adminKeys.map(k=>{
    const amount=add(items,r=>r.next[i][k]);
    const values=parts.map(p=>amount*p);
    values[largest]+=amount-add(values,v=>v);
    return [k,values];
   }));
   items.forEach((r,j)=>{
    const line=r.next[i];
    r.next[i]=compute(k=>splits.get(k)?.[j]??line[k]);
   });
  }
  items.forEach((r,j)=>{
   r.adminAllocation={sale:sale?.[j]??null,cost:cost?.[j]??null,share:parts[j]};
   r.annual=total(r.next);
  });
 }
}
export function simulate(source,options){
 const weights=options.weights?ratios(options.weights):null;
 const rate=allowance(source.reference,options);
 const rows=source.all.map(r=>{
  const result=project(r,options,weights,source.defaultWeights,source.projectionRate??source.reference.rate,rate);
  if(r.originalBase){
   result.base=r.originalBase;result.basis=total(r.originalBase);
   result.refRate=source.reference.rate;
  }
  return result;
 });
 applyCosts(rows,options);
 redistributeAdmin(rows,source.definitions);
 return {...source,rows,weights,rate,plan:months.map((_,i)=>total(rows.map(r=>r.next[i])))};
}
export function summarize(rows,period=months,field='next'){
 const indices=period.map(m=>m-1);
 const a=compute(k=>add(rows,r=>add(indices,i=>r[field][i][k])));
 const qty=port=>add(rows.filter(r=>!r.exclude&&!!r.port===port),r=>add(indices,i=>r[field==='base'?'qty':'nextQ'][i]));
 const rate=rows[0]?.[field==='base'?'refRate':'rate']??0;
 const core=a[5]/(1+rate);
 return {...a,core,other:a[5]-core,qty:qty(false),port:qty(true)};
}
export const compact=a=>({sale:a[5],cost:a[16],values:costs.map(([,keys])=>add(keys,k=>a[k]))});
export function unitSeries(model,unit){
 if(unit===37)return {rows:model.rows,baseline:model.monthly.map(compact),calendar:model.plan.map(compact)};
 const leaves=id=>groups[id]?groups[id].flatMap(leaves):[id];
 const included=new Set(leaves(unit));
 const rows=model.rows.filter(r=>included.has(r.unit));
 const base=model.ledger[unit];
 // Preserve the selected department's own ledger adjustments.
 const calendar=base.map((line,i)=>compact(compute(k=>{
  const delta=source=>source[unit][i][k]-add([...included],d=>source[d][i][k]);
  return line[k]+add(rows,r=>r.next[i][k]-r.base[i][k])+(model.target?delta(model.target)-delta(model.ledger):0);
 })));
 return {rows,baseline:base.map(compact),calendar};
}
export function collect(rows,key){
 const groups=new Map();
 for(const r of rows){const k=r[key]??'미분류';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
 return [...groups];
}
export function audit(ledger,plan,parties){
 return months.slice(0,11).map(m=>{
  const available=parties?.filter(r=>+r[1]===m);
  const journal=available?.length&&available.every(r=>Number.isFinite(r[4]))?add(available,a=>a[4]):null;
  const actual=ledger[37][m-1][5],imports=ledger[8][m-1][5],original=add(plan.rows,r=>r.monthly[m-1][1]??0);
  return {m,actual,original,gap:original-actual,imports,journal,variance:journal==null?null:journal-imports};
 });
}
