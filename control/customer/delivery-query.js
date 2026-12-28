// Chat questions stay in the browser. Only structured filters cross the portal boundary.
export const brandNames = {BYD:'BYD', ZEEKR:'Zeekr'};
export function koreaDay(delta=0, now=Date.now()){
  return new Date(now + 9*3600000 + delta*86400000).toISOString().slice(0,10);
}
const labels = {
  '배정 완료':'배차 완료', '배정 대기':'배차 대기', '배차 연기':'배차 연기',
  '정보 확인 중':'정보 확인 중', '취소':'취소', '미출고':'미출고', '지원':'지원', '집계 제외':'집계 제외'
};
export const statusText = s=>Object.hasOwn(labels,s) ? labels[s] : '정보 확인 중';
export const vinText = value=>String(value||'').trim().toUpperCase();
export function question(text, now=Date.now()){
  const t=text.trim().normalize('NFKC'), compact=t.replace(/\s/g,'');
  if(/운임|정산|요금|운송료|금액|비용|단가|가격|매입|매출|얼마|내부메모|(?:기사|운전자).*(?:전화|누구|이름|성함|번호|연락|정보)|연락처|전화번호|개인정보/.test(compact))return {kind:'private'};
  if(/담당|문의|상담|사고|파손|지연|늦|변경|취소|분실|훼손/.test(compact))return {kind:'contact'};
  if(/배송중|운송중|배송완료|인도완료|도착|출발|위치|어디|언제|몇시|실시간|소요시간|출고완료/.test(compact))return {kind:'tracking'};
  const raw=t.toUpperCase().replace(/(?:^|[^A-Z0-9])VIN(?=[0-9A-Z]{6,17}(?![A-Z0-9]))/g,' ');
  const numbers=(raw.match(/[A-Z0-9]+/g)||[]).filter(s=>s.length>=6 && /\d/.test(s));
  if(numbers.length) {
    if(numbers.length!==1 || numbers[0].length>17)return {kind:'vinHelp'};
    return {kind:'vin',q:numbers[0]};
  }
  if(/차대|VIN/i.test(t)||/^[A-Z0-9]+$/i.test(t))return {kind:'vinHelp'};
  let date='',relative='';
  const d=t.match(/(?<!\d)(?:(20\d{2})\s*[-./년]\s*)?(\d{1,2})\s*[-./월]\s*(\d{1,2})(?:일)?(?!\d)/);
  if(d){
    date=[d[1]||koreaDay(0,now).slice(0,4),d[2].padStart(2,'0'),d[3].padStart(2,'0')].join('-');
    if(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)return {kind:'badDate'};
  }else{
    const words={'어제':-1,'전일':-1,'오늘':0,'금일':0,'내일':1,'익일':1,'모레':2};
    relative=Object.keys(words).find(w=>t.includes(w));
    if(!relative&&/주말|주간|이번주|다음주|지난주|지난달|다음달|이번달|[월화수목금토일]요일|\d+일|기간|주일/.test(compact))return {kind:'badDate'};
    if(!relative&&!/배차|배정|현황|배송|미출고|대기|확인중|운송|연기/.test(compact))return {kind:'help'};
    relative=relative||'오늘';
    date=koreaDay(words[relative],now);
  }
  const status=/연기/.test(compact)?'배차 연기':/미배차|미배정|대기|배차안|배정안/.test(compact)?'미배차':
    /확인중/.test(compact)?'정보 확인 중':/미출고/.test(compact)?'미출고':
    /(?:배차|배정)(?:완료|된|됐|되었|확정)/.test(compact)?'배정 완료':'';
  return {kind:'date',date,relative,status};
}

function invalid(){throw Error('invalidPage');}
function allowedRow(r){
  // A positive allow-list keeps staff and pricing fields out of the conversation.
  const {id,date,model,vin,origin,destination,status}=r;
  const units=['배정 완료','배정 대기','배차 연기'].includes(status)&&Number.isSafeInteger(r.count)&&r.count>0?r.count:0;
  return {id,date,units,model:String(model||'차종 확인 중'),vin:vinText(vin),
    origin:String(origin||'확인 중'),destination:String(destination||'확인 중'),status:statusText(status)};
}
// VIN search must exhaust every page, including false positives from route/model search.
// Day lists are paged on demand but the totals always cover the whole filtered result.
export async function readDeliveries(read, scope, brand, intent, cursor=null){
  if(!Object.hasOwn(brandNames,brand)||!scope.brands.includes(brand))throw Error('scope');
  const byVin=intent.kind==='vin';
  const from=intent.date||intent.from||(byVin&&scope.allowedFrom),to=intent.date||intent.to||(byVin&&scope.allowedTo);
  if(!from||!to||from<scope.allowedFrom||to>scope.allowedTo||from>to)throw Error('range');
  const limit=intent.compound?500:200, rows=[], ids=new Set(cursor?.ids);
  let offset=cursor?.offset||0, revision=cursor?.revision, total=cursor?.total, page;
  do {
    const query={from,to,brand,limit,offset,status:intent.status||'',q:byVin?intent.q:''};
    if(revision)query.revision=revision;
    page=await read(query);
    if(!page||page.brand!==brand||!page.brands?.includes(brand)||page.allowedFrom!==scope.allowedFrom||
       page.allowedTo!==scope.allowedTo||page.from!==from||page.to!==to)throw Error('scope');
    if(!page.revision||!Array.isArray(page.rows)||!Number.isSafeInteger(page.total)||page.total<0||
       (revision&&(page.revision!==revision||page.total!==total))||!Number.isFinite(Date.parse(page.queriedAt)))invalid();
    revision=page.revision;total=page.total;
    const end=offset+page.rows.length;
    if(page.rows.length>limit||end>total||end<total&&!page.rows.length||
       page.nextOffset!==(end<total?end:null))invalid();
    for(const r of page.rows){
      if(!r?.id||ids.has(r.id))invalid();
      if(r.brand!==brand||!r.date||r.date<from||r.date>to)throw Error('scope');
      ids.add(r.id);
      if(!byVin||vinText(r.vin).endsWith(intent.q))rows.push(allowedRow(r));
    }
    offset=page.nextOffset;
  }while(byVin&&offset!==null);
  const summary=page.summary;
  if(!byVin&&(!summary||!['units','assigned','pending','checking'].every(k=>Number.isSafeInteger(summary[k])&&summary[k]>=0)
     ||summary.assigned+summary.pending!==summary.units))invalid();
  return {rows,summary:byVin?null:summary,at:page.queriedAt,total:byVin?rows.length:total,
    cursor:offset===null?null:{offset,revision,total,ids}};
}
