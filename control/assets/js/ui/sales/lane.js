import {productFamily,displayProduct} from '../../core/product-family.js';
export const txt=v=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase();
const known=new Map(Object.entries({TESLA:'TESLA',테슬라:'TESLA',MBK:'MBK',BENZ:'MBK',벤츠:'MBK',VOLVO:'VOLVO',볼보:'VOLVO',BYD:'BYD',지커:'ZEEKR',ZEEKR:'ZEEKR',POLSTAR:'POLSTAR',POLESTAR:'POLSTAR',폴스타:'POLSTAR'}));
const brand=v=>known.get(txt(v))||txt(v);
const valid=v=>v&&!/^(?:[-.]+|기타|없음|미정|미상|미등록|NULL|UNKNOWN|N\/A|0)$/.test(txt(v));
export function catalog(products){
 const names=new Map(),families=new Map(),memo=new Map();
 for(const item of products||[]){
  const p=displayProduct(item);
  if(p.active===false||p.status==='inactive'||!valid(p.model)||!p.brand)continue;
  const rep=p.recordType==='representative'&&p.familyKey;
  if(rep)families.set(rep,{key:rep,name:p.model,brand:brand(p.brand)});
  const key=txt(p.model);
  if(!names.has(key))names.set(key,[]);
  names.get(key).push(p);
 }
 return (value,make='')=>{
  const model=txt(value),b=brand(make),id=JSON.stringify([model,b]);
  if(memo.has(id))return memo.get(id);
  const resolve=()=>{
   if(!valid(model)||/^[A-HJ-NPR-Z0-9]{17}$/.test(model))return null;
   const products=names.get(model)||[];
   if(new Set(products.map(p=>brand(p.brand))).size>1)return null;
   const f=productFamily({model}),rep=families.get(f.key);
   if(rep){
    if((b&&known.has(b)&&b!==rep.brand)||products.some(p=>brand(p.brand)!==rep.brand))return null;
    return rep;
   }
   if(products.length){
    const br=brand(products[0].brand);
    if(b&&known.has(b)&&b!==br)return null;
    return {key:JSON.stringify([br,model]),name:products[0].model,brand:br};
   }
   return null;
  };
  const result=resolve();memo.set(id,result);return result;
 };
}
export const lane=(party,o,d,f,q)=>JSON.stringify([party,txt(o),txt(d),f?.key||'',q]);
export function checkPattern(rows){
 const amounts=new Set(rows.map(x=>x.a)),flags=[];
 if(!rows.length)return ['이력 없음'];
 if(rows.some(x=>!Number.isSafeInteger(x.a)||!Number.isSafeInteger(x.q)||x.q<1||x.a<=0||x.a%x.q||x.a/x.q>999999999))flags.push('금액·대수 확인');
 if(rows.some(x=>x.v!==Math.round(x.a/10)))flags.push('세액 차이');
 if(amounts.size>1){
  const sorted=rows.slice().sort((a,b)=>a.first.localeCompare(b.first));
  let end='',price,overlap=false;const seen=new Set();
  for(const x of sorted){
   if(price!==x.a&&(seen.has(x.a)||end>=x.first))overlap=true;
   seen.add(x.a);price=x.a;if(x.last>end)end=x.last;
  }
  flags.push(overlap?'단가 혼재 · 오기입 의심':'시기별 단가 변경');
 }
 return flags;
}
export function makeBook(target,raw,prices,products){
 const resolve=catalog(products),hist=new Map(),approvals=new Map(),neighbors=new Map(),other=new Map();
 const put=(map,key,v)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(v)};
 const route=(o,d,q)=>JSON.stringify([txt(o),txt(d),q]);
 const modelKey=v=>txt(v).replace(/^[12]\d{3} *\/ */,'').replace(/\s/g,'');
 for(const x of raw){
  const f=resolve(x.model);
  put(neighbors,route(x.o,x.d,x.q),x);
  if(!f)continue;
  put(hist,lane(target,x.o,x.d,f,x.q),x);
  put(other,lane(target,x.o,x.d,f,0),x);
 }
 for(const x of prices){
  if(x.party!==target)continue;
  const f=resolve(x.model);
  const key=f?lane(target,x.origin,x.dest,f,1):JSON.stringify([txt(x.origin),txt(x.dest),txt(x.model)]);
  put(approvals,key,x);
 }
 const routes=new Map();
 for(const x of raw){
  const f=resolve(x.model);if(!f)continue;
  put(routes,JSON.stringify([f.key,x.q,txt(x.o)]),x);
 }
 const similar=(a,b)=>{
  const x=txt(a).replace(/\s+/g,''),y=txt(b).replace(/\s+/g,'');
  if(x===y)return true;
  if(x.length<3||Math.abs(x.length-y.length)>1)return false;
  let i=0;while(x[i]===y[i])i++;
  return x.slice(i+(x.length>=y.length?1:0))===y.slice(i+(x.length<=y.length?1:0));
 };
 const cache=new Map();
 return function lookup(order,qty){
  const {origin:o,destination:d,date,model}=order,f=resolve(model,order.brand);
  const key=lane(target,o,d,f,qty);
  const code=JSON.stringify([key,date,txt(model)]);
  if(cache.has(code))return cache.get(code);
  const examine=()=>{
   const info={name:f?.name||model,qty,key,rows:[],flags:[],date};
   const hold=why=>({...info,flags:[why]});
   if(!Number.isSafeInteger(qty)||qty<=0||!valid(o)||!valid(d)||!valid(model)||!/^\d{4}-\d\d-\d\d$/.test(date))return hold('구간·대수·차종 확인');
   const list=(f?hist.get(key):null)||[];
   const past=list.filter(x=>x.last<date);
   info.rows=past;
   const used=approvals.get(f?key:JSON.stringify([txt(o),txt(d),txt(model)]))||[];
   const active=used.filter(x=>qty===1&&x.starts<=date).sort((a,b)=>b.starts.localeCompare(a.starts));
   const newest=active[0];
   if(newest){
    const current=new Map();for(const r of active){const k=JSON.stringify([r.model,r.origin,r.dest]);if(!current.has(k))current.set(k,+r.price)}
    if(new Set(current.values()).size>1)return hold('같은 적용일 승인단가 충돌');
    info.approved=newest;info.price=+newest.price;
    if(!Number.isSafeInteger(info.price)||info.price<=0)return hold('승인금액 확인');
    if(past.some(x=>x.last>=newest.starts&&(x.a!==info.price||x.v!==Math.round(x.a/10))))info.flags.push('승인 후 이력 차이');
    return info;
   }
   if(used.length)return hold('승인 적용일 전');
   if(!past.length){
    const near=neighbors.get(route(o,d,qty))||[],s=modelKey(model);
    if(s.length>=4&&near.some(x=>{
     const t=modelKey(x.model);
     return x.last<date&&t!==s&&t.length===s.length&&[...s].filter((v,i)=>v!==t[i]).length===1;
    }))return hold('유사 차종 · 오타 확인');
    if(!f)return hold('상품차량 기준표 확인');
    if(list.length)return hold('선행 이력 없음');
    if((routes.get(JSON.stringify([f.key,qty,txt(o)]))||[]).some(x=>x.last<date&&similar(x.d,d)))return hold('유사 도착지 · 오타 확인');
    if(other.has(lane(target,o,d,f,0)))return hold('대수 불일치');
    return hold('이력 없음');
   }
   info.flags=checkPattern(past);
   if(!info.flags.length)info.price=past[0].a/qty;
   return info;
  };
  const answer=examine();cache.set(code,answer);return answer;
 };
}
