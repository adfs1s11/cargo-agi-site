// Source rows keep their independent volume bases. Management fees have no quantity.
const lines=[5,6,7,8,9,10,11,12,13,14,15,16,18,19,20,22,24,25,26,28,29,30,31,32,34,35,37,38,39];
const total=values=>values.reduce((n,v)=>n+(v??0),0);
const combine=values=>values.some(v=>v!=null)?total(values):null;
// Only relabel confirmed source dimensions. Do not infer a route for a
// brand-only dispatch aggregate or reassign the unclassified KGM line.
export function workLabels(row){
 const parts=row.desc.split(' · ');
 const raw=parts.at(-2)||'',site=parts.slice(0,-2).join(' · ');
 const party=raw.replace(/\s/g,'').toUpperCase();
 const brand=row.brand.trim().toUpperCase();
 const label=(job,name=raw)=>({site,party:name,job,desc:[site,name,job].filter(Boolean).join(' · ')});
 if(['TESLA','테슬라'].includes(brand)){
  if(party==='PH선광')return label('인바운드','PH선광');
  if(party==='삼성SDS')return label('출고(아웃바운드)','삼성SDS');
 }
 if(brand==='KGM'){
  if(/내수/.test(site))return label('내수');
  if(/수출/.test(site))return label('수출');
  if(/KG지사/.test(site))return label('지사 기타');
 }
 return label(parts.at(-1));
}

export function readPlan(wb){
 const ws=wb.Sheets[wb.SheetNames.find(n=>/매출추정\s*2026\s*매출/.test(n))];
 if(!ws||ws.E4?.v!=='브랜드'||ws.H51?.v!=='지급단가'||ws.A41?.v!=='합계'||ws.A88?.v!=='합계')throw Error('2026 매출추정 시트의 브랜드·수량·단가 양식을 확인하세요.');
 const entry=(r,c)=>ws[(c>26?'A':'')+String.fromCharCode(65+(c-1)%26)+r];
 function value(r,c){
  const cell=entry(r,c);
  if(!cell||cell.v==null||cell.v==='')return null;
  if(cell.t==='e'||!Number.isFinite(cell.v))throw Error(r+'행 '+c+'열의 숫자 또는 수식 결과를 확인하세요.');
  return cell.v;
 }
 function label(r,c){
  const merge=ws['!merges']?.find(({s,e})=>s.c===c-1&&e.c===s.c&&s.r<r&&e.r>=r-1);
  return String(entry(merge?merge.s.r+1:r,c)?.v??'').trim();
 }
 for(let m=0;m<12;m++)for(const r of [3,50]){
  const h=entry(r,9+m*2)?.v;
  if(h!==m+1&&h!==(m+1)+'월')throw Error('월별 수량과 금액 열의 순서를 확인하세요.');
 }
 const rows=lines.map(id=>{
  const party=label(id,3),job=label(id,4),brand=label(id,5)||party||job;
  if(!brand||!party||!job)throw Error(id+'행의 거래처 또는 분류를 확인하세요.');
  const monthly=Array.from({length:12},(_,j)=>{
   const c=9+j*2;
   const a=[value(id,c),value(id,c+1),value(id+47,c),value(id+47,c+1)];
   if(a[0]<0||a[2]<0)throw Error(id+'행의 수량을 확인하세요.');
   return a;
  });
  return {id,brand,desc:[label(id,2),party,job].filter(Boolean).join(' · '),exclude:[30,35,39].includes(id),monthly};
 });
 return {rows,original:[value(41,7),value(88,7)]};
}
export function fromFacts(facts,closed,volumeOnly=false){
 const groups=new Map();
 for(const x of facts){
  if(closed&&!x.closed)continue;
  if(!groups.has(x.brand))groups.set(x.brand,{brand:x.brand,id:x.brand,desc:volumeOnly?'배정 대수 · 단가 직접 입력':closed?'양쪽 마감':'양쪽 금액 확인',monthly:Array.from({length:12},()=>[null,null,null,null])});
  const a=groups.get(x.brand).monthly[x.m-1];
  [x.qty,x.sale,x.qty,x.buy].forEach((v,i)=>{if(Number.isFinite(v))a[i]=(a[i]??0)+v;});
 }
 return Array.from(groups.values());
}
export function baseLine(row,period){
 const ms=period.map(m=>row.monthly[m-1]);
 const [qty,sale,bq,buy]=[0,1,2,3].map(i=>combine(ms.map(a=>a[i])));
 const fixed=i=>total(ms.map(a=>!a[i]?a[i+1]:0));
 const rate=(q,n,i)=>q&&n!=null&&!ms.some(a=>a[i]&&a[i+1]==null)?(n-fixed(i))/q:null;
 return {...row,qty,bq,sale,buy,sRate:rate(qty,sale,0),bRate:rate(bq,buy,2),fs:fixed(0),fb:fixed(2),missing:ms.some(([q,s,b,p])=>q&&s==null||b&&p==null)};
}
export function scenario(a,edit={}){
 const f=k=>1+(edit[k]??0)/100;
 const qty=edit.units??(a.qty==null?null:edit.q?Math.round(a.qty*f('q')):a.qty);
 // The comparison keeps both original counts. Only the plan uses a common count.
 const bq=a.qty||edit.units!=null?qty:a.bq;
 const costBasis=a.qty&&a.qty!==a.bq&&a.bRate!=null?(a.buy-a.fb)/a.qty:a.bRate;
 const change=(rate,override,key)=>edit[override]??(rate==null?null:rate*f(key));
 const sRate=change(a.sRate,'price','s'),bRate=change(costBasis,'cost','b');
 const amount=(q,rate,fixed,base)=>q?rate==null?null:fixed+q*rate:base==null&&!fixed?null:fixed;
 const sale=amount(qty,sRate,a.fs,a.sale),buy=amount(bq,bRate,a.fb,a.buy);
 const incomplete=!!(qty&&sale==null||bq&&buy==null);
 if([qty,bq,sale,buy].some(v=>v!=null&&!Number.isSafeInteger(Math.round(v))))return {qty,bq,sRate,bRate,sale:null,buy:null,incomplete:true,exclude:a.exclude};
 return {qty,bq,sRate,bRate,sale,buy,incomplete,exclude:a.exclude};
}
export function aggregate(rows){
 const sum=k=>combine(rows.map(r=>r[k]));
 const qty=combine(rows.filter(r=>!r.exclude).map(r=>r.qty));
 const sale=sum('sale'),buy=sum('buy'),gp=rows.some(r=>r.incomplete||r.missing)||sale==null||buy==null?null:sale-buy;
 return {qty,sale,buy,gp,margin:sale&&gp!=null?gp/sale:null};
}
