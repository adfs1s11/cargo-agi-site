import {touchFields} from './touch-controls.js';
import * as api from './api.js';
import {draftOperation} from './equipment-reports.js?v=20261203-touch';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const demoItems=[{id:'d1',label:'지면·주차',criterion:'정차·고임목 설치 상태 확인',critical:true},{id:'d2',label:'위험구역 통제',criterion:'상판 하부 진입 통제 확인',critical:true}];
function pageQuestions(form, inputs, notes, model, submit){
 const cards=inputs.map(el=>el.closest('section')), confirmation=form.elements.confirmed.closest('label');
 if(!cards.length)return;
 let index=Math.max(0,inputs.findIndex((el,i)=>!el.value||(el.value!=='O'&&!notes[i].value.trim())));
 const pager=document.createElement('div');
 pager.className='check-pager';
 pager.innerHTML='<button type="button" class="secondary" data-prev>‹ 이전</button><span aria-live="polite"></span><button type="button" data-next>다음 ›</button>';
 cards.at(-1).after(pager);
 const prev=pager.querySelector('[data-prev]'),next=pager.querySelector('[data-next]');
 function show(n,focus=false){
   index=n;cards.forEach((card,i)=>card.hidden=i!==index);
   prev.disabled=index===0;next.disabled=index===cards.length-1;
   const last=index===cards.length-1;confirmation.hidden=!last;
   if(!model.locked)submit.hidden=!last;
   pager.querySelector('span').textContent=(index+1)+' / '+cards.length;
   if(focus){const heading=cards[index].querySelector('h2');heading.tabIndex=-1;heading.focus({preventScroll:true});heading.scrollIntoView({block:'nearest'});}
 }
 prev.onclick=()=>show(index-1,true);
 next.onclick=()=>{
   if(!inputs[index].value){cards[index].querySelector('.choice-tile')?.focus();form.querySelector('p[role=status]').textContent='점검 결과를 먼저 선택하세요.';return;}
   if(inputs[index].value!=='O'&&!notes[index].value.trim()){notes[index].required=true;notes[index].focus();notes[index].reportValidity();return;}
   show(index+1,true);
 };
 form.addEventListener('invalid',e=>{const i=cards.indexOf(e.target.closest('section'));if(i>=0)show(i);},true);
 // A pending receipt stays accessible even when its fieldset is read-only.
 if(model.locked){cards.forEach(card=>card.hidden=false);pager.hidden=true;return;}
 show(index);
}
export async function renderDailyCheck(view,{data,demo,onDirty}){
 const owner=api.sessionOwner(),key='sds-daily:'+owner;
 view.innerHTML='<section><h1>작업 전 일일 셀프점검</h1><p role="status">점검 양식을 불러오는 중…</p></section>';
 try{
  if(!demo&&!owner)throw Error('기사 계정으로 다시 로그인하세요.');
  const [sheet,draft,lastReceipt]=await Promise.all([demo?{version:'demo',items:demoItems}:api.rpc('tms_driver_sds_daily',{}),demo?null:draftOperation(key),demo?null:draftOperation(key+':receipt')]);
  if(!view.isConnected)return;
  const model=draft||{request:crypto.randomUUID(),vehicle:data.vehicles[0]?.id||'',day:today(),version:sheet.version,items:sheet.items,answers:{},locked:false,confirmed:false};
  const items=model.items;
  const statusText={O:'○ 양호','△':'△ 주의',X:'X 불량'};
  view.innerHTML='<section><h1>작업 전 일일 셀프점검</h1><p>'+ (demo?'체험용 2개 항목 · 전송 없음':'운전자가 PDI 출입 전 직접 확인하는 '+items.length+'개 항목입니다.')+'</p><p class="notice">★ 항목이 X이면 즉시 작업을 중지하고 관리감독자에게 알리세요.</p></section><form><fieldset><label>내 차량<select name="vehicle">'+data.vehicles.map(e=>'<option value="'+esc(e.id)+'" '+(e.id===model.vehicle?'selected':'')+'>'+esc(e.plateNo)+'</option>').join('')+'</select></label><label>점검일<input type="date" name="day" max="'+today()+'" value="'+esc(model.day)+'" required></label>'+items.map((i,n)=>'<section><h2>'+ (n+1)+'. '+(i.critical?'★ ':'')+esc(i.label)+'</h2><p>'+esc(i.criterion)+'</p><label>점검 결과<select data-answer="'+esc(i.id)+'" required><option value="">직접 선택</option>'+Object.entries(statusText).map(([k,v])=>'<option value="'+k+'" '+(model.answers[i.id]?.value===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label><label>이상 내용·조치<textarea data-note="'+esc(i.id)+'" maxlength="500">'+esc(model.answers[i.id]?.note)+'</textarea></label></section>').join('')+'<label class="check"><input type="checkbox" name="confirmed" required '+(model.confirmed?'checked':'')+'>내가 직접 점검한 결과입니다.</label></fieldset><p role="status"></p><button type="submit">회사에 점검 제출</button><button type="button" data-reset hidden>확인 후 새 점검 작성</button></form>';
  if(lastReceipt){const prior=document.createElement('p');prior.textContent='이 기기의 최근 회사 접수 · '+lastReceipt.day+' · '+lastReceipt.plate+' · '+lastReceipt.label;view.querySelector('section').append(prior);}
  const form=view.querySelector('form'),button=form.querySelector('[type=submit]'),message=form.querySelector('[role=status]'),reset=form.querySelector('[data-reset]');
  const inputs=[...form.querySelectorAll('[data-answer]')],notes=[...form.querySelectorAll('[data-note]')];
  const persist=()=>demo?Promise.resolve():draftOperation(key,model);
  const progress=()=>{const stops=items.some(i=>i.critical&&model.answers[i.id]?.value==='X');message.textContent=(stops?'작업 중지 · 관리감독자 보고 / ':'')+'확인 '+inputs.filter(e=>e.value).length+' / '+items.length;};
  const mismatch=model.version!==sheet.version;
  form.elements.day.min=new Date(Date.parse(today())-7*86400000).toISOString().slice(0,10);
  touchFields(form);
  const identity=document.createElement('details');
  identity.className='check-identity';
  const identify=document.createElement('summary');
  const vehicle=form.elements.vehicle,day=form.elements.day;
  const describe=()=>identify.textContent=(vehicle.selectedOptions[0]?.textContent||'차량 연결 필요')+' · '+day.value+(model.locked?'':' 변경');
  const vehicleField=vehicle.closest('.touch-field'),dayField=day.closest('.touch-field');
  vehicleField.before(identity);identity.append(identify,vehicleField,dayField);
  identity.open=data.vehicles.length!==1;describe();
  for(const control of [vehicle,day])control.addEventListener('change',describe);
  const stopWarning=document.createElement('p');
  stopWarning.className='stop-warning';stopWarning.setAttribute('role','alert');
  function showStopWarning(){
    const stop=items.find((item,n)=>item.critical&&inputs[n].value==='X');
    stopWarning.hidden=!stop;
    const warning=stop?'작업 중지 · '+stop.label+' 불량. 관리감독자에게 알리세요.':'';
    if(stopWarning.textContent!==warning)stopWarning.textContent=warning;
  }
  identity.after(stopWarning);showStopWarning();
  form.addEventListener('input',showStopWarning);
  pageQuestions(form,inputs,notes,model,button);
  notes.forEach((note,i)=>{note.required=['△','X'].includes(inputs[i].value);note.closest('label').hidden=inputs[i].value==='O'&&!note.value;});
  reset.onclick=async()=>{if(!confirm('기존 작성 내용을 확인하셨나요? 새 점검을 시작합니다.'))return;await draftOperation(key,undefined,true);onDirty(false);await renderDailyCheck(view,{data,demo,onDirty});};
  form.elements[0].disabled=model.locked||mismatch;
  if(mismatch&&!model.locked){button.disabled=true;reset.hidden=false;message.textContent='표준양식이 변경되었습니다. 작성 내용을 확인한 후 새 양식으로 작성하세요.';}
  else if(model.locked){button.textContent='같은 접수번호로 전송 확인';message.textContent='미확인 전송 건이 있습니다.';}else progress();
  form.oninput=()=>{model.vehicle=form.elements.vehicle.value;model.day=form.elements.day.value;model.confirmed=form.elements.confirmed.checked;model.answers=Object.fromEntries(inputs.map((el,n)=>[el.dataset.answer,{value:el.value,note:notes[n].value.trim()}]));notes.forEach((el,n)=>{el.required=['△','X'].includes(inputs[n].value);});for(let n=0;n<inputs.length;n++){notes[n].closest('label').hidden=inputs[n].value==='O'&&!notes[n].value;}
    onDirty(true);progress();persist().catch(()=>{message.textContent='휴대폰 임시 저장 실패 · 화면을 유지하세요.';});};
  form.onsubmit=async e=>{e.preventDefault();if(button.disabled)return;button.disabled=true;
   try{
    if(!model.locked){if(!model.confirmed||!data.vehicles.some(v=>v.id===model.vehicle)||items.some(i=>!statusText[model.answers[i.id]?.value]||(model.answers[i.id].value!=='O'&&!model.answers[i.id].note)))throw Error('차량·점검 결과와 이상 조치 내용을 확인하세요.');
     if(demo){message.textContent='체험 입력 확인 완료';return;}
     model.locked=true;try{await persist();}catch(err){model.locked=false;throw err;}form.elements[0].disabled=true;
    }
    const receipt=await api.rpc('tms_driver_sds_daily',{p_request:model.request,p_vehicle:model.vehicle,p_day:model.day,p_version:model.version,p_answers:model.answers});
    const label={pass:'양호',conditional:'조치 필요',stop:'작업 중지 · 차량 안전 보류'}[receipt.outcome];
    message.textContent='회사 접수 완료 · '+label+' · '+receipt.id;
    await draftOperation(key+':receipt',{day:model.day,plate:data.vehicles.find(v=>v.id===model.vehicle)?.plateNo||'',label}).catch(()=>{});
    button.hidden=true;await draftOperation(key,undefined,true);onDirty(false);
   }catch(err){message.textContent=err.message;if(model.locked){button.textContent='같은 접수번호로 전송 확인';if(mismatch)reset.hidden=false;}}
   finally{button.disabled=false;}
  };
 }catch(err){if(view.isConnected)view.querySelector('[role=status]').textContent='점검 양식 조회 실패 · '+err.message;}
}
