// Formatting never returns user-supplied text. Raw values belong in the data model only.
export function maskPhone(value, empty=''){
  const digits=String(value??'').replace(/\D/g,'');
  if(digits.length===4&&/^(?:\*{3}|010)-\*{4}-\d{4}$/.test(String(value)))return '***-****-'+digits;
  if(!digits)return value?'비공개':empty;
  return digits.length>=8?'***-****-'+digits.slice(-4):'비공개';
}
export function smsTail(value){
  const digits=String(value??'').replace(/\D/g,'');
  return digits.length>=4?'끝자리 '+digits.slice(-4):'등록된 번호';
}
export function maskPhoneText(text){
  return String(text??'').replace(/(?:\+?82[ .()-]*0?|0)(?:1[016789]|2|[3-6]\d|70|50\d)[ .()-]*\d{3,4}[ .-]*\d{4}(?!\d)/g,v=>maskPhone(v));
}

// Use only for existing saved fields. An unchanged mask means retain the model value.
export function savedPhone(input, original){
  const value=String(input??'').trim();
  if(value===maskPhone(original))return String(original??'');
  if(value.includes('*')||value.includes('비공개'))throw Error('변경할 연락처를 전체 번호로 입력해 주세요.');
  return value;
}

let closeActive;
export function contactMarkup(value){
  return '<span data-private-contact><span data-phone aria-live="polite">'+maskPhone(value)+'</span> <button type="button" class="btn btn-sm" data-show-phone aria-expanded="false">번호 보기</button> <span role="status"></span></span>';
}

// Each binding owns a single record. The caller must complete a server audit before returning a number.
export function bindContact(host, permitted, readAudited){
  if(!host)return;
  const button=host.querySelector('[data-show-phone]'),label=host.querySelector('[data-phone]');
  const status=host.querySelector('[role=status]'),mask=label.textContent;
  button.onclick=async()=>{
    if(button.disabled)return;
    if(button.getAttribute('aria-expanded')==='true'){closeActive?.();return;}
    closeActive?.();
    let copy,timeout,check;
    const valid=()=>host.isConnected&&!document.hidden&&permitted();
    function close(){
      clearTimeout(timeout);clearInterval(check);
      document.removeEventListener('visibilitychange',close);
      window.removeEventListener('pagehide',close);
      window.removeEventListener('hashchange',close);
      copy?.remove();label.textContent=mask;button.disabled=false;button.textContent='번호 보기';
      button.setAttribute('aria-expanded','false');status.textContent='';
      if(closeActive===close)closeActive=null;
    }
    closeActive=close;
    document.addEventListener('visibilitychange',close);
    window.addEventListener('pagehide',close);
    window.addEventListener('hashchange',close);
    button.disabled=true;status.textContent='열람 권한과 기록 확인 중…';
    try{
      if(!valid())throw Error();
      const phone=String(await readAudited()||'').trim();
      if(closeActive!==close)return;
      if(!valid()||!/^(?:0|\+82)\d{8,11}$/.test(phone.replace(/[ .()-]/g,'')))throw Error();
      status.textContent='';button.disabled=false;button.setAttribute('aria-expanded','true');
      label.textContent=phone;button.textContent='번호 숨기기';
      copy=document.createElement('button');copy.type='button';copy.className='btn btn-sm';copy.textContent='전화번호 복사';
      copy.onclick=async()=>{
        if(closeActive!==close||!valid())return;
        try{await navigator.clipboard.writeText(phone);if(closeActive===close)status.textContent='복사했습니다.';}
        catch{if(closeActive===close)status.textContent='복사하지 못했습니다.';}
      };
      button.after(copy);
      timeout=setTimeout(close,30000);
      check=setInterval(()=>{if(!valid())close();},500);
    }catch{
      if(closeActive!==close)return;
      close();status.textContent='권한 또는 열람 기록을 확인할 수 없어 번호를 표시하지 않습니다.';
    }
  };
}
