import {readDeliveries} from './delivery-query.js';
import {inferDestination} from '../assets/js/core/destination-regions.js';

const norm=x=>x.normalize('NFKC').toUpperCase().replace(/[^\p{L}\d]/gu,'');
function modelName(model){
  return norm(model).replace(/^(BYDCARS|BYD|비야디|비와이디)/,'')
    .replace(/(?:씨|시|씰|실)라이(?:언|온)/g,'SEALION').replace(/아토/g,'ATTO')
    .replace(/돌핀/g,'DOLPHIN').replace(/씰|^실$/g,'SEAL');
}
function placeName(v){return norm(v).replace(/BYDCARS|BYDAUTO|BYD|비야디|비와이디|특별자치시|특별시|광역시/g,'');}
const territory=v=>inferDestination(v).region;
function match(r,p){
  if(p.model){
    const a=modelName(r.model),b=modelName(p.model);
    if(!b||b==='SEAL'&&a.startsWith('SEALION')||a!==b&&!a.startsWith(b))return false;
  }
  if(p.region&&territory(r.destination)!==p.region)return false;
  if(p.place){
    const label=placeName(r.destination),filter=placeName(p.place);
    if(!filter||!label.includes(filter))return false;
  }
  return true;
}

// Read the authenticated customer projection only. A failed or partial read must
// never be interpreted as an empty dispatch board.
export async function orderMatches(read,scope,q){
  const intent={kind:q.vin?'vin':'date',q:q.vin,from:q.day||q.from||scope.allowedFrom,to:q.day||q.to||scope.allowedTo,compound:true};
  let cursor=null,at,all=[],sum;
  do{
    const p=await readDeliveries(read,scope,'BYD',intent,cursor);
    if(p.total>10000)throw Error('invalidPage');
    all.push(...p.rows);at=p.at;cursor=p.cursor;sum=p.summary;
  }while(cursor);
  const out=[];
  for(const r of all){
    if(q.pair&&r.date!==q.from&&r.date!==q.to||!match(r,q))continue;
    const assignment=r.status==='배차 연기'?'배차 대기':r.status;
    if(q.assignment&&q.assignment!==assignment)continue;
    const row={...r,assignment,region:territory(r.destination)};
    if(q.exact&&row[q.exact.key]!==q.exact.label)continue;
    out.push(row);
  }
  const units=sum&&out.length===all.length?sum.units:out.reduce((n,r)=>n+r.units,0);
  return {rows:out,at,units};
}
export function orderGroups(rows,key){
  const groups=new Map();
  for(const r of rows){
    const k=r[key]||'확인 필요';
    groups.set(k,(groups.get(k)||0)+r.units);
  }
  return [...groups].sort((a,b)=>key==='date'?a[0].localeCompare(b[0]):b[1]-a[1]);
}
