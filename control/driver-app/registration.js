import {touchFields} from './touch-controls.js';
import {REGISTRATION_FIELDS, cleanRegistrationFields} from '../assets/js/core/vehicle-registration.js';
import {paddleRegistration, registrationImage} from '../ocr/registration.js';
import {hancomJob} from '../ocr/hancom.js';
import {recognizeRegistration} from './api.js';

const legacy = {plateNo:'차량번호',vin:'VIN',model:'차명',registeredType:'등록 차종',manufacturedAt:'제작연월',firstRegisteredAt:'최초등록일',grossWeightKg:'총중량(kg)',maxLoadKg:'최대적재량(kg)',lengthMm:'길이(mm)',widthMm:'너비(mm)',heightMm:'높이(mm)',inspectionExpiry:'검사 유효기간 종료일',manufacturer:'제작사명'};

export function renderRegistration(host, {vehicles, onDirty, signal}) {
  host.innerHTML = `<section><h1>차량등록증 읽기</h1><label>내 운송차량<select id="ocr-vehicle"></select></label>
  <label>등록증 사진 촬영·선택<input id="ocr-photo" type="file" accept="image/jpeg,image/png,image/webp"></label>
  <p>소유자 주소·주민번호는 가리고 촬영하세요.</p>
  <label>인식 방식<select id="ocr-provider"><option value="paddle">PaddleOCR · 이 기기에서 인식</option><option value="cloud">OCR.space · 외부 서버에서 인식</option><option value="hancom">한컴 SDK OCR · 외부 서버에서 인식</option></select></label>
  <label id="ocr-consent-label" hidden><input id="ocr-consent" type="checkbox">선택한 사진을 회사 연결 서버와 <span id="ocr-recipient">OCR.space</span>에 보내 인식합니다.</label>
  <button id="ocr-read">사진 읽기</button><p id="ocr-progress" role="status"></p>
  <div id="ocr-result" hidden><h2>인식 결과 확인</h2><div id="ocr-fields"></div>
  <label><input id="ocr-confirm" type="checkbox">원본 등록증과 대조했습니다.</label>
  <button id="ocr-export">확인한 등록증 파일 받기</button><p>내려받은 파일을 담당자에게 전달하면 운송차량 관리에서 대조 후 반영할 수 있습니다.</p></div></section>`;
  const q = s => host.querySelector(s);
  const car=q('#ocr-vehicle'), photo=q('#ocr-photo'), provider=q('#ocr-provider'), consent=q('#ocr-consent'), read=q('#ocr-read');
  const status=text=>{if(!signal.aborted) q('#ocr-progress').textContent=text;};
  for (const vehicle of vehicles) car.add(new Option(vehicle.plateNo, vehicle.id));
  const hancom=hancomJob(body=>recognizeRegistration({...body,vehicleId:car.value}));
  let busy=false, hasResult=false;
  function controls(){
    for(const b of host.querySelectorAll('.choice-tile'))b.disabled=busy;
    car.disabled=photo.disabled=provider.disabled=consent.disabled=busy;
    q('#ocr-consent-label').hidden=provider.value==='paddle';
    q('#ocr-recipient').textContent=provider.value==='hancom'?'한글과컴퓨터(한컴 OCR)':'OCR.space';
    read.disabled=busy || !car.value || !photo.files.length || (provider.value!=='paddle' && !consent.checked);
    q('#ocr-export').disabled=busy || !hasResult || !q('#ocr-confirm').checked;
  }
  function clear(){hancom.reset();hasResult=false;q('#ocr-result').hidden=true;q('#ocr-confirm').checked=consent.checked=false;status('');onDirty(!!photo.files.length);controls();}
  for(const input of [car,photo,provider]) input.onchange=clear;
  consent.onchange=q('#ocr-confirm').onchange=controls;
  for(const [key,label,type] of REGISTRATION_FIELDS){
    const field=document.createElement('label'),input=document.createElement('input');
    input.type=type;input.dataset.key=key;field.append(label,input);q('#ocr-fields').append(field);
    input.oninput=()=>{q('#ocr-confirm').checked=false;onDirty(true);controls();};
  }
  read.onclick=async()=>{
    if(read.disabled)return;
    busy=true;hasResult=false;q('#ocr-result').hidden=true;q('#ocr-confirm').checked=false;controls();
    try{
      let result;
      if(provider.value!=='paddle'){
        const upload=async()=>{
        status('선택한 서버에 등록증 인식을 요청하고 있습니다…');
        const blob=await registrationImage(photo.files[0],true);
        const image=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(blob);});
        if(signal.aborted)return;
        return {action:'recognize',vehicleId:car.value,consent:consent.checked,image,format:'jpg',requestId:crypto.randomUUID()};};
        result=provider.value==='hancom'?await hancom.read(upload,status,signal):await recognizeRegistration(await upload());
      }else result=await paddleRegistration(photo.files[0],status,signal);
      if(signal.aborted)return;
      for(const input of host.querySelectorAll('[data-key]')) input.value=result.fields[input.dataset.key]??'';
      for(const field of host.querySelectorAll('input[type=date]'))field.dispatchEvent(new Event('touch-date-sync'));
      hasResult=true;q('#ocr-result').hidden=false;onDirty(true);status('인식 완료 · 차량번호, 차대번호와 빈 항목을 확인하세요.');
    }catch(e){status(e.message||'인식에 실패했습니다.');}finally{busy=false;if(!signal.aborted)controls();}
  };
  q('#ocr-export').onclick=()=>{
    if(q('#ocr-export').disabled)return;
    try{
      const input=Object.fromEntries([...host.querySelectorAll('[data-key]')].map(el=>[el.dataset.key,el.value]));
      const values=cleanRegistrationFields(input,{requirePlate:true});
      if(values.plateNo!==vehicles.find(v=>v.id===car.value)?.plateNo?.replace(/\s/g,''))throw Error('선택한 장비와 등록증 차량번호가 다릅니다.');
      if(!values.vin)throw Error('17자리 차대번호를 확인하세요.');
      const fields=Object.fromEntries(Object.entries(values).map(([key,value])=>[legacy[key],String(value)]));
      const url=URL.createObjectURL(new Blob([JSON.stringify({documentType:'자동차 등록증',confirmedAt:new Date().toISOString(),fields})],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download=values.plateNo+'_등록증.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),15000);
      onDirty(false);status('파일 다운로드를 요청했습니다. 담당자에게 전달하세요.');
    }catch(e){status(e.message);}
  };
  touchFields(host);
  controls();if(!vehicles.length)status('연결된 운송차량이 없습니다. 담당자에게 차량 연결을 요청하세요.');
}

