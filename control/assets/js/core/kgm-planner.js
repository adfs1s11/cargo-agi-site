import {KGM_STATUS,validDay} from './kgm-model.js';
export function releaseClock(value){
 const raw=String(value??'').trim();
 let m=raw.match(/^(?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}[ T])?([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/)||raw.match(/^([01]?\d|2[0-3])([0-5]\d)$/);
 if(m)return m[1].padStart(2,'0')+':'+m[2];
 if(/^(0?\.\d+|0)$/.test(raw)){
  const t=Math.min(1439,Math.round(Number(raw)*1440));
  return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
 }
 return '';
}
const text=v=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,' ');
const collate=new Intl.Collator('ko',{numeric:true,sensitivity:'base'});
const cmp=(a,b)=>a&&b?collate.compare(a,b):a?-1:b?1:0;
const rank=x=>Number.isInteger(x)&&x>0?x:Number.MAX_SAFE_INTEGER;

// Keep the persisted fleet key '경상' and use the same label on all KGM screens.
export const zoneLabel=zone=>zone==='경상'?'경상권':zone;
const factory=new Set(['공장','KGM','KGM공장','KGM평택공장','평택공장','KGM출고장','출고장','출고']);
function externalMove(value){
 const route=value.replace(/\s/g,'').replaceAll('->','→');
 return /^[가-힣A-Za-z]{1,24}→[가-힣A-Za-z]{1,24}$/.test(route)&&!factory.has(route.split('→')[0].toUpperCase());
}
export function placement(row,dict){
 const key=text(row.region),entry=dict?.regions?.[key];
 const dst=row.stop?.destination===row.destination?row.stop:null;
 const matches=dst&&(!key||text(dst.region)===key);
 const region=key||(matches?dst.region:'');
 const code=entry||dict?.regions?.[region];
 const external=externalMove(key)||key==='기타'||['reverse','special','recover'].includes(row.routeKind),conflict=!external&&!!(dst&&!matches);
 const zone=external?'기타':conflict?'미분류':
  ['수도권','충청','강원'].includes(code?.zone)?'수도권':
  ['호남','제주'].includes(code?.zone)?'호남':code?.zone==='경상'?'경상':'미분류';
 return {region,zone,sequence:code?.sequence,stop:matches?dst.sequence:null,
  conflict,destination:text(row.destination)};
}
// The destination sheet's sequence is global, independent of the area code.
export function destinationSequence(row){
 const destination=String(row.destination??'').trim(),stop=row.stop;
 if(!destination||destination!==String(stop?.destination??'').trim())return null;
 return rank(stop.sequence)===Number.MAX_SAFE_INTEGER?null:stop.sequence;
}
export function ordered(ids,read,mode,dict,descending=false){
 const index=new Map(ids.map(id=>[id,mode==='destination'?destinationSequence(read(id)):placement(read(id),dict)]));
 const dir=descending?-1:1;
 const compare=(x,y)=>x&&y?dir*cmp(x,y):cmp(x,y);
 const byRank=(x,y)=>rank(x)===Number.MAX_SAFE_INTEGER||rank(y)===Number.MAX_SAFE_INTEGER?rank(x)-rank(y):dir*(x-y);
 return ids.slice().sort((i,j)=>{
  const a=index.get(i),b=index.get(j);
  if(mode==='destination')return byRank(a,b);
  if(mode==='releaseTime'){
   const x=read(i),y=read(j);
   return compare(validDay(x.releaseDate)?x.releaseDate:'',validDay(y.releaseDate)?y.releaseDate:'')||
    compare(releaseClock(x.releaseTime),releaseClock(y.releaseTime));
  }
  if(mode==='status')return compare(KGM_STATUS[actualStage(read(i))],KGM_STATUS[actualStage(read(j))]);
  if(mode==='code')return byRank(a.sequence,b.sequence)||byRank(a.stop,b.stop);
  if(mode==='zone'){
   const az=a.zone==='미분류'?'':a.zone,bz=b.zone==='미분류'?'':b.zone;
   const diff=compare(az,bz);if(diff)return diff;
  }else if(mode!=='local'){
   const key=r=>mode==='driver'?r.assignment?.driverName||r.sourceDriver:mode==='tp'?r.assignment?.tp||r.sourceTp:r[mode];
   const secondary={model:'chassis',customer:'customerName',driver:'sourceTp'}[mode];
   const second=r=>mode==='driver'?r.assignment?.tp||r.sourceTp:r[secondary];
   return compare(text(key(read(i))),text(key(read(j))))||(secondary?compare(text(second(read(i))),text(second(read(j)))):0);
  }
  return compare(a.region,b.region)||compare(a.destination,b.destination);
 });
}
export function moveRows(ids,group,target,after=false){
 const picked=new Set(group);
 if(!picked.size||picked.has(target)||target!=null&&!ids.includes(target))return ids;
 const rest=ids.filter(id=>!picked.has(id)),to=target==null?rest.length:rest.indexOf(target)+Number(after);
 rest.splice(to,0,...ids.filter(id=>picked.has(id)));
 return rest;
}
export const actualStage=o=>o.status==='completed'?o.status:o.trip||o.status;
export function groupsFor(data){
 const sets=new Map();
 for(const row of data.orders){
  const a=row.assignment;
  const draft=row.draft;
  if(!draft&&!['assigned','transit','completed'].includes(row.status))continue;
  const rid=row.resourceId||a?.resourceId||'';
  const key=draft?'d:'+draft.id:row.resourceId&&row.turn?'r:'+rid+':'+row.turn:
    's:'+(a?.masterDriverId||rid||row.id);
  if(!sets.has(key))sets.set(key,{key,rid,draft:draft?.id,turn:row.turn,driver:a?.driverName||'',vehicle:a?.vehicleNo||'',rows:[]});
  sets.get(key).rows.push(row);
 }
 return [...sets.values()];
}
export function useOf(data,resource,selected=[],turn=1){
 const excluded=new Set(selected.map(o=>o.id));
 const all=data.orders.filter(o=>o.resourceId===resource.id&&['assigned','transit','completed'].includes(o.status));
 const n=status=>all.filter(o=>actualStage(o)===status).length;
 const used=all.filter(o=>!excluded.has(o.id)&&Number(o.turn)===Number(turn)).length;
 const unplanned=data.orders.filter(o=>!o.resourceId&&o.status==='assigned'&&(o.assignment?.resourceId===resource.id||
    (resource.masterDriverId&&o.assignment?.masterDriverId===resource.masterDriverId))).length;
 return {used,free:resource.capacity-used,unplanned,assigned:n('assigned'),transit:n('transit'),completed:n('completed'),
  turns:[...new Set(all.map(o=>o.turn).filter(Boolean))].sort((a,b)=>a-b)};
}
