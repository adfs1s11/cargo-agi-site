// Static vocabulary only. No account, order, contact or vehicle data goes into hints.
const terms=['배차','배차판','미배차','수입차','운송차량','상품차량','차대번호','차량번호','운송기사',
 '출고','상차','하차','배정','배송','포워딩','안전사고','보험 갱신','보험 만료','차량 제원',
 '메인배차판','매뉴얼','전시장','테슬라','볼보','지커','케이지엠','비와이디','엠비케이',
 '미배차 현황','배차 현황','기사 배정','수입차 대시보드','보험 만료 차량','차대번호 뒷자리'];
export function addKoreanHints(rec){
 if(!('phrases' in rec)||typeof window.SpeechRecognitionPhrase!=='function')return false;
 try{rec.phrases=terms.map(t=>new window.SpeechRecognitionPhrase(t,2));return true}catch{return false}
}
const digits='영일이삼사오육칠팔구';
function number(s){
 const raw=s.replace(/\s/g,'').replace(/공/g,'영').replace(/[영일이삼사오육칠팔구]/g,d=>digits.indexOf(d));
 if(/^\d+$/.test(raw))return raw;
 if(!/^(?:[1-9]?천)?(?:[1-9]?백)?(?:[1-9]?십)?\d?$/.test(raw)||!raw)return '';
 let sum=0;
 for(const [,n,unit] of raw.matchAll(/(\d?)(천|백|십)/g))sum+=Number(n||1)*({천:1000,백:100,십:10})[unit];
 return String(sum+Number(raw.match(/\d$/)?.[0]||0));
}
const whole=/^[\d영공일이삼사오육칠팔구십백천\s]+$/;
const plate=/(^|[\s]|차량번호|차량|번호|기사)([\d영공일이삼사오육칠팔구십백천 ]{1,9})\s*([가나다라마바사아자거너더러머버서어저고노도로모보소오조구누두루무부수우주허하호배])\s*([\d영공일이삼사오육칠팔구십백천 ]{1,15})(?=$|[ ]|차량|보험|조회|검색)/g;
const aliases=[
 [/(?:케이|K)\s*(?:지|쥐|G)\s*(?:엠|앰|M)(?![A-Z0-9])/gi,'KGM'],
 [/(?:비|B)\s*(?:와이|Y)\s*(?:디|D)(?![A-Z0-9])/gi,'BYD'],
 [/(?:엠|M)\s*(?:비|B)\s*(?:케이|K)(?![A-Z0-9])/gi,'MBK'],
 [/테\s*슬\s*라/g,'테슬라'],[/포\s*워\s*딩/g,'포워딩'],[/밴츠(?=\s*(배송|배차|상품차|차종|출고|차량|제원|조회|$))/g,'벤츠'],
 [/차\s*대\s*번\s*호/g,'차대번호'],[/차\s*량\s*번\s*호/g,'차량번호'],
 [/미\s*배\s*차/g,'미배차'],[/배\s*차\s*판/g,'배차판'],[/배\s+차(?=\s|현황|조회|$)/g,'배차'],
 [/상\s*품\s*차\s*량/g,'상품차량'],[/운\s*송\s*차\s*량/g,'운송차량'],
 [/수\s*입\s*차/g,'수입차'],[/안\s*전\s*사\s*고/g,'안전사고'],
 [/매\s*뉴\s*얼|메\s*뉴\s*얼/g,'매뉴얼'],[/(차량|차종|상품차|트럭|장비)\s*재원/g,'$1 제원'],
 [/대\s*시\s*보\s*드/g,'대시보드'],[/보\s+험/g,'보험'],[/배\s+송/g,'배송'],
 [/기\s+사\s*님/g,'기사님'],[/만\s+료/g,'만료'],[/갱\s+신/g,'갱신'],
 [/차\s*대\s*번호\s*(?:끝|뒤|뒷)\s*(?:여섯|육|6)\s*자리/g,'차대번호 뒤 6자리'],
 [/(?:끝|뒤|뒷)\s*(?:네|4)\s*자리/g,'끝 4자리']
];
export function koreanText(spoken){
 let s=spoken.normalize('NFC').trim().replace(/[.。?!]+$/,'').replace(/\s+/g,' ');
 // Digits read one by one in native Korean. Avoid replacing standalone names and places.
 const native={하나:1,둘:2,셋:3,넷:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,공:0,영:0};
 s=s.replace(/(^|차량(?:번호)?\s*|끝번호\s*|장비\s*|차대번호\s*)((?:(?:하나|둘|셋|넷|다섯|여섯|일곱|여덟|아홉|공|영)\s*){4,6})(?=$|조회|검색|보험|제원|검사)/g,
  (m,prefix,d)=>prefix+d.replace(/하나|둘|셋|넷|다섯|여섯|일곱|여덟|아홉|공|영/g,x=>native[x]));
 // 오 and 구 are also valid plate letters. Never fold a plate written with digits into one number.
 if(/^\d{2,3}\s*[오구]\s*\d{4}$/.test(s))return s.replace(/\s/g,'');
 if(whole.test(s)){
  const n=number(s);
  return /^\d{4,10}$/.test(n)?n:s;
 }
 for(const [pattern,to] of aliases)s=s.replace(pattern,to);
 s=s.replace(plate,(m,lead,a,letter,b)=>{
  const left=number(a),right=number(b);
  if(/[오구]/.test(letter)&&(!/\d/.test(a)||!/\d/.test(b)))return m;
  if(!/^\d{2,3}$/.test(left)||!/^\d{4}$/.test(right))return m;
  return lead+(lead&&lead!==' '? ' ':'')+left+letter+right+(b.endsWith(' ')?' ':'');
 });
 // Only convert number strings with a vehicle/identifier cue or an explicit lookup suffix.
 s=s.replace(/(차대번호|차량번호|차량|끝\s*번호|뒷\s*자리|끝 4자리|뒤 6자리|장비|배송|^)\s*([\d공영일이삼사오육칠팔구십백천](?:[ \d공영일이삼사오육칠팔구십백천]*[\d공영일이삼사오육칠팔구십백천])?)(?=\s*(?:번|차량|보험|조회|검색|검사|제원|보여|알려|$))/g,
  (m,prefix,v)=>{
   const n=number(v);
   if(!/^(?:\d{4}|\d{6})$/.test(n))return m;
   return (prefix?prefix+' ':'')+n;
  });
 return s.trim();
}
// Rebuild from the complete result list; browsers replace interim results in place.
export function speechOptions(results){
 const parts=Array.from(results,group=>Array.from(group,a=>a.transcript?.trim()).filter(Boolean));
 const combine=(index=-1,alternative=0)=>parts.map((part,i)=>part[i===index?alternative:0]).filter(Boolean).join(' ').trim();
 const raw=combine(),options=new Set([koreanText(raw)]);
 if(raw)options.add(raw.replace(/[.。?!]+$/,''));
 for(let i=parts.length-1;i>=0&&options.size<5;i--){
  for(let j=1;j<parts[i].length&&options.size<5;j++)options.add(koreanText(combine(i,j)));
 }
 return [...options].filter(Boolean);
}
