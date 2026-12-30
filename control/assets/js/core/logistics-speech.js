// Keep the vocabulary public and fixed. Persist only bounded term counts, never transcripts.
const split=s=>s.split(' ');
const fleet=split('배차 배차판 미배차 미출고 출고 출문 입고 탁송 상차 하차 상하차 운송 회송 회차 회전 배정 배송 도착지 전시장 차대번호 차량번호 완성차 상품차량 운송차량 운송기사 수입차 캐리어 카캐리어 가용차량 출고장 인수증');
const brands=split('테슬라 볼보 지커 벤츠 혼다 폴스타 케이지엠 비와이디 엠비케이');
const yard=split('야드 검수 입항 반입 반출 선적 양하 보세운송 환적 탁송 대기장 적치장 출고장 피디아이 인바운드 아웃바운드 게이트 상차지 하차지 로드탁송 차대번호 차키 키박스 인수인계');
const service=split('일일점검 안전점검 고박 고박벨트 결박 래칫 고임목 적재함 적재대 발판 리프트 유압 유압호스 누유 누수 공기압 타이어 제동등 경광등 브레이크 경고등 시동 배터리 파손 긁힘 흠집 찍힘 외관 이상유무 안전사고 안전용품 적재한도 적재중량');
const office=split('대시보드 순번표 출근 휴무 스케줄 배차편성 메인배차판 운송장비 제원 보험 검사 만료 갱신 매뉴얼 포워딩 컨테이너 안전사고 클레임 협력사');
const phrases=['미배차 현황','배차 현황','수입차 대시보드','기사 배정','보험 갱신','보험 만료','차량 제원','보험 만료 차량','차대번호 뒷자리','전시장 이동','별도 배송지','출고 예정','추가 배차','검사 만료','가용 기사','시스템 상태','배송 조회','안전 점검','상차 완료','하차 완료','차량 위치'];
const sets={staff:[...phrases.slice(0,9),...brands,...fleet.slice(0,19),...office,...fleet,...phrases,...yard,...service],
 search:[...fleet,...brands,...yard,...service,...phrases,...office],
 inspection:[...yard,...brands,...service,...fleet,...phrases,...office],
 note:[...service,...yard,...fleet,...phrases,...brands,...office]};
const terms=[...new Set(sets.staff)];
export const freightTerms=Object.freeze(terms);
const known=new Set(terms);
const key='mm.voice.freight.v1';
const groups=Object.keys(sets);
const scope=k=>groups.includes(k)?k:'staff';
const aliases=new Map([['KGM','케이지엠'],['BYD','비와이디'],['MBK','엠비케이'],['PDI','피디아이']]);
// Only suggest these confusables. A driver can legitimately be describing a box or a defect.
const pairs=[['배추','배차'],['배차 반','배차판'],['미 배추','미배차'],['상자','상차'],['하자','하차'],['고박 밸트','고박벨트'],['타송','탁송'],['검소','검수'],['카 케리어','카캐리어'],['차대 번오','차대번호'],['전시 장','전시장'],['유압 호수','유압호스']];
const matchers=pairs.map(([from,to])=>[new RegExp('(^|\\s)'+from+'(?=\\s|$|[.?!,])'),'$1'+to,to]);
let transport=null,shared=new Map(),nextRead=0,generation=0,paused=false;
function read(){
 if(paused)return {off:true};
 const stats={};
 try{
  const stored=JSON.parse(localStorage.getItem(key)||'{}');
  if(stored?.off===true)return {off:true};
  for(const k of groups){
   const counts={};
   for(const [term,n] of Object.entries(stored?.[k]||{})){
    if(known.has(term)&&Number.isInteger(n)&&n>0&&n<=24)counts[term]=n;
   }
   if(Object.keys(counts).length)stats[k]=counts;
  }
 }catch{}
 return stats;
}
function save(data){
 paused=data.off===true;
 try{localStorage.setItem(key,JSON.stringify(data));return true}catch{return false}
}
// No recognition path waits for a network round trip. A failed write is not replayed.
function refreshShared(){
 if(!transport||Date.now()<nextRead||read().off)return;
 nextRead=Date.now()+300000;
 const epoch=++generation;
 const receive=transport;
 Promise.resolve().then(()=>epoch===generation&&receive({})).then(result=>{
  if(epoch!==generation||!Array.isArray(result?.hints)||read().off)return;
  shared=new Map(result.hints.slice(0,40).filter(v=>known.has(v?.term)&&Number.isInteger(v.weight)&&v.weight>0)
   .map(v=>[v.term,Math.min(8,v.weight)]));
 }).catch(()=>{if(epoch===generation)nextRead=Date.now()+60000});
}
export function connectFreightSpeech(send){
 transport=send;
 if(!send){generation++;shared.clear();nextRead=0}
 else refreshShared();
}
export function vocabulary(context){
 const group=scope(context),stats=read(),counts=stats[group]||{};
 if(!stats.off)refreshShared();
 const weight=word=>(counts[word]||0)*3+groups.reduce((n,k)=>n+(stats[k]?.[word]||0),0)+(stats.off?0:shared.get(word)||0);
 const anchors=group==='note'?['안전점검','고박벨트','유압호스','타이어']:['차대번호','차량번호','배차','배송'];
 const ordered=[...new Set(sets[group])].sort((a,b)=>weight(b)-weight(a));
 const hints=[...new Set([...ordered.slice(0,40),...anchors,...ordered])].slice(0,52);
 return {hints,weight,learned:hints.filter(t=>weight(t)>0)};
}
export function installHints(rec,profile){
 if(!('phrases' in rec)||typeof window.SpeechRecognitionPhrase!=='function')return false;
 try{
  rec.phrases=profile.hints.map(t=>new window.SpeechRecognitionPhrase(t,2+Math.min(3,profile.weight(t)/5)));
  return true;
 }catch{return false}
}
function words(value){
 const clean=value.normalize('NFC').replace(/[.。!?,]/g,' ').trim();
 const output=new Set();
 const tokens=clean.split(/\s+/).map(token=>{
  const bare=token.replace(/(?:에서|으로|까지|부터|은|는|이|가|을|를|로|에|와|과|도|의|만)$/,'');
  for(const s of [token,bare]){
   const t=aliases.get(s.toUpperCase())||s;
   if(known.has(t)){output.add(t);return t}
  }
  return token;
 });
 const normalized=' '+tokens.join(' ')+' ';
 for(const t of phrases)if(normalized.includes(' '+t+' '))output.add(t);
 return output;
}
function similar(token,term){
 if(token.length!==term.length||token.length<3||token.length>9||!/^[가-힣]+$/.test(token))return false;
 let diff=0;
 for(let i=0;i<term.length;i++)if(term[i]!==token[i]&&++diff>1)return false;
 return diff===1;
}
// The snapshot keeps only the possible dictionary entries for the latest microphone turn.
export function voiceEvidence(candidates){
 const eligible=new Set(),first=words(candidates[0]||'');
 for(const text of candidates)for(const t of words(text))eligible.add(t);
 // If a user repairs one syllable by hand, only the allowed target can be counted.
 for(const token of (candidates[0]||'').split(/\s+/).slice(0,24)){
  for(const term of terms)if(similar(token,term))eligible.add(term);
 }
 return {first,eligible};
}
export function learnTerms(context,evidence,confirmed){
 if(!evidence||!confirmed)return;
 const selected=[...words(confirmed)].filter(t=>evidence.eligible.has(t)).slice(0,8);
 if(!selected.length)return;
 const stats=read();
 if(stats.off)return;
 const group=scope(context),counts=stats[group]||{};
 // Explicit corrections count more. Decay older preferences once a counter is saturated.
 if(selected.some(t=>counts[t]>=24)){
  for(const t in counts){counts[t]>>=1;if(!counts[t])delete counts[t]}
 }
 for(const t of selected)counts[t]=Math.min(24,(counts[t]||0)+(evidence.first.has(t)?1:3));
 stats[group]=counts;save(stats);
 const send=transport;
 if(send){
  const terms=selected.map(term=>({term,corrected:!evidence.first.has(term)}));
  Promise.resolve().then(()=>!read().off&&send({group,terms})).catch(()=>{});
 }
}
export function domainSuggestions(text,learned){
 const out=[];
 for(const [pattern,to] of matchers){
  if(pattern.test(text))out.push(text.replace(pattern,to));
 }
 // Even without browser hints, reuse a confirmed correction as a selectable alternative.
 if(learned.length){
  const tokens=text.split(/(\s+)/);
  for(let i=0;i<Math.min(tokens.length,48)&&out.length<5;i+=2){
   if(known.has(tokens[i]))continue;
   const matches=learned.filter(t=>similar(tokens[i],t));
   if(matches.length===1)out.push(tokens.map((word,j)=>i===j?matches[0]:word).join(''));
  }
 }
 return out;
}
export function rankOptions(first,raw,alternatives,profile){
 const unique=[...new Set([...domainSuggestions(first,profile.learned),...alternatives])].filter(x=>x&&x!==first&&x!==raw);
 const weighted=unique.map(text=>({text,score:[...words(text)].reduce((best,t)=>Math.max(best,profile.weight(t)),0)}));
 weighted.sort((a,b)=>b.score-a.score);
 // Preserve the first reading and the literal original. Learning changes only suggestions and hints.
 return [...new Set([first,raw,...weighted.map(v=>v.text)])].filter(Boolean).slice(0,5);
}
export function learningPanel(box){
 const panel=document.createElement('section');
 panel.className='mm-terms';
 panel.innerHTML='<h3>현장 용어 학습</h3><p>확인한 사전 용어를 기억하고 날짜·업무별 확인 및 교정 횟수를 회사 구글시트에 합산해 추천에 활용합니다. 학습 이력에는 녹음·문장·계정 정보를 남기지 않습니다.</p>'+
 '<div><label><input type="checkbox"> 이 기기에서 학습</label><button type="button">기기 기록 초기화</button></div><small role="status"></small>';
 const toggle=panel.querySelector('input'),clear=panel.querySelector('button'),status=panel.querySelector('small');
 function refresh(message=''){
  const data=read(),n=new Set(groups.flatMap(k=>Object.keys(data[k]||{}))).size;
  toggle.checked=!data.off;
  clear.disabled=!n;
  status.textContent=message||(data.off?'학습 꺼짐 · 기본 사전만 사용':'기억한 현장 용어 '+n+'개');
 }
 toggle.onchange=()=>{
  generation++;shared.clear();nextRead=0;
  refresh(save(toggle.checked?{}:{off:true})?'':'설정 저장 실패 · 현재 화면에서만 적용됩니다.');
  if(toggle.checked)refreshShared();
 };
 clear.onclick=()=>refresh(save({})?'기기 기록을 지웠습니다.':'기록을 지울 수 없습니다.');
 panel.querySelector('p').append(' 끄면 기기 기록이 지워지고 새 집계가 중지됩니다. 기존 회사 합계는 유지됩니다.');
 refresh();box.append(panel);
}
