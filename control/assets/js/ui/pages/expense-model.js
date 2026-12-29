import {months} from './profit-model.js';

// Keep only leaf rows. Row 59 (common expense) is already the sum of 60–63.
export const costs=[
 ['인건비',[37]],['퇴직급여·충당금',[38,39]],['복리후생비',[40]],
 ['경비·수수료',Array.from({length:16},(_,i)=>41+i)],
 ['지원·간접 부문비',[57,58]],['공통비',[60,61,62,63]]
];
export const payItems=['기본급','직책수당','연장수당 1','연장수당 2','야간수당','휴일수당','중석식보조비','학자금','겸직수당','기타수당','4대보험료','퇴직충당금'];
export const payGroups=[0,0,0,0,0,0,0,0,0,0,2,1];
export const periods=['연간','1분기','2분기','3분기','4분기',...months.map(m=>m+'월')];
export const span=p=>!p?months:p<=4?months.slice(p*3-3,p*3):[p-4];
export const fresh=()=>({rates:costs.map(()=>0),extra:costs.map(()=>0),staff:[],project:true,link:true});
export const blankTeam=unit=>({unit,count:0,start:1,end:12,pay:payItems.map(()=>0)});
const sum=(rows,f)=>rows.reduce((v,r)=>v+f(r),0);
const roundOK=n=>Number.isFinite(n)&&Number.isSafeInteger(Math.round(n));
const active=(r,m)=>r.start<=m&&m<=r.end;
export function teamTotal(r,period){
 return r.count*period.filter(m=>active(r,m)).length*sum(r.pay,n=>n);
}
export function baseline(lines){
 return months.map((m,i)=>{
  const a=lines[i];
  if(!a||![5,16,36,...costs.flatMap(x=>x[1])].every(k=>Number.isFinite(a[k])))return null;
  const values=costs.map(([,keys])=>sum(keys,k=>a[k]));
  if(Math.abs(sum(values,n=>n)-a[36])>.01)throw Error(m+'월 판관비와 세부항목 합계가 다릅니다.');
  return {m,sale:a[5],cost:a[16],values};
 });
}
function add(rows,scale=1){
 return {sale:sum(rows,a=>a.sale)*scale,cost:sum(rows,a=>a.cost)*scale,values:costs.map((_,j)=>sum(rows,a=>a.values[j])*scale)};
}
function total({sale,cost,values}){
 const gp=sale-cost,admin=sum(values,n=>n),op=gp-admin;
 if(![sale,cost,gp,admin,op,...values].every(roundOK))throw Error('금액이 계산 범위를 넘습니다. 입력값을 확인하세요.');
 return {sale,cost,gp,admin,op,margin:sale?op/sale:null,values};
}
export function forecast(lines,period,edit,impact=null,replacements={}){
 const source=lines.filter(Boolean);
 if(!source.length)throw Error('2026년 원장에 비교 가능한 실적이 없습니다. 월별 손익표에서 원장과 판관비 입력을 확인하세요.');
 const mean=add(source,1/source.length);
 const series=edit.link&&impact?.calendar&&impact?.baseline;

 const entered=source.filter(r=>period.includes(r.m)&&(!series||r.m!==12));
 const missing=period.filter(m=>!lines[m-1]||series&&m===12);
 const used=edit.project?period:entered.map(r=>r.m);
 if(!used.length)throw Error('선택한 기간의 마감 실적이 없습니다. 미마감 월 추정을 켜거나 기간을 변경하세요.');
 if(edit.rates.some(n=>!Number.isFinite(n)||n< -100||n>10000)||edit.extra.some(n=>!Number.isSafeInteger(n)))throw Error('증감률은 −100~10,000%, 월 증감액은 원 단위 정수로 입력하세요.');
 for(const r of edit.staff){
  if(!Number.isInteger(r.count)||Math.abs(r.count)>10000||r.pay.some(n=>!Number.isSafeInteger(n)||n<0))throw Error('인원은 정수로, 1인당 월 비용은 0원 이상의 정수로 입력하세요.');
  if(r.start>r.end||!months.includes(r.start)||!months.includes(r.end))throw Error('인력계획의 시작월과 종료월을 확인하세요.');
  if(!!r.count!==r.pay.some(n=>n>0))throw Error('인력계획에 증감 인원과 월 비용을 함께 입력하세요.');
 }
 const calendar=used.map(m=>{
  const ref=series?impact.baseline[m-1]:lines[m-1]||mean;
  const initial=series?impact.calendar[m-1]:ref;
  const staff=edit.staff.filter(r=>active(r,m));
  const head=sum(staff,r=>r.count);
  const people=costs.map(()=>0);
  for(const r of staff)r.pay.forEach((amount,i)=>{people[payGroups[i]]+=r.count*amount;});
  const imported=replacements[m]||[0,0,0];
  const values=initial.values.map((v,j)=>v*(1+edit.rates[j]/100)+edit.extra[j]+people[j]+(imported[j]??0));
  const bad=values.findIndex((v,j)=>initial.values[j]>=0&&v<-.01);
  if(bad!==-1)throw Error(m+'월 '+costs[bad][0]+' 감액이 기준액을 초과합니다.');
  return {m,head,people,imported,ref:total(ref),next:total({...initial,values}),projected:missing.includes(m)};
 });
 const base=total(add(calendar.map(r=>r.ref)));
 const changed=add(calendar.map(r=>r.next));
 const linked=edit.link&&impact&&(!missing.length||edit.project);
 if(linked&&!series){
  changed.sale+=impact.sale;changed.cost+=impact.buy;
  if(changed.sale<0||changed.cost<0)throw Error('브랜드 증감이 기준 매출 또는 원가를 초과합니다. 적용 범위를 확인하세요.');
 }
 return {calendar,used,entered:entered.map(r=>r.m),source:source.map(r=>r.m),missing,actual:entered.length?total(add(entered)):null,base,plan:total(changed),impact:series?{...impact,sale:changed.sale-base.sale,buy:changed.cost-base.cost}:linked?impact:null};
}
