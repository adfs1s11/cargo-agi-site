const groups=[
 ['수입차 운영',[['dashboard','대시보드','date'],['customer-share','거래처 배차 안내'],['board','배차판','date'],['dispatch-reference','배차 참고자료'],['monthly-history','월별 운송이력','month'],['load-efficiency','적재 대수별 운영 효율','date'],['formation','배차 편성','date'],['evaluation','기사 평가','date']]],
 ['상용트럭 운영',[['commercial-volvo','Volvo 트럭'],['commercial-trucks','Mercedes-Benz 트럭']]],
 ['KGM 운영',[['kgm','KGM 전용 배차판','date'],['kgm-import','엑셀 업로드','date'],['kgm-resources','가용 기사·차량'],['kgm-notify','고객 안내','date']]],
 ['GM 운영',[['gm','GM 운영 · 추가 예정']]],
 ['포워딩 운영',[['forwarding','업무현황','date'],['forwarding-orders','오더 관리','date'],['forwarding-containers','컨테이너 운송 주선','date']]],
 ['공통 차량·기사 관리',[['fleet','통합 가용 차량 선택'],['drivers','기사 관리'],['equipment','운송차량'],['schedule','기사 스케줄'],['destination-regions','도착지·권역 전환표'],['products','상품차량']]],
 ['공통 안전관리',[['vehicle-safety','차량 안전계획서·점검표'],['driver-safety','기사 모바일 장비점검'],['safety','안전점검'],['safety-training','안전교육·자료'],['incidents','사고·클레임','date']]],
 ['공지·시스템 관리',[['driver-notices','공지 관리'],['driver-app-admin','기사 앱 관리'],['mobile','현장 모바일'],['settings','설정·연동','date'],['admin','관리자 페이지']]]
];
const $=id=>document.getElementById(id), menus=new Map();
for(const [department,items] of groups){
 const group=document.createElement('optgroup');group.label=department;
 for(const [key,label,period='all'] of items){group.append(new Option(label,key));menus.set(key,{label,period});}
 $('pick').append(group);
}
const origin='https://wlrtwatqcspdroraeuni.supabase.co';
const format=t=>new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'}).format(new Date(t));
let account=null,source=null,timer=0,generation=0,request=null,deadline=0;
$('day').value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
function clear(label=''){
 ++generation;request?.abort();clearTimeout(timer);account=null;deadline=0;
 $('pw').value='';$('work').hidden=true;$('leave').hidden=true;$('signin').hidden=false;
 $('numbers').replaceChildren();$('expiry').textContent='';$('message').textContent=label;$('enter').disabled=false;
}
async function run(credentials,menu,signal){
 if(!source){
  const cfg=await fetch('../shared-access.json',{credentials:'omit',cache:'no-store',signal}).then(r=>r.json());
  if(cfg.supabase?.url!==origin||!cfg.supabase.publishableKey)throw Error('조회 서버 설정을 확인하세요.');
  source=cfg.supabase.publishableKey;
 }
 const res=await fetch(origin+'/rest/v1/rpc/tms_menu_review',{method:'POST',headers:{apikey:source,'Content-Type':'application/json'},credentials:'omit',cache:'no-store',signal,
 body:JSON.stringify({p_login:credentials.login,p_password:credentials.password,p_menu:menu,p_day:$('day').value})});
 if(!res.ok){const e=Error([401,403].includes(res.status)?'아이디·비밀번호 또는 사용 기한을 확인하세요.':'현황 조회에 실패했습니다. 최신 조회를 다시 눌러 주세요.');e.denied=[401,403].includes(res.status);throw e;}
 return res.json();
}
async function show(){
 if(!account)return;
 const id=$('pick').value,{label,period}=menus.get(id);
 const ticket=++generation;request?.abort();request=new AbortController();
 $('title').textContent=label;$('dateBox').hidden=period==='all';$('numbers').replaceChildren();
 $('scope').textContent=period==='month'?'선택한 날짜가 속한 달의 원장 기준':period==='date'?'선택일 기준':'현재 등록 현황';
 if(id==='gm'){$('status').textContent='독립 GM 배차판 추가 예정';return;}
 $('status').textContent='운영 원장 조회 중…';
 try{
  const data=await run(account,id,request.signal);if(ticket!==generation)return;
  for(const [name,count] of Object.entries(data.counts)){
   if(!Number.isSafeInteger(count)||count<0)throw Error('조회 결과 형식을 확인하세요.');
   const card=document.createElement('div'),value=document.createElement('strong');value.textContent=count.toLocaleString('ko-KR');card.append(name,value);$('numbers').append(card);
  }
  $('status').textContent='조회 시각 '+format(data.at)+' (한국시간)';
 }catch(e){if(ticket!==generation)return;if(e.denied)clear(e.message);else $('status').textContent=e.message;}
}
$('signin').onsubmit=async e=>{
 e.preventDefault();const ticket=++generation;const draft={login:$('login').value.trim(),password:$('pw').value};
 $('enter').disabled=true;$('message').textContent='계정 확인 중…';
 try{
  const data=await run(draft,'login');if(ticket!==generation)return;
  const duration=Date.parse(data.until)-Date.parse(data.at);if(!Number.isFinite(duration)||duration<=0)throw Error('계정 사용 기한이 지났습니다.');
  account=draft;$('pw').value='';$('signin').hidden=true;$('leave').hidden=false;$('work').hidden=false;
  $('expiry').textContent='사용 기한 '+format(data.until)+' (한국시간)';deadline=Date.now()+duration;timer=setTimeout(()=>clear('7일 사용 기한이 끝났습니다.'),duration);
  await show();
 }catch(err){if(ticket===generation)clear(err.message);}finally{$('enter').disabled=false;}
};
$('leave').onclick=()=>clear();$('pick').onchange=show;$('refresh').onclick=show;$('day').onchange=()=>{if($('day').validity.valid&&$('day').value)show();};
window.addEventListener('pagehide',()=>clear());document.addEventListener('visibilitychange',()=>{if(!document.hidden&&account&&Date.now()>=deadline)clear('7일 사용 기한이 끝났습니다.');});
