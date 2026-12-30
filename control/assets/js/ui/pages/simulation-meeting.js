import {groups,months} from './profit-model.js';
import {units} from './profit-form.js';
import {unitSeries,iljinUnit,isIljin} from './business-forecast.js';

const money=(sale,cost,admin)=>{
 if(![sale,cost,admin].every(n=>Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER))throw Error('비교표 매출·원가·판관비 숫자를 확인하세요.');
 const gross=sale-cost,op=gross-admin;
 return {5:sale,16:cost,34:gross,36:admin,64:op,65:sale?op/sale:null};
};
const sum=(list,key)=>list.reduce((a,item)=>a+item[key],0);
const combine=list=>list.length?money(sum(list,5),sum(list,16),sum(list,36)):null;
const compactLine=r=>money(r.sale,r.cost,r.values.reduce((s,n)=>s+n,0));
const keys=[5,16,36,64];
const amounts=line=>keys.map(k=>line?.[k]??null);
const metricNames=['매출','매출원가','판관비','영업이익'];
function same(a,b){
 if(!a||!b||keys.some(k=>Math.abs(a[k]-b[k])>.01))throw Error('비교표의 부서·기간별 손익과 전체 합계가 다릅니다. 원본 비교표를 확인하세요.');
}
function entry(before,after){
 return {before,after,base:combine(before),plan:combine(after)};
}
export function liveMeeting(model,year){
 if(!model||year!==2027)return null;
 const departments=units.map((_,id)=>{
  const {baseline,calendar}=unitSeries(model,id);
  return entry(baseline.map(compactLine),calendar.map(compactLine));
 });
 const iljin=model.list.find(isIljin)?.unit??-1;
 return {year,departments,iljin,origin:'현재 시뮬레이션'};
}
export function periodTotals(row,period,base=false){
 if(!row)return null;
 if(period.length===12)return base?row.base:row.plan;
 const series=base?row.before:row.after;
 return series?.length===12?combine(period.map(m=>series[m-1])):null;
}
const tabName='부서별 월 손익';
export function monthlyData(snapshot){
 const rows=[['2027년 사업계획 시뮬레이션','부가세 별도 · 원','일진 연결 부서',units[snapshot.iljin]||'미연결'],['부서 번호','부서','월',...metricNames.map(n=>'2026 기준 '+n),...metricNames.map(n=>'2027 계획 '+n)]];
 snapshot.departments.forEach((r,id)=>{
  if(!r)return;
  for(const m of months)rows.push([id,units[id],m,...amounts(r.before?.[m-1]),...amounts(r.after?.[m-1])]);
 });
 return rows;
}
function readLine(row,i){
 const data=money(row[i],row[i+1],row[i+2]);
 if(!Number.isFinite(row[i+3])||Math.abs(row[i+3]-data[64])>.01)throw Error('비교표의 영업이익과 매출·비용을 대조하세요.');
 return data;
}
// Older comparison workbooks contain annual job rows and company months.
// Never invent a monthly allocation for an individual department.
export function readComparison(wb,X){
 const read=(name,limit)=>{
  const ws=wb.Sheets[name];
  if(!ws||!ws['!ref'])throw Error('사업계획의 비교표 엑셀을 선택하세요.');
  const range=X.utils.decode_range(ws['!ref']);
  if(range.e.r>=limit||range.e.c>=50)throw Error('비교표 범위를 확인하세요.');
  return X.utils.sheet_to_json(ws,{header:1,raw:true,defval:null,blankrows:true});
 };
 const jobs=read('매출·손익 기준표',300),calendar=read('월별 및 분기별',30);
 const total=jobs.at(-1);
 if(jobs[0]?.[0]!=='2027년 연간 사업계획 시뮬레이션'||jobs[2]?.[10]!=='매출 합계'||jobs[2]?.[17]!=='기준 매출'||total?.[0]!=='전체 합계'||calendar[0]?.[3]!=='매출 합계')throw Error('2027년 연간으로 저장한 비교표 엑셀을 선택하세요.');
 const planLine=(r,i)=>{
  if(![r[i+2],r[i+3]].every(Number.isFinite))throw Error('비교표의 매출원가를 확인하세요.');
  return readLine([r[i],r[i+2]+r[i+3],r[i+4],r[i+5]],0);
 };
 const base=readLine(total,17),plan=planLine(total,10);
 const entries=jobs.slice(3,-1).map(r=>{
  const unit=units.indexOf(r[0]);
  if(unit<0&&r[0]!=='원본 분류 조정'&&r[4]!=='미연결'&&!(typeof r[0]==='string'&&r[0].endsWith(' · 미연결')))throw Error('비교표 부서 이름을 확인하세요.');
  return {unit,base:readLine(r,17),plan:planLine(r,10)};
 });
 for(const key of ['plan','base'])same(combine(entries.map(r=>r[key])),key==='plan'?plan:base);
 const after=months.map(m=>{
  if(calendar[m]?.[0]!==m+'월')throw Error('1~12월 자료를 모두 포함한 비교표가 필요합니다.');
  return planLine(calendar[m],3);
 });
 same(combine(after),plan);
 const full=!!wb.Sheets[tabName];
 // Old exports kept the unlinked job at zero and Busan's full amounts in a separate ledger row.
 const job=jobs.slice(3,-1).find(r=>r[1]==='일진'&&r[2]==='일진'&&r[3]==='컨테이너수송');
 let iljin=job?units.indexOf(job[0]):-1;
 if(job?.[0]==='보세운송부산 · 미연결'&&job[4]==='미연결'&&job[10]===0&&job[17]===0&&
    jobs.some(r=>r[0]===units[iljinUnit]&&r[3]==='원장 단독'))iljin=iljinUnit;
 let departments;
 if(full){
  const data=read(tabName,500);
  if(data.length!==2+12*units.length||data[0][0]!=='2027년 사업계획 시뮬레이션')throw Error('부서별 월 손익의 행 수와 연도를 확인하세요.');
  if(data[0][2]==='일진 연결 부서'){
   const saved=data[0][3];
   iljin=units.indexOf(saved);
   if(saved!=='미연결'&&(iljin<0||groups[iljin]||saved!==job?.[0]))throw Error('일진 연결 부서를 확인하세요.');
  }
  departments=units.map((name,id)=>{
   const before=[],next=[];
   for(const m of months){
    const row=data[1+id*12+m];
    if(row[0]!==id||row[1]!==name||row[2]!==m)throw Error('부서별 월 손익의 부서와 월을 확인하세요.');
    before.push(readLine(row,3));next.push(readLine(row,7));
   }
   return entry(before,next);
  });
  same(departments[37].base,base);same(departments[37].plan,plan);
  after.forEach((line,i)=>same(departments[37].after[i],line));
 }else{
  const leaves=id=>groups[id]?groups[id].flatMap(leaves):[id];
  departments=units.map((_,id)=>{
   if(id===37)return {base,plan,after};
   const included=new Set(leaves(id)),list=entries.filter(r=>included.has(r.unit));
   return list.length?{base:combine(list.map(r=>r.base)),plan:combine(list.map(r=>r.plan))}:null;
  });
 }
 return {year:2027,departments,iljin,legacy:!full,origin:'비교표 엑셀'};
}
export function meetingWorkbook(snapshot,deck,quarter,X){
 const wb=X.utils.book_new();
 const append=(name,rows)=>{
  const ws=X.utils.aoa_to_sheet(rows);
  ws['!cols']=Array.from({length:Math.max(...rows.map(r=>r.length))},(_,i)=>({wch:i===0?30:25}));
  for(const c of Object.values(ws))if(c?.t==='n')c.z=Number.isInteger(c.v)?'#,##0;[Red](#,##0);0':'#,##0.00;[Red](#,##0.00);0';
  if(name!=='회의자료'&&rows.length>2)ws['!autofilter']={ref:X.utils.encode_range({r:1,c:0},{r:rows.length-1,c:rows[1].length-1})};
  X.utils.book_append_sheet(wb,ws,name);
 };
 const scope=quarter?months.slice(3*quarter-3,3*quarter):months;
 const tables=deck.pages.flat();
 append('회의자료',[[deck.title],[deck.note],['단위 · 백만원'],...tables.flatMap(t=>[[t.name],...t.cells.map(row=>row.map(v=>v.replaceAll('\n',' '))),[]])]);
 append('손익 원금액',[[deck.title],['부서','구분',...metricNames,'영업이익률 (%)'],...tables.flatMap(t=>[true,false].map(base=>{
  const line=periodTotals(snapshot.departments[t.unit],scope,base);
  return [t.name,base?'2026 기준':'2027 계획',...amounts(line),line?.[65]==null?null:line[65]*100];
 }))]);
 const monthly=monthlyData({...snapshot,iljin:deck.iljin});
 append(tabName,monthly.filter((r,i)=>i<2||scope.includes(r[2])&&r[7]!=null&&(tables.length>1||tables[0].unit===r[0])));
 return wb;
}
