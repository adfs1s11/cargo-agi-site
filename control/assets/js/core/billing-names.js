const aliases=new Map([
 ['스카이넥트웍스','스카이네트웍스'],['스카이네트워스','스카이네트웍스'],
 ['한성자동차자동차','한성자동차'],['mercedesbenzkorea','메르세데스벤츠코리아'],['cadillackorea','캐딜락코리아'],
 ['cadillac','캐딜락'],['gm부평','지엠부평'],['samsungsds','삼성sds'],['samsungsdstesla','삼성sds테슬라'],['삼성sdstesla','삼성sds테슬라']
]);
export function partyKey(value){
 const stripped=String(value??'').normalize('NFKC').toLowerCase().replace(/주식회사|\(\s*주\s*\)/g,'').replace(/[\s·-]+/g,'');
 return aliases.get(stripped)||stripped;
}
export function displayBillingCustomer(raw){
 const key=partyKey(raw);
 if(key==='mbk'||key==='메르세데스벤츠코리아')return '메르세데스벤츠코리아 주식회사';
 if(key==='롯데미청구건')return '롯데 미청구건';
 if(key==='기타')return '기타 거래처';
 return raw;
}
export function validParty(value){
 const raw=String(value??'').normalize('NFKC').trim();
 return !!partyKey(raw)&&/[가-힣a-z]/i.test(raw)&&!/^\d{4}[-./년]\s*\d|^(sun|mon|tue|wed|thu|fri|sat)\s|gmt[+-]\d/i.test(raw);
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
