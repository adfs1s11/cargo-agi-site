import {units} from './profit-form.js';
export const groups={5:[3,4],8:[2,5,6,7],14:[11,12,13],18:[15,16,17],19:[0,1,8,9,10,14,18],22:[20,21],25:[23,24],27:[22,23,26],28:[27,24],31:[29,30],35:[33,34],36:[31,32,35],37:[19,28,36]};
export const rates=[35,65,69], totals=[5,16,17,31,34,36,59,64,68,...rates];
export const months=Array.from({length:12},(_,i)=>i+1);
export const detail=Array.from({length:65},(_,i)=>i+5).filter(r=>!totals.includes(r));
export function sum(values){
 const nums=values.filter(x=>x!=null);
 return nums.length?nums.reduce((a,b)=>a+b,0):null;
}
export function compute(get){
 const a={};
 for(const r of detail)a[r]=get(r);
 const range=(i,j)=>sum(Array.from({length:j-i+1},(_,k)=>a[i+k]));
 a[5]=range(6,15);a[17]=range(18,30);a[31]=range(32,33);a[16]=sum([a[17],a[31]]);
 a[59]=range(60,63);a[36]=range(37,59);
 const diff=(x,y)=>x==null&&y==null?null:(x??0)-(y??0);
 a[34]=diff(a[5],a[16]);a[64]=diff(a[34],a[36]);a[68]=diff(sum([a[64],a[66]]),a[67]);
 for(const r of rates)a[r]=a[5]?a[r-1]/a[5]:null;
 return a;
}
export function sheet(book,year,mode,u,period=months){
 const data=book[year]?.[mode]||{};
 function read(id,m,r){
  const key=[id,m,r];
  if(Object.hasOwn(data,key))return data[key];
  if(!groups[id])return null;
  return sum([...groups[id].map(i=>read(i,m,r)),data[['delta',m,id,r]]]);
 }
 return compute(r=>sum(period.map(m=>read(u,m,r))));
}
export function importSheet(wb,from,to){
 const result={};
 units.forEach((name,id)=>{
  const s=wb.Sheets[name];
  if(!s||s.A4?.v!=='항목'||s.N4?.v!=='12월')throw Error(name+' 시트 양식을 확인하세요.');
  if(groups[id])return;
  for(const m of months.slice(from-1,to))for(const r of detail){
   const c=s[String.fromCharCode(66+m)+r];
   if(!c||c.v==null||c.v==='')continue;
   if(!Number.isFinite(c.v))throw Error(name+' '+m+'월 '+r+'행 숫자 확인 필요');
   result[[id,m,r]]=c.v;
  }
 });
 // Preserve source subtotal classifications without freezing subsequent detail edits.
 const visited=new Set();
 function reconcile(id){
  if(!groups[id]||visited.has(id))return;
  groups[id].forEach(reconcile);
  visited.add(id);
  for(const m of months.slice(from-1,to)){
   const current=sheet({0:{a:result}},0,'a',id,[m]);
   for(const r of detail){
    const value=wb.Sheets[units[id]][String.fromCharCode(66+m)+r]?.v;
    if(!Number.isFinite(value))continue;
    const delta=value-(current[r]??0);
    if(Math.abs(delta)>0.00001)result[['delta',m,id,r]]=delta;
   }
  }
 }
 reconcile(37);
 return result;
}
