// Permission queries are passive. Only a deliberate button press may open a device.
function instructions(){
 const ua=navigator.userAgent;
 const iphone=/iPhone|iPad|iPod/i.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1);
 const android=/Android/i.test(ua);
 const embedded=/KAKAOTALK|NAVER|Instagram|FBAN|; wv\)/i.test(ua);
 const steps=[];
 if(embedded||window.matchMedia?.('(display-mode: standalone)').matches){
  steps.push('주소창이 없으면 같은 사이트를 '+(iphone?'Safari':'기본 브라우저')+'에서 열어 주세요.');
 }
 if(iphone){
  if(/CriOS|EdgiOS|FxiOS/.test(ua)){
   steps.push('아이폰 설정 → 앱 → 사용 중인 브라우저에서 마이크를 켜세요.');
  }else{
   steps.push('Safari 주소창의 페이지 메뉴 → 더 보기 → 웹사이트 설정에서 마이크를 허용하세요.');
   steps.push('메뉴가 다르면 설정 → 앱 → Safari → 마이크에서 ‘묻기’를 선택하세요.');
  }
 }else{
  steps.push('주소창 왼쪽의 사이트 정보 아이콘을 누르고 권한에서 마이크를 허용하세요.');
  if(android){
   if(/Chrome\//.test(ua)&&!/SamsungBrowser|EdgA/.test(ua))steps.push('Chrome에서는 ⋮ → 설정 → 사이트 설정 → 마이크에서 이 사이트를 선택할 수도 있습니다.');
   steps.push('계속 차단되면 휴대폰 설정 → 앱 → 브라우저 앱 → 권한 → 마이크를 확인하세요.');
  }else steps.push('계속 차단되면 컴퓨터 개인정보 보호 설정에서 브라우저의 마이크 사용을 허용하세요.');
 }
 steps.push('이 화면으로 돌아와 ‘다시 확인’을 누르세요. 새로고침 전에는 작성 중인 내용을 보관하세요.');
 return steps;
}
const problem={
 NotAllowedError:'마이크 권한이 차단되었거나 요청이 취소됐습니다.',
 SecurityError:'브라우저가 마이크 접근을 막았습니다.',
 NotFoundError:'마이크를 찾지 못했습니다. 연결 상태를 확인하세요.',
 NotReadableError:'마이크를 사용할 수 없습니다. 다른 앱의 녹음을 종료하고 다시 시도하세요.'
};
export function mountMicrophone(panel,{compact=false,beforeTest=()=>{},onBusy=()=>{}}={}){
 panel.classList.add('mm-mic-panel');
 const secure=window.isSecureContext;
 const canTest=secure&&!!navigator.mediaDevices?.getUserMedia;
 const speech=!!(window.SpeechRecognition||window.webkitSpeechRecognition);
 panel.innerHTML='<details class="mm-mic-detail"><summary>마이크 설정 <span></span></summary>'+
  '<p class="mm-mic-state" role="status" aria-live="polite"></p>'+
  '<div class="mm-mic-actions"><button type="button" data-mic-check>마이크 허용 요청</button><button type="button" data-mic-retry>다시 확인</button></div>'+
  '<p data-mic-note></p><details class="mm-mic-help"><summary>차단을 해제하는 방법</summary><ol></ol></details></details>';
 const q=s=>panel.querySelector(s),details=q('.mm-mic-detail'),tag=q('span'),state=q('.mm-mic-state'),help=q('.mm-mic-help');
 const test=q('[data-mic-check]'),retry=q('[data-mic-retry]');
 // A document policy can veto getUserMedia even when site permission is granted.
 // It cannot be changed from the device permission prompt.
 const policy=document.permissionsPolicy||document.featurePolicy;
 if(secure&&policy?.allowsFeature?.('microphone')===false){
  details.open=true;tag.textContent='사이트 제한';
  state.textContent='사이트에서 마이크 연결을 제한하고 있습니다. 기기의 권한을 바꿀 필요가 없습니다.';
  q('.mm-mic-actions').hidden=true;help.hidden=true;
  q('[data-mic-note]').textContent='직접 입력하거나 휴대폰 키보드의 마이크를 이용하세요. 관리자가 설정을 변경한 뒤 앱을 다시 열어 주세요.';
  return {restricted:true,blocked(){},destroy(){}};
 }
 details.open=!compact;
 for(const step of instructions()){
  const li=document.createElement('li');li.textContent=step;q('ol').append(li);
 }
 test.hidden=!canTest||!speech;
 q('[data-mic-note]').textContent=!secure?'보안 연결(HTTPS)에서 열어 주세요.':!speech?'이 브라우저는 음성 인식을 지원하지 않습니다. 키보드의 음성 입력을 이용하세요.':!canTest?'말하기 시작을 눌러 브라우저에서 직접 권한을 확인하세요.':'버튼을 누르면 마이크를 잠시 켰다가 바로 끕니다. 녹음은 저장하지 않습니다.';
 let closed=false,busy=false,permission,rev=0;
 function show(key,message){
  tag.textContent=({denied:'차단됨',granted:'허용됨',prompt:'허용 필요',unknown:'권한 확인',busy:'확인 중',ok:'연결 확인',issue:'설정 필요',unsupported:'지원 안 됨'})[key];
  state.textContent=message;
  test.textContent=['granted','ok','issue','denied'].includes(key)?'마이크 연결 확인':'마이크 허용 요청';
  if(key==='denied'||key==='issue'){details.open=true;help.open=true}
  if(key==='ok'||key==='granted')help.open=false;
 }
 function reflect(){
  if(closed||busy)return;
  switch(permission?.state){
   case 'denied':show('denied','마이크가 차단됐습니다. 아래 순서로 이 사이트의 권한을 바꾸세요.');break;
   case 'granted':show('granted','이 사이트에서 마이크 사용이 허용됐습니다.');break;
   case 'prompt':show('prompt',canTest?'마이크 허용 요청을 누른 뒤 브라우저 창에서 ‘허용’을 선택하세요.':'음성 입력을 시작할 때 ‘허용’을 선택하세요.');break;
   default:show('unknown',canTest?'아래 버튼으로 마이크 권한을 확인하세요.':'브라우저에서 권한 상태를 표시할 수 없습니다.');
  }
 }
 async function refresh(){
  if(closed||busy||document.hidden)return;
  if(!speech||!secure){show('unsupported','');return}
  const n=++rev;
  let result;
  try{result=await navigator.permissions?.query({name:'microphone'})}catch{}
  if(closed||n!==rev||busy)return;
  permission?.removeEventListener?.('change',reflect);
  permission=result;permission?.addEventListener?.('change',reflect);
  reflect();
 }
 function blocked(){
  ++rev;
  show('issue','마이크 권한과 브라우저의 음성 인식 설정을 확인하세요.');
 }
 test.onclick=async()=>{
  if(busy||closed||test.hidden)return;
  beforeTest();busy=true;++rev;test.disabled=retry.disabled=true;onBusy(true);
  show('busy','브라우저에 요청이 뜨면 ‘허용’을 선택하세요.');
  let stream;
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:true});
   if(!closed)show('ok',compact?'마이크를 확인했습니다. ‘말하기 시작’을 누르세요.':'마이크를 확인했습니다. 설정을 닫고 입력란 옆 마이크를 누르세요.');
  }catch(e){
   if(!closed)show('issue',problem[e.name]||'마이크를 확인하지 못했습니다. 설정을 확인하고 다시 시도하세요.');
  }finally{
   for(const track of stream?.getTracks()||[])track.stop();
   busy=false;
   if(!closed){test.disabled=retry.disabled=false;onBusy(false)}
  }
 };
 retry.onclick=refresh;
 document.addEventListener('visibilitychange',refresh);
 window.addEventListener('focus',refresh);
 refresh();
 return {blocked,destroy(){
  closed=true;++rev;permission?.removeEventListener?.('change',reflect);
  document.removeEventListener('visibilitychange',refresh);window.removeEventListener('focus',refresh);
 }};
}
