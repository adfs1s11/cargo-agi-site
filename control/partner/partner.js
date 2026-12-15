import {requestPasswordRecovery} from '../assets/js/core/password-recovery.js';
const $=id=>document.getElementById(id);
const config=(await (await fetch('../shared-access.json',{cache:'no-store'})).json()).supabase;
let challenge='',session='',expires=0,timer,sequence=0,cursor=null,activeDay='';
const fmt=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'});
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
$('search').elements.day.value=day;
const stages={sent:'회신 대기',review:'배차팀 확인 중',applied:'배차판 반영',withdrawn:'회수'};
function element(tag,text){const el=document.createElement(tag);el.textContent=text;return el;}
function clearSession(){
  session='';challenge='';$('sms').reset();$('sms').hidden=true;clearTimeout(timer);sequence++;cursor=null;$('orders').replaceChildren();
  $('inbox').hidden=true;$('login').hidden=false;$('company').textContent='';$('more').hidden=true;
}
async function request(path,body,token=session,method='POST'){
  const res=await fetch(config.url+path,{method,cache:'no-store',credentials:'omit',
    headers:{apikey:config.publishableKey,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await res.json().catch(()=>null);
  if(!res.ok){
    if(token&&token===session&&[401,403].includes(res.status))clearSession();
    throw Error(((path.endsWith('/partner-sms')||path.endsWith('/mobile-login')) && typeof data?.error==='string' && /[가-힣]/.test(data.error))?data.error:res.status===429?'요청이 많습니다. 잠시 후 다시 시도하세요.':
      path.startsWith('/auth/')?'등록 이메일과 비밀번호를 확인하세요.':
      (data?.message&&/[가-힣]/.test(data.message)?data.message:'조회 권한 또는 서버 연결을 확인하세요.'));
  }
  return data;
}
function showError(e){$('message').textContent=e.name==='TimeoutError'?'응답이 지연됩니다. 먼저 다시 조회해 처리 상태를 확인하세요.':e.message;}
async function load(append=false){
  const number=++sequence,selected=$('search').elements.day.value;
  if(!selected)return;
  if(!append){cursor=null;activeDay=selected;$('orders').replaceChildren();}
  $('more').hidden=true;$('message').textContent='오더를 확인하고 있습니다.';
  try{
    const data=await request('/rest/v1/rpc/mm_partner_inbox',{p_day:activeDay,p_external:true,p_after:cursor});
    if(number!==sequence)return;
    $('company').textContent=data.partner;$('login').hidden=true;$('inbox').hidden=false;
    let roster=[],rosterError=false;
    if(data.items.some(row=>row.stage==='sent')){
      try{roster=await request('/rest/v1/rpc/mm_partner_roster',{});}
      catch{rosterError=true;}
      if(number!==sequence)return;
    }
    data.items.forEach(row=>$('orders').append(card(row,roster,rosterError)));cursor=data.items.at(-1)?.id;
    $('more').hidden=data.items.length!==100;
    $('message').textContent=$('orders').children.length?'':'이 운송일에 전달된 오더가 없습니다.';
  }catch(e){if(number===sequence||!session)showError(e);}
}
function card(row,roster,rosterError){
  const el=element('article',''),b=row.brief;
  el.append(element('h2',(b.origin||'출발지 미입력')+' → '+(b.destination||'도착지 미입력')),
    element('p',[b.model,b.vin].filter(Boolean).join(' · ')),element('strong',stages[row.stage]));
  for(const alert of row.alerts||[]){const p=element('p',alert.source+' · '+(alert.result==='mismatch'?'출고 정보 불일치':'미출고 확인')+' · '+fmt.format(new Date(alert.at)));p.className='warning';el.append(p);}
  if(row.reply)el.append(element('p',row.reply.name+' · '+row.reply.plate+' · 도착예정 '+fmt.format(new Date(row.reply.eta))));
  if(row.reason)el.append(element('p',row.reason));
  if(row.stage!=='sent')return el;
  if(!roster.length){
    el.append(element('p',rosterError?'기사 명부를 불러오지 못했습니다. 오더 조회를 다시 눌러주세요.':'선택할 소속 기사·차량이 없습니다. 배차팀에 기사 소속과 현재 차량번호 등록을 요청하세요.'));
    return el;
  }
  const form=document.createElement('form');form.className='inputs';
  const label=element('label','소속 기사 · 차량번호'),choice=document.createElement('select');
  choice.required=true;choice.append(new Option('기사와 차량 선택',''));
  roster.forEach(({name,plate},i)=>choice.add(new Option(name+' · '+plate,String(i))));
  label.append(choice);form.append(label);
  const timeLabel=element('label','도착예정시각 (한국시간)'),eta=document.createElement('input');
  eta.type='datetime-local';eta.required=true;eta.min=row.day+'T00:00';timeLabel.append(eta);form.append(timeLabel);
  const send=element('button','배차팀에 회신');form.append(send);el.append(form);
  form.onsubmit=async e=>{e.preventDefault();
    const selected=roster[choice.value];if(!selected||send.disabled)return;send.disabled=true;
    try{const stage=await request('/rest/v1/rpc/mm_partner_reply',{p_id:row.id,p_name:selected.name,p_plate:selected.plate,p_eta:eta.value+':00+09:00'});
      await load();if(session)$('message').textContent=stages[stage];}catch(err){showError(err);}finally{send.disabled=false;}};
  return el;
}
let invite=new URLSearchParams(location.hash.slice(1)).get('setup'),setupToken='';
if(invite){
  history.replaceState(null,'',location.pathname);
  $('login').hidden=true;$('enroll').hidden=false;
}
$('enroll').onsubmit=async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('button');
  if(form.elements.password.value!==form.elements.confirm.value){$('message').textContent='비밀번호가 서로 다릅니다.';return;}
  button.disabled=true;
  try{
    if(!setupToken){const data=await request('/auth/v1/verify',{type:'recovery',token_hash:invite},'');setupToken=data.access_token;invite='';}
    await request('/auth/v1/user',{password:form.elements.password.value},setupToken,'PUT');
    try{await request('/auth/v1/logout?scope=local',{},setupToken);}catch{}
    setupToken='';form.reset();form.hidden=true;$('login').hidden=false;
    $('message').textContent='비밀번호가 설정되었습니다. 휴대폰 번호로 로그인하세요.';
  }catch{ $('message').textContent='등록 링크의 유효기간과 비밀번호 조건을 확인하세요. 만료되었다면 이메일로 재설정하세요.';
    $('login').hidden=false;
  }finally{button.disabled=false;}
};
$('recover').onclick=async e=>{
  const email=prompt('비밀번호 재설정 링크를 받을 등록 이메일을 입력하세요.')?.trim();if(!email)return;
  e.target.disabled=true;
  try{$('message').textContent=await requestPasswordRecovery(email,config);}
  catch(err){showError(err);}finally{$('recover').disabled=false;}
};
$('login').onsubmit=async e=>{
  e.preventDefault();const f=e.currentTarget,button=f.querySelector('button');button.disabled=true;
  const phone=f.elements.phone.value.replace(/[ -]/g,'');
  try{const data=await request('/functions/v1/mobile-login',{scope:'partner',action:'start',phone,password:f.elements.password.value},'');
    f.elements.password.value='';session=data.access_token;expires=Date.now()+data.expires_in*1000;
    clearTimeout(timer);timer=setTimeout(()=>{clearSession();$('message').textContent='다시 로그인하세요.';},Math.max(0,expires-Date.now()));
    $('login').hidden=true;$('sms').hidden=false;await sendCode();
  }catch(err){showError(err);}finally{button.disabled=false;f.elements.password.value='';}};
async function sendCode(){
  const token=session, resend=$('resend'), submit=$('sms').querySelector('button');
  resend.disabled=submit.disabled=true;$('sms').reset();$('message').textContent='인증 문자를 요청하고 있습니다.';
  try{
    const data=await request('/functions/v1/partner-sms',{action:'start'},token);
    if(token!==session)return;
    challenge=data.challenge;$('smsHint').textContent='끝번호 '+data.last4+'로 보낸 인증번호를 5분 안에 입력하세요.';
    $('message').textContent='';$('sms').elements.code.focus();
  }catch(e){if(!session||session===token)showError(e);}
  finally{if(session===token){resend.disabled=false;submit.disabled=!challenge;}}
}
$('resend').onclick=sendCode;
$('sms').onsubmit=async e=>{
  e.preventDefault();if(!challenge)return;
  const token=session,button=$('sms').querySelector('button');button.disabled=$('resend').disabled=true;
  try{
    await request('/functions/v1/partner-sms',{action:'verify',challenge,code:$('sms').elements.code.value},token);
    if(session!==token)return;
    challenge='';$('sms').reset();$('sms').hidden=true;$('inbox').hidden=false;await load();
  }catch(err){if(!session||session===token)showError(err);}
  finally{if(session===token)button.disabled=$('resend').disabled=false;}
};
$('back').onclick=()=>{const token=session;clearSession();$('message').textContent='';if(token)request('/auth/v1/logout?scope=local',{},token).catch(()=>{});};
$('search').onsubmit=e=>{e.preventDefault();load();};$('more').onclick=()=>load(true);
$('logout').onclick=async()=>{const token=session;clearSession();$('message').textContent='로그아웃했습니다.';try{await request('/auth/v1/logout?scope=local',{},token);}catch{$('message').textContent='화면을 닫았습니다. 서버 로그아웃 확인이 지연됩니다.';}};
window.addEventListener('pageshow',e=>{if(e.persisted)clearSession();});
