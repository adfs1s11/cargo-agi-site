// Input assistance only. The password stays in the login field until one explicit submit.
export function bindLoginInput(form){
 const field=form.querySelector('#password'),show=form.querySelector('#show-password');
 const tools=document.createElement('div');
 tools.className='driver-input-tools';
 tools.innerHTML='<div class="di-top"><button type="button" class="secondary" aria-controls="driver-keys" aria-expanded="false">화면 키패드</button></div>'+
 '<div class="di-warn" hidden><span></span><button type="button" class="secondary" hidden>앞뒤 공백·숨은 문자 제거</button></div>'+
 '<div id="driver-keys" aria-label="비밀번호 화면 키패드" role="group" hidden></div>';
 const showLabel=show.closest('label');
 showLabel.before(tools);
 tools.querySelector('.di-top').prepend(showLabel);
 const toggle=tools.querySelector('.di-top button'),pad=tools.querySelector('#driver-keys');
 const warn=tools.querySelector('.di-warn'),remove=warn.querySelector('button');
 const clean=s=>s.replace(/[\u200b\u2060\ufeff]/g,'').trim();
 function inspect(){
  const v=field.value,notes=[];
  remove.hidden=clean(v)===v;
  if(!remove.hidden)notes.push('앞뒤 공백 또는 숨은 문자가 있습니다.');
  if(/[ㄱ-ㅎㅏ-ㅣ가-힣\u1100-\u11ff]/u.test(v))notes.push('한글이 입력됐습니다.');
  if(/[‘’“”₩！-～\u00a0\u200c-\u200f\u2010-\u2015]/u.test(v))notes.push('모양이 비슷한 특수문자가 있습니다.');
  warn.hidden=!notes.length;warn.querySelector('span').textContent=notes.join(' ');
 }
 field.setAttribute('autocapitalize','none');field.setAttribute('autocorrect','off');field.spellcheck=false;
 const clearFeedback=()=>{if(!form.querySelector('#verify').disabled)document.getElementById('message').textContent=''};
 field.addEventListener('input',()=>{clearFeedback();inspect()});
 show.onchange=()=>{field.type=show.checked?'text':'password';inspect()};
 remove.onclick=()=>{field.value=clean(field.value);inspect()};
 let upper=false,symbols=false;
 function build(){
  pad.replaceChildren();
  const key=(parent,label,action,pressed)=>{
    const btn=document.createElement('button');
    btn.type='button';btn.textContent=label;
    if(pressed!==undefined)btn.setAttribute('aria-pressed',String(pressed));
    btn.onclick=()=>{if(form.querySelector('#verify').disabled)return;action();clearFeedback();inspect()};
    parent.append(btn);
  };
  const row=()=>{const el=document.createElement('div');pad.append(el);return el};
  const lines=symbols?['1234567890','!@#$%^&*()','-_=+[]{}',';:\'",.<>','/\\|?~' + String.fromCharCode(96)]:['1234567890','qwertyuiop','asdfghjkl','zxcvbnm'];
  for(const line of lines){
    const r=row();
    for(const c of (upper?line.toUpperCase():line))key(r,c,()=>{field.value+=c});
  }
  const r=row();r.className='di-switch';
  if(!symbols)key(r,upper?'소문자':'대문자',()=>{upper=!upper;build()},upper);
  else key(r,'공백',()=>{field.value+=' '});
  key(r,symbols?'영문':'기호',()=>{symbols=!symbols;build()},symbols);
  key(r,'한 글자 삭제',()=>{field.value=field.value.slice(0,-1)});
  key(r,'전체 삭제',()=>{field.value=''});
 }
 toggle.onclick=()=>{
  if(form.querySelector('#verify').disabled)return;
  const enable=pad.hidden;
  if(enable&&field.value&&!confirm('자동완성 등 현재 입력된 비밀번호를 지우고 화면 키패드로 직접 입력할까요?'))return;
  show.checked=false;field.type='password';field.readOnly=enable;
  field.autocomplete=enable?'off':'current-password';field.inputMode=enable?'none':'text';
  toggle.setAttribute('aria-expanded',String(enable));toggle.textContent=enable?'기본 키보드':'화면 키패드';
  pad.hidden=!enable;
  if(enable){
   field.value='';upper=false;symbols=false;build();
   clearFeedback();
   if(form.querySelector('#username').value)field.closest('label').scrollIntoView({block:'start'});
  }else{pad.replaceChildren();field.focus()}
  inspect();
 };
 if(new URLSearchParams(location.search).get('input')==='keypad'&&!field.value)toggle.click();
 return {
  ready(){
   inspect();
   return field.value.length>0;
  },
  rejected(){field.value='';show.checked=false;field.type='password';inspect()},
  finish(){field.value='';field.type='password';show.checked=false;tools.hidden=true;pad.replaceChildren();inspect()}
 };
}
