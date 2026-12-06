export const services={pls:'PLS · 수입 보세',ph:'PH선광 · 수입 보세',kgm:'KGM · 수출'};
export const brands={pls:['VOLVO','BYD','POLSTAR'],ph:['TESLA','ZEEKR'],kgm:['KGM']};
export const stages={planned:'예정',moving:'운송 중',done:'완료',cancelled:'취소'};
export const sides={sale:'매출',purchase:'매입'};
export function monday(day){
 const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);
}
export function weekly(rows,from,to,finance){
 const groups=new Map();
 function bucket(day,r){
  if(!day||day<from||day>to)return;
  const week=monday(day),key=JSON.stringify([week,r.service,r.brand]);
  if(!groups.has(key))groups.set(key,{week,service:r.service,brand:r.brand,planned:0,done:0,sale:0,purchase:0});
  return groups.get(key);
 }
 for(const r of rows){
  if(r.stage==='cancelled')continue;
  const plan=bucket(r.planned,r);if(plan)plan.planned+=r.units;
  const actual=r.stage==='done'&&bucket(r.completed,r);if(actual)actual.done+=r.units;
  if(finance)for(const side of Object.keys(sides)){
   const charge=r.charges?.[side],closed=bucket(charge?.closed_on,r);if(closed)closed[side]+=charge.amount;
  }
 }
 return [...groups.values()].sort((a,b)=>a.week.localeCompare(b.week)||a.service.localeCompare(b.service)||a.brand.localeCompare(b.brand));
}
