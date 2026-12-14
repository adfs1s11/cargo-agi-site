const aliases=new Map([
 ["mbk","메르세데스벤츠코리아"],["롯데미청구","롯데미청구건"],["gm미청구건","gm미청구"],
 ['스카이넥트웍스','스카이네트웍스'],['스카이네트워스','스카이네트웍스'],
 ['한성자동차자동차','한성자동차'],['mercedesbenzkorea','메르세데스벤츠코리아'],['cadillackorea','캐딜락코리아'],
 ['cadillac','캐딜락'],['gm부평','지엠부평'],['samsungsds','삼성sds'],['samsungsdstesla','삼성sds테슬라'],['삼성sdstesla','삼성sds테슬라']
]);
export function partyKey(value){
 const stripped=String(value??'').normalize('NFKC').toLowerCase().replace(/주식회사|\(\s*주\s*\)/g,'').replace(/[\s·-]+/g,'');
 return aliases.get(stripped)||stripped;
}
// Normalize order labels without editing the source records or merging separate trips.
const preferredLabels=new Map([
 ['스카이네트웍스','스카이네트웍스'],['한성자동차','한성자동차(주)'],
 ['캐딜락코리아','캐딜락코리아'],['캐딜락','캐딜락'],['지엠부평','GM부평'],
 ['gm부평미청구','GM부평 미청구'],['gm창원','GM창원'],['gm미청구','GM 미청구건'],
 ['롯데미청구건','롯데 미청구건'],['메르세데스벤츠코리아','메르세데스벤츠코리아 주식회사'],
 ['삼성sds','삼성SDS'],['삼성sds테슬라','삼성SDS 테슬라']
]);
export function orderCustomer(raw){
 const label=String(raw??'').trim().replace(/\s+/g,' ').replace(/\s*-\s*/g,'-');
 const key=partyKey(label);
 return preferredLabels.get(key)??label.replace(/^ph\s*선\s*광(?=-|$)/i,'PH선광');
}
export function saleGroupKey(day,name){
 return JSON.stringify([day,validParty(name)?partyKey(name):String(name??'').trim()]);
}
export function groupSaleSummary(rows,nameOf=orderCustomer){
 const buckets=new Map(),labels=new Map();
 for(const row of rows){
  const key=saleGroupKey(row.day,nameOf(row.customer));
  const customer=nameOf(row.customer),id=saleGroupKey('',customer);
  if(!labels.has(id))labels.set(id,customer);
  const b=buckets.get(key)??{day:row.day,customer:labels.get(id),total:0,closed:0};
  b.total+=Number(row.total);
  b.closed+=Number(row.closed);
  buckets.set(key,b);
 }
 return buckets;
}

export async function readOrderNames(profile,rpc){
 if(!['admin','dispatch','settlement'].includes(profile?.role))return orderCustomer;
 try{
  const names=await rpc('mm_order_party_names',{}, {timeoutMs:2500});
  return raw=>{const k=partyKey(raw);return names&&Object.hasOwn(names,k)&&names[k]||orderCustomer(raw);};
 }catch{return orderCustomer;}
}
export function displayBillingCustomer(raw){
 const key=partyKey(raw);
 if(key==='mbk'||key==='메르세데스벤츠코리아')return '메르세데스벤츠코리아 주식회사';
 if(key==='롯데미청구건')return '롯데 미청구건';
 if(key==='기타')return '기타 거래처';
 return orderCustomer(raw);
}
export function validParty(value){
 const raw=String(value??'').normalize('NFKC').trim();
 return !!partyKey(raw)&&/[가-힣a-z]/i.test(raw)&&!/^\d{4}[-./년]\s*\d|^(sun|mon|tue|wed|thu|fri|sat)\s|gmt[+-]\d/i.test(raw);
}
export function canRegisterParty(label){
 return validParty(label)&&!/(미청구|회송차량)|^(기타|지원|취소|미배차|미출고|사장님차량|없음|미입력|미정|해당없음|미등록|미확인|운전자|거래처명?|null|undefined)$/i.test(partyKey(label));
}
export function indexParties(parties){
 const index=new Map();
 for(const p of parties.filter(p=>p.kind==='sale')){
  for(const v of [p.name,...(p.sources||[])]){
   if(!validParty(v))continue;
   const key=partyKey(v),old=index.get(key);
   index.set(key,old===undefined||old===p.name?p.name:null);
  }
 }
 return value=>{const k=partyKey(value);return !validParty(value)?'원본 표기 확인':index.has(k)?index.get(k)||'연결 중복 확인':'미등록';};
}
