import {placement,actualStage,ordered} from './kgm-planner.js';
import {labels,codes} from './kgm-release.js';

export const stages={none:'작업 전',...Object.fromEntries(codes.map((key,i)=>[key,labels[i]+'완료'])),unknown:'자료 없음'};
export function completedStage(work){
 if(!work)return 'unknown';
 return codes.slice().reverse().find(k=>work.times?.[k]&&(k!=='fit'||work.option!==false))||'none';
}
export function sinceHand(o,b,now=Date.now()){
 if(b?.times?.gate||!o||!['pending','assigned','hold'].includes(actualStage(o))||o.source?.carriedTo)return -1;
 const stamp=String(b?.times?.hand||'').replace(' ','T');
 if(!stamp)return -1;
 const ms=Date.parse(stamp+(/Z$|[+-]\d\d:\d\d$/.test(stamp)?'':'+09:00'));
 return Number.isFinite(ms)&&now>=ms?Math.floor((now-ms)/3600000):-1;
}
export const severity=h=>h>=48?2:h>=24?1:0;
export function priority(o,w,now){
 const h=sinceHand(o,w,now);
 return severity(h)?h:0;
}
const key=s=>String(s||'').replace(/\s/g,'').toUpperCase();
const truckKey=o=>key(o.model)+'|'+key(o.chassis);
export function adjacentPlan(data,orders,regions,work,now){
 const all=new Map(orders.map(o=>[o.id,o]));
 const sorted=ordered([...all.keys()],id=>all.get(id),'code',data.planning).map(id=>all.get(id));
 const rank=new Map(sorted.map((o,i)=>[o.id,i+1])),batches=[],left=[],counts={};
 const pools=new Map(['수도권','호남','경상','기타','코드 확인'].map(z=>[z,[]]));
 for(const o of sorted){
  const p=placement(o,data.planning),area=p.zone==='기타'||(pools.has(p.zone)&&Number.isInteger(p.sequence)&&p.sequence>0)?p.zone:'코드 확인';
  pools.get(area).push({o,p,urgency:priority(o,work.get(o.id),now),dest:key(o.destination),origin:key(o.origin||'KGM공장'),id:truckKey(o)});
 }
 for(const [zone,pool] of pools){
  counts[zone]=pool.length;
  pool.sort((a,b)=>b.urgency-a.urgency);
  for(const limit of regions.find(s=>s.zone===zone)?.slots||[]){
   if(!pool.length)break;
   const seed=pool.shift(),rows=[seed.o],used=new Set([seed.id]);
   const dist=a=>[a.dest===seed.dest?0:1,a.p.region===seed.p.region?0:1,Math.abs(a.p.sequence-seed.p.sequence)||0,
    a.p.stop&&seed.p.stop?Math.abs(a.p.stop-seed.p.stop):1e8,-a.urgency,rank.get(a.o.id)];
   const choices=pool.filter(a=>a.origin===seed.origin&&(zone!=='기타'||a.dest===seed.dest))
    .map(a=>({a,d:dist(a)})).sort((a,b)=>{for(let i=0;i<a.d.length;i++)if(a.d[i]!==b.d[i])return a.d[i]-b.d[i];return 0;});
   for(const {a} of choices){
    if(rows.length>=limit)break;
    if(used.has(a.id))continue;
    rows.push(a.o);used.add(a.id);pool.splice(pool.indexOf(a),1);
   }
   batches.push({zone,limit,rows,first:rank.get(seed.o.id),urgency:seed.urgency});
  }
  if(pool.length)left.push({zone,rows:pool.map(a=>a.o)});
 }
 batches.sort((a,b)=>b.urgency-a.urgency||a.first-b.first);
 return {batches,left,counts,rank,total:orders.length};
}
export function fitSlots(shown,free){
 const slots=new Map(free.map(r=>[r.zone,r.slots.slice().sort((a,b)=>a-b)]));
 for(const b of shown.slice().sort((a,b)=>b.limit-a.limit)){
  const pool=slots.get(b.zone)||[],i=pool.findIndex(n=>n>=b.limit);
  b.vehicleLimit=i<0?0:pool.splice(i,1)[0];
 }
 return shown.filter(b=>!b.vehicleLimit).length;
}
