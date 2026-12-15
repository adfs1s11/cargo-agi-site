import {connectPhone,confirmPhone} from './api.js';

export function connectionMode(){
 const mode=new URLSearchParams(location.search).get('connect');
 if(mode==='phone')return {pc:true};
 if(mode!=='sms')return null;
 const key=location.hash.match(/^#pair=([a-f0-9]{64})$/)?.[1];
 history.replaceState(null,'',location.pathname+'?connect=sms');
 return {pc:false,key};
}

let loading;
function loadQR(){
 if(typeof window.qrcode==='function')return Promise.resolve();
 return loading??=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='../vendor/gate-qr/gate-qr.js';
  script.onload=()=>typeof window.qrcode==='function'?resolve():reject();
  script.onerror=reject;
  document.head.append(script);
 });
}
function draw(canvas,key){
 const qr=window.qrcode(0,'Q');
 qr.addData('https://cargo-agi.com/control/driver-app/?connect=sms#pair='+key,'Byte');
 qr.make();
 const n=qr.getModuleCount(),size=10;
 canvas.width=canvas.height=(n+8)*size;
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.fillStyle='#091d34';
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((4+x)*size,(4+y)*size,size,size);
}

export function renderConnection(root,mode,complete){
 const pc=mode.pc;
 const back='<a class="pair-back" href="./">기사 앱으로 돌아가기</a>';
 const closed=()=>{root.innerHTML='<section class="login-card pair-login"><h1>QR을 다시 스캔해 주세요</h1><p>PC에 표시된 QR을 휴대폰 기본 카메라로 다시 읽어 주세요. 5분이 지났다면 PC에서 새로 시작하세요.</p>'+back+'</section>'};
 if(!pc&&!mode.key){closed();return}
 root.innerHTML=`<section class="login-card pair-login">
 <span class="pair-label">${pc?'1단계 · PC':'2단계 · 휴대폰'}</span>
 <h1>${pc?'기사 앱 휴대폰 연결':'기사 앱 문자 인증'}</h1>
 <p>${pc?'기사 계정으로 확인하면 이 화면에 1회용 QR이 표시되고 휴대폰으로 인증 문자가 발송됩니다.':'본인이 PC에서 시작한 경우에만 진행하세요. PC에 입력한 휴대폰 번호와 문자로 받은 6자리를 입력하세요.'}</p>
 <form id="pair-form">
 <label>휴대폰 번호<input id="pair-phone" autocomplete="tel" type="tel" inputmode="tel" maxlength="15" placeholder="010-0000-0000" required></label>
 ${pc?'<label>기사 비밀번호<input id="pair-password" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required></label>':'<label>문자 인증번호 · 5분 이내<input id="pair-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label><label class="check"><input id="pair-remember" type="checkbox" checked>본인 휴대폰에서 14일 동안 로그인 유지</label>'}
 <button type="submit">${pc?'QR 표시 및 인증번호 받기':'인증하고 기사 앱 열기'}</button>
 </form>
 <p role="alert" id="pair-message"></p>
 <p class="pair-note">휴대폰에서 인증하면 기존 기기의 기사 앱 인증은 종료됩니다. 직원 관제 로그인은 유지됩니다.</p>${back}</section>`;
 const form=root.querySelector('form'),button=form.querySelector('button'),message=root.querySelector('#pair-message');
 let disposed=false,timer;
 function clearQR(){
   clearInterval(timer);mode.key=null;
   const canvas=root.querySelector('canvas');if(canvas)canvas.width=0;
 }
 function leave(){
   disposed=true;clearQR();form.reset();closed();
 }
 window.addEventListener('pagehide',leave,{once:true});
 form.onsubmit=async event=>{
  event.preventDefault();
  if(button.disabled||disposed)return;
  const phone=form.querySelector('#pair-phone').value.replace(/[ -]/g,'');
  if(!/^010\d{8}$/.test(phone)){message.textContent='휴대폰 번호 11자리를 확인하세요.';return}
  button.disabled=true;
  message.textContent=pc?'기사 계정 확인 중…':'문자 인증 확인 중…';
  const pw=form.querySelector('#pair-password'),code=form.querySelector('#pair-code');
  try{
   if(!pc){
    const home=await confirmPhone(mode.key,phone,code.value,form.querySelector('#pair-remember').checked);
    if(disposed)return;
    window.removeEventListener('pagehide',leave);
    mode.key=null;form.reset();history.replaceState(null,'',location.pathname);complete(home);return;
   }
   await loadQR().catch(()=>{loading=null;throw Error('QR 표시 도구를 불러오지 못했습니다. 문자는 발송하지 않았습니다.')});
   if(disposed)return;
   const result=await connectPhone(phone,pw.value);
   pw.value='';
   if(disposed)return;
   if(!/^[a-f0-9]{64}$/.test(result.pair)||!(result.seconds>0))throw Error('QR 생성 시간을 초과했습니다. 다시 시작하세요.');
   const canvas=document.createElement('canvas');
   canvas.setAttribute('aria-label','본인 휴대폰에서 스캔할 기사 앱 연결 QR');
   draw(canvas,result.pair);
   root.innerHTML='<section class="login-card pair-login pair-scan"><span class="pair-label">2단계 · 휴대폰</span><h1>휴대폰으로 QR 스캔</h1><p>기본 카메라로 스캔한 뒤 휴대폰 번호와 문자 인증번호를 입력하세요.</p><div id="pair-image"></div><strong id="pair-time"></strong><p class="pair-note">QR과 인증번호를 공유하지 마세요. 인증이 끝나면 이 창을 닫으세요. 사용한 QR은 다시 쓸 수 없습니다.</p>'+back+'</section>';
   root.querySelector('#pair-image').append(canvas);
   const end=Date.now()+Math.min(result.seconds,300)*1000;
   const tick=()=>{
    const left=Math.ceil((end-Date.now())/1000);
    if(left<=0){clearQR();root.innerHTML='<section class="login-card pair-login"><h1>QR 표시 시간이 끝났습니다</h1><a class="pair-back" href="?connect=phone">새 QR 요청 화면으로</a>'+back+'</section>';return}
    root.querySelector('#pair-time').textContent='남은 시간 '+Math.floor(left/60)+'분 '+String(left%60).padStart(2,'0')+'초';
   };
   timer=setInterval(tick,1000);tick();
  }catch(e){
   if(pw)pw.value='';if(code)code.value='';
   message.textContent=/비밀번호와 등록 상태/.test(e.message)?'로그인 정보를 확인하지 못했습니다. 반복될 경우 관리자에게 문의하세요.':e.message;
  }finally{button.disabled=false}
 };
}
