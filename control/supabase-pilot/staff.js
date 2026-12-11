import {mountStaffDirectory} from '../assets/js/ui/staff-directory.js?v=327';
import {loginIdentity} from '../assets/js/core/test-account-identity.js';
import {requestPasswordRecovery} from '../assets/js/core/password-recovery.js';

const login=document.querySelector('#login');
const logout=document.querySelector('#logout');
const loginBox=document.querySelector('#login-box');
const error=document.querySelector('#error');
const host=document.querySelector('#work');
let config,session,timer;
const loginButton=login.querySelector('button');
loginButton.disabled=true;

function clear(){
  clearTimeout(timer);
  session?.controller.abort();
  session=null;
  host.replaceChildren();
  logout.hidden=true;
  loginBox.hidden=false;
  login.reset();
  error.textContent='';
}

async function post(path,body,current){
  if(current&&current!==session)throw Error('관리자 로그인을 다시 확인하세요.');
  const timeout=AbortSignal.timeout(45000);
  const response=await fetch(config.url+path,{
    method:'POST',credentials:'omit',cache:'no-store',
    headers:{apikey:config.publishableKey,'Content-Type':'application/json',
      ...(current?{Authorization:'Bearer '+current.token}:{})},
    signal:current?AbortSignal.any([timeout,current.controller.signal]):timeout,
    body:JSON.stringify(body)
  });
  const data=await response.json();
  if(current&&current!==session)throw Error('종료된 요청입니다.');
  if(!response.ok){
    if(current&&(response.status===401||data.code==='42501')){
      clear();
      error.textContent='관리자 로그인과 계정 권한을 확인하세요.';
    }
    throw Error(data.message||data.error_description||data.error||'요청을 처리하지 못했습니다.');
  }
  return data;
}

login.onsubmit=async e=>{
  e.preventDefault();
  if(loginButton.disabled)return;
  loginButton.disabled=true;error.textContent='';
  try{
    const data=await post('/auth/v1/token?grant_type=password',{
      email:loginIdentity(login.elements.email.value),password:login.elements.password.value
    });
    if(!data.access_token||!(data.expires_in>0))throw Error('다시 로그인하세요.');
    const current={token:data.access_token,controller:new AbortController(),until:Date.now()+data.expires_in*1000};
    session=current;loginBox.hidden=true;logout.hidden=false;
    timer=setTimeout(clear,data.expires_in*1000);
    const call=(path,body)=>{
      if(Date.now()>=current.until||current!==session)throw Error('다시 로그인하세요.');
      return post(path,body,current);
    };
    const initial=await call('/rest/v1/rpc/tms_staff_list',{});
    if(current!==session)return;
    await mountStaffDirectory(host,{
      initial,call,
      rpc:(name,body={})=>call('/rest/v1/rpc/'+name,body),
      recover:email=>requestPasswordRecovery(email,config)
    });
  }catch(e){
    clear();
    error.textContent=e.name==='TimeoutError'?'응답 시간이 초과되었습니다. 다시 로그인하세요.':e.message;
  }finally{login.elements.password.value='';loginButton.disabled=false;}
};
logout.onclick=()=>{
  const token=session?.token;
  clear();
  if(token)fetch(config.url+'/auth/v1/logout?scope=local',{
    method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+token},credentials:'omit'
  }).catch(()=>{error.textContent='서버 로그아웃 확인이 지연됩니다.';});
};
window.addEventListener('pagehide',clear);
try{
  config=await (await fetch('./config.json',{cache:'no-store'})).json();
  if(config.url!=='https://wlrtwatqcspdroraeuni.supabase.co'||!config.publishableKey)throw Error('연결 설정 오류');
  loginButton.disabled=false;
}catch(e){error.textContent=e.message;}
