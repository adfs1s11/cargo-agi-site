// Master lists use visible labels. Operational sequences (runs, dates and scores) keep their own order.
const korean=new Intl.Collator('ko-KR',{usage:'sort',numeric:true,sensitivity:'base'});
const normalized=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ');
export function directoryCompare(a,b){
 const x=normalized(a),y=normalized(b);
 return x&&y?korean.compare(x,y):Number(!x)-Number(!y);
}
export function directoryOrder(rows,...fields){
 const keys=fields.length?fields:[row=>row];
 return rows.map(row=>({row,labels:keys.map(get=>get(row))})).sort((a,b)=>{
  for(let i=0;i<keys.length;i++){
   const order=directoryCompare(a.labels[i],b.labels[i]);
   if(order)return order;
  }
  return 0;
 }).map(item=>item.row);
}
