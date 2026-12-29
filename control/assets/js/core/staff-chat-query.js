export function koreaDay(delta=0,now=Date.now()){
 return new Date(now+9*3600000+delta*86400000).toISOString().slice(0,10);
}
export const labels={dashboard:'수입차 대시보드',incidents:'안전사고',work:'현업 메뉴',delivery:'배송 조회',kgm:'KGM 배송',products:'상품차량',drivers:'기사 찾기',equipment:'운송차량',manual:'업무 매뉴얼',health:'시스템 상태',due:'보험·검사 만료'};
const stop=/^(도움말|처음|시작|취소|메뉴|다시|처음으로|홈|안녕(?:하세요)?)[.!? ]*$/;
const write=/바꿔|변경|수정|반영|지워|추가|갱신|등록|입력|저장|배정해|취소|삭제|전송|발송|처리해|완료해/;
const plate=/(?:(?:서울|경기|부산|대구|인천|광주|대전|울산|세종|강원|충북|충남|전북|전남|경북|경남|제주)\s*)?\d{2,3}\s*[가-힣]\s*\d{4}/;
const vin=/(?:^|[^A-Z0-9])([A-HJ-NPR-Z0-9]{17}|[A-Z0-9]{6})(?=$|[^A-Z0-9])/i;
export const fields={
 insuranceExpiry:['보험 만료일','date'],inspectionExpiry:['검사 만료일','date'],
 manufacturer:['제작사','text'],model:['차명','text'],year:['연식','year'],
 lengthMm:['길이','number','mm'],widthMm:['너비','number','mm'],heightMm:['높이','number','mm'],
 grossWeightKg:['총중량','number','kg'],maxLoadKg:['최대 적재중량','number','kg']
};
export function validDate(s){
 return /^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
}
function detectDay(s,now){
 const m=s.match(/(?:(20\d\d)\s*[년./-]\s*)?(\d{1,2})\s*[월./-]\s*(\d{1,2})\s*일?(?!\d)/);
 if(m){
  const day=[m[1]||koreaDay(0,now).slice(0,4),m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-');
  return {day:validDate(day)?day:null,text:m[0]};
 }
 const hint=s.match(/오늘|금일|내일|익일|어제|모레/);
 return {day:koreaDay(({어제:-1,내일:1,익일:1,모레:2})[hint?.[0]]||0,now),text:hint?.[0]||''};
}
export function sensitive(text){
 return /비밀\s*번호\s*(?:[:=]|[a-zA-Z0-9!@#])|(?:인증\s*번호|인증\s*코드|otp|패스워드)\s*(?:는|은|[:=])?\s*[\w!@#$]{3}|(?:^|\D)01[016789][ -]?\d{3,4}[ -]?\d{4}(?!\d)|(?:^|\D)\d{6}-[1-8]\d{6}(?!\d)|access_token=|sb_secret_/i.test(text);
}
export function understand(input,context={},now=Date.now()){
 const s=input.normalize('NFC').trim().replace(/\s+/g,' ');
 if(!s||stop.test(s))return {op:'home'};
 if(sensitive(s))return {op:'private'};
 const {day,text}=detectDay(s,now);
 const compact=s.replace(/\s/g,'');
 const clean=t=>t.replace(/알려\s*주세요|보여\s*주세요|찾아\s*주세요|있나요|있어|보여\s*줘요?|알려\s*줘요?|찾아\s*줘요?|확인해\s*줘요?|해\s*주세요|해주세요|해줘|어떻게|어디야|어디서|뭐야|조회|검색|정보|확인|찾기|알려주세요|주세요|[?!.]/g,' ').trim().replace(/\s+/g,' ');
 const v=s.match(plate)?.[0]?.trim().replace(/\s/g,'');
 const id=s.replace(text,' ').match(vin)?.[1];
 const shipping=/배송|운송장|배차|출고|도착|차대번호|운송현황|운송중|VIN/i.test(compact);
 const manual=/안보여|안보일|매뉴얼|메뉴얼|방법|사용법|절차|어떻게|설명서|가이드|어디서/.test(compact);
 if(manual){
  let q=clean(s.replace(/매뉴얼|메뉴얼|방법|사용법|절차|설명서|가이드/g,'')).replace(/(하는|하는지|하려면|해요|하나요|인가요|하죠|할까|해야|해|를|을|은|는)$/,'').trim();
  const page=q.match(/^(\d{1,2})\s*(?:쪽|페이지)$/);
  if(page)return {op:'manual',page:+page[1]};
  if(/배차/.test(q)&&/안\s*보/.test(q))return {op:'manual',page:12};
  if(/보험|장비카드|조직도/.test(q))q='보험';
  else if(/기사\s*배정/.test(q))q='기사 배정';
  else if(/기사\s*앱/.test(q))q='기사앱';
  else if(/로그인|비밀번호/.test(q))q='로그인';
  else if(/휴무|스케줄/.test(q))q='휴무';
  return {op:'manual',q};
 }
 if(/경영|정산|매출|매입|손익/.test(compact))return {op:'unknown'};
 if(/수입차대시보드|^대시보드|수입차현황|배차현황|미배차현황/.test(compact)&&!write.test(s))return day?{op:'dashboard',day}:{op:'badDate'};
 if(/안전사고|사고현황|사고조회|사고목록|사고내역|사고등록|사고수정/.test(compact))return day?{op:'incidents',day}:{op:'badDate'};
 if(/현업메뉴|업무바로가기|전체업무|배차판열|기사등록|기사추가|기사수정|차량추가|차량신규등록|상품차량등록/.test(compact))return {op:'work'};
 if((shipping||/KGM/i.test(s))&&write.test(s))return {op:'readonly'};
 if(/KGM|케이지엠/i.test(compact)||context.op==='kgm'&&!/통합|기사|보험|제원|차량|장비|시스템|서버|장애|오류|자동화/.test(compact)){
  const q=clean(s.replace(text,' ').replace(/KGM|케이지엠|배송|배차|일정|현황|예정|운송일|목록|상태|전체/ig,' '));
  return day?{op:'kgm',day:text?day:context.day||day,q:q||(!shipping&&text&&context.q||'')}:{op:'badDate'};
 }
 if(/시스템|서버|장애|오류|자동화|접속이상|먹통/.test(compact))return {op:'health'};
 if(/만료(예정|임박|목록|차량)|기한임박|이번달보험|갱신대상|30일이내|보험.*(얼마안|곧)/.test(compact)&&!v)return {op:'due'};
 if(/(?:아까|그차|이차|해당차)/.test(compact)&&context.op==='equipment'&&context.plate&&!v&&write.test(s))return {op:'equipment',q:context.plate,edit:/보험|검사/.test(s)?'insurance':'spec'};
 const fleetNumber=/(?:차량(?:번호)?|끝번호|끝4자리)\d{4}(?!\d)/.test(compact);
 const goods=/상품차|상품제원|차종|모델명/.test(compact)||/제원/.test(s)&&!v&&!fleetNumber&&!/운송|장비|트럭|갱신|입력|수정|등록/.test(s);
 let op=shipping?'delivery':/기사|승무원/.test(s)?'drivers':goods?'products':/보험|검사|제원|장비|운송차|차량|트럭/.test(compact)||v||/^\d{4}$/.test(s)&&context.op!=='drivers'?'equipment':(id&&/\d/.test(id))||text?'delivery':context.op;
 if(!shipping&&!v&&!write.test(s)&&context.op!=='delivery'&&!goods&&!/기사|장비|검사|차량|보험/.test(s)&&/BYD|MBK|테슬라|벤츠|지커|볼보/i.test(s))op='products';
 if(!op&&/^[가-힣]{2,4}$/.test(s))op='drivers';
 if(!['equipment','drivers','products','delivery','manual'].includes(op))return {op:'unknown'};
 if(write.test(s)&&op!=='equipment')return {op:'readonly'};
 if(op==='manual')return {op,q:clean(s)};
 if(op==='delivery'){
   const q=id||v||clean(s.replace(text,' ').replace(/배송|배차|일정|현황|예정|차대번호|뒷자리|뒤\s*6자리|출고|도착|운송\s*중|상태|내역|목록|전체|vin/ig,' '));
   return day?{op,day:text?day:context.day||day,q:q||(!shipping&&text&&context.q||'')}:{op:'badDate'};
 }
 if(op==='drivers')return {op,q:v||clean(s.replace(/기사님?|승무원|차량번호/g,' '))};
 if(op==='products')return {op,q:clean(s.replace(/상품\s*차량?|차종|모델명|제원|규격|크기|무게|전장|전폭|전고/g,' '))};
 const edit=write.test(s)?(/보험|검사/.test(s)?'insurance':'spec'):'';
 const q=v||s.replace(text,' ').match(/(?:^|\D)(\d{4})(?:\D|$)/)?.[1]||clean(s.replace(text,' ').replace(/운송\s*차량?|트럭|장비|차량번호|차량|보험|갱신|변경|만료일?|검사|입력|등록|제원|수정|반영|저장|기한/g,' '));
 return {op,q:q||(!v&&edit&&context.op==='equipment'?context.plate:'')||'',edit,...(edit==='insurance'&&text&&day?{prefill:{[/검사/.test(s)?'inspectionExpiry':'insuranceExpiry']:day}}:{})};
}
