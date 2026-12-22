import {parseRegistrationText} from '../assets/js/core/vehicle-registration.js';
import {rpc,uploadCredential} from './api.js';
import {registrationImage,readPaddleItems} from '../ocr/registration.js';
import {extractDocumentFields} from './document-ocr-parser.js';
const names={registration:'자동차등록증',insurance:'차량 보험가입증명서',license:'운전면허증'};
const labels={plateNo:'차량번호',vin:'차대번호',model:'차명',manufacturedAt:'제작연월',firstRegisteredAt:'최초등록일',inspectionExpiry:'검사 만료일',insuranceExpiry:'보험 만료일',licenseExpiry:'면허 적성검사·갱신기간 종료일'};
const keys={registration:['plateNo','vin','model','manufacturedAt','firstRegisteredAt','inspectionExpiry'],insurance:['plateNo','insuranceExpiry'],license:['licenseExpiry']};
const states={submitted:'담당자 확인 중',approved:'원장 반영 완료',returned:'재촬영·재접수 필요'};
export function deadlineText(expiry,today){
 const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?Date.parse(v):null;
 const a=day(expiry),b=day(today);if(a===null||b===null)return '기한 확인 필요';
 const n=Math.round((a-b)/86400000);
 return n<0?'만료 '+Math.abs(n)+'일 경과':n===0?'오늘 만료':n===1?'내일 만료':n<=7?'이번 주 만료 · '+n+'일 남음':n<=30?'갱신 준비 · '+n+'일 남음':n+'일 남음';
}
export const koreaDay=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
export async function renderCredentials(host,{vehicles,signal,onDirty}){
 const el=(tag,txt)=>{const e=document.createElement(tag);if(txt)e.textContent=txt;return e;};
 const intro=el('section'),summary=el('div'),form=el('section'),status=el('p');status.setAttribute('role','status');
 host.prepend(form,intro);intro.append(el('h1','내 서류·만료 일정'),summary);summary.textContent='조회 중…';
 let home;
 async function load(){
  home=await rpc('tms_doc_driver_home');if(signal.aborted)return;
  summary.replaceChildren();for(const row of home.deadlines){summary.append(el('p',row.label+' · '+row.kind+' · '+(row.expiry?row.expiry+' · ':'')+deadlineText(row.expiry,koreaDay())));}
  if(home.submissions.length){const list=el('details');list.append(el('summary','최근 제출 내역 '+home.submissions.length+'건'));for(const d of home.submissions)list.append(el('p',names[d.kind]+' · '+states[d.status]+' · '+new Date(d.created_at).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})));summary.append(list);}
 }
 try{await load();}catch(e){if(!signal.aborted){summary.textContent='서류 조회 실패 · '+e.message;const retry=el('button','다시 조회');retry.onclick=()=>{intro.remove();form.remove();renderCredentials(host,{vehicles,signal,onDirty});};summary.append(retry);}return;}if(signal.aborted)return;
 const preferences=el('details'),toggle=el('button'),last=el('input'),caption=el('label','등록된 휴대폰 끝 4자리 '),feedback=el('p');
 preferences.append(el('summary','서류 갱신 문자 알림'),el('p','신청하면 만료 30일·7일·1일 전과 만료일·다음 날 오전에 안내합니다. 같은 날은 한 번만 보냅니다.'));
 last.inputMode='numeric';last.maxLength=4;last.autocomplete='off';caption.append(last);preferences.append(caption,toggle,feedback);intro.append(preferences);
 let enabled=false;
 function preference(info){enabled=info.enabled===true;toggle.textContent=enabled?'문자 알림 해지':'문자 알림 신청';toggle.disabled=!info.available&&!enabled;caption.hidden=enabled||!info.available;
  feedback.textContent=enabled?'수신 중':info.available?'수신 꺼짐':'담당자에게 휴대폰 계정 연결을 요청하세요.';}
 toggle.disabled=true;toggle.textContent='수신 설정 확인 중';
 preferences.ontoggle=async()=>{if(!preferences.open)return;try{preference(await rpc('tms_expiry_sms_preference'));}catch(e){feedback.textContent=e.message;}};
 toggle.onclick=async()=>{if(toggle.disabled)return;toggle.disabled=true;try{if(!enabled&&!/^\d{4}$/.test(last.value))throw Error('등록 휴대폰 끝 네 자리를 입력하세요.');
  preference(await rpc('tms_expiry_sms_preference',{p_enabled:!enabled,p_last4:enabled?null:last.value}));last.value='';
 }catch(e){feedback.textContent=e.message;toggle.disabled=false;}};
 form.innerHTML='<h2>서류 촬영·갱신</h2><p>관리자·안전 담당자가 심사합니다. 승인 후 기사·차량 정보에 반영됩니다.</p><fieldset><legend>서류 종류</legend><div data-kinds></div><label>대상 차량<select data-car></select></label><label>사진 촬영·선택<input type="file" accept="image/jpeg,image/png,image/webp" data-photo></label><label>카메라로 바로 촬영<input type="file" accept="image/*" capture="environment" data-camera></label><p>주민번호·면허번호·주소는 가려 주세요. 사진 위에서 누른 채 드래그하면 해당 영역을 가릴 수 있습니다.</p><canvas class="doc-mask" hidden></canvas><label><input type="checkbox" data-masked> 불필요한 개인정보를 가렸습니다</label><button type="button" data-read>이 기기에서 글자 읽기</button><div data-fields></div><label><input type="checkbox" data-check> 사진·대상·날짜를 확인했습니다</label><button type="button" data-send>회사에 검토 요청</button></fieldset>';
 form.append(status);const q=s=>form.querySelector(s),car=q('[data-car]'),canvas=q('canvas'),fields=q('[data-fields]'),photo=q('[data-photo]'),set=q('fieldset');
 let kind='registration',ready=false,seq=0,pending=null,drag=null;
 for(const v of vehicles)car.add(new Option(v.plateNo,v.id));
 function clearInputs(){pending=null;q('[data-check]').checked=false;onDirty(ready);status.textContent='';}
 function resetPhoto(){seq++;ready=false;photo.value='';q('[data-camera]').value='';canvas.hidden=true;canvas.width=1;canvas.height=1;q('[data-masked]').checked=false;clearInputs();}
 function drawFields(){fields.replaceChildren();for(const k of keys[kind]){const label=el('label',labels[k]),input=el('input');input.dataset.key=k;
  input.type=/Expiry$|RegisteredAt$/.test(k)?'date':k==='manufacturedAt'?'month':'text';input.maxLength=80;input.oninput=clearInputs;label.append(input);fields.append(label);}}
 function choose(value){kind=value;resetPhoto();drawFields();car.parentElement.hidden=kind==='license';
  for(const b of q('[data-kinds]').children)b.setAttribute('aria-pressed',String(b.dataset.kind===kind));}
 for(const [value,title] of Object.entries(names)){const b=el('button',title);b.type='button';b.dataset.kind=value;b.onclick=()=>choose(value);q('[data-kinds]').append(b);}choose(kind);
 car.onchange=()=>choose(kind);
 const camera=q("[data-camera]");
 photo.onchange=camera.onchange=async event=>{const ticket=++seq;ready=false;canvas.hidden=true;clearInputs();drawFields();q('[data-masked]').checked=false;
  try{const file=event.target.files[0];if(!file)return;const bitmap=await createImageBitmap(await registrationImage(file,true));
   try{if(signal.aborted||ticket!==seq)return;canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);ready=true;canvas.hidden=false;onDirty(true);}finally{bitmap.close();}
  }catch(e){if(!signal.aborted)status.textContent=e.message;}};
 const point=e=>{const rect=canvas.getBoundingClientRect();return [(e.clientX-rect.left)*canvas.width/rect.width,(e.clientY-rect.top)*canvas.height/rect.height];};
 canvas.onpointerdown=e=>{if(set.disabled)return;drag=point(e);canvas.setPointerCapture(e.pointerId);};
 canvas.onpointercancel=()=>{drag=null;};
 canvas.onpointerup=e=>{if(!drag||set.disabled)return;const [x,y]=point(e),[a,b]=drag;drag=null;
  if(Math.abs(x-a)>3&&Math.abs(y-b)>3){const ctx=canvas.getContext('2d');ctx.fillStyle='black';ctx.fillRect(a,b,x-a,y-b);q('[data-masked]').checked=false;clearInputs();}};
 const image=async()=>{if(!ready||!q('[data-masked]').checked)throw Error('사진과 개인정보 가림 확인이 필요합니다.');
  for(const quality of [.85,.65,.45]){const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(blob&&blob.size<=1000000)return blob;}throw Error('서류 부분을 가까이 촬영해 주세요.');};
 q('[data-read]').onclick=async()=>{set.disabled=true;try{const blob=await image();const lines=await readPaddleItems(blob,s=>{if(!signal.aborted)status.textContent=s;},signal);
  if(signal.aborted)return;const raw=lines.map(i=>i.text).join('\n');const values=kind==='registration'?{...parseRegistrationText(raw).fields,...extractDocumentFields(kind,raw)}:extractDocumentFields(kind,raw);for(const input of fields.querySelectorAll('input'))input.value=values[input.dataset.key]||'';
  clearInputs();status.textContent='인식한 항목을 사진과 대조하고 빈 값은 직접 입력하세요.';}catch(e){if(!signal.aborted)status.textContent=e.message;}finally{set.disabled=false;}};
 q('[data-send]').onclick=async()=>{set.disabled=true;try{
  const blob=await image();if(!q('[data-check]').checked)throw Error('사진과 입력 내용을 먼저 확인하세요.');
  const target=kind==='license'?home.driver:car.value;
  const values=Object.fromEntries([...fields.querySelectorAll('input')].filter(i=>i.value.trim()).map(i=>[i.dataset.key,i.value.trim()]));
  if(values.plateNo)values.plateNo=values.plateNo.replace(/\s/g,'');if(values.vin)values.vin=values.vin.toUpperCase();
  pending??=crypto.randomUUID();
  const path=await rpc('tms_doc_open',{p_id:pending,p_kind:kind,p_target:target,p_fields:values});if(signal.aborted)return;
  await uploadCredential(path,blob);if(signal.aborted)return;await rpc('tms_doc_submit',{p_id:pending});
  if(signal.aborted)return;resetPhoto();drawFields();onDirty(false);status.textContent='제출 완료 · 담당자 승인 후 원장에 반영됩니다.';await load();
 }catch(e){if(!signal.aborted)status.textContent=e.message;}finally{set.disabled=false;}};
}
