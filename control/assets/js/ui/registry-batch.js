import {state} from '../core/data.js';
import {esc,openModal} from '../core/utils.js';
import {REGISTRATION_FIELDS,cleanRegistrationFields,registrationValues,matchRegistration} from '../core/vehicle-registration.js';
import {saveVehicleRegistration} from '../core/vehicle-registration-store.js';
import {confirmEquipmentSync} from './pages/equipment-card.js';
import {canManageEquipment} from '../core/equipment-service-store.js';
import {supabaseMode} from '../core/supabase-session.js';
import {readVehicleRegistry} from '../../../ocr/vehicle-registry.js';

const labels=Object.fromEntries(REGISTRATION_FIELDS);
export function compareRegistry(fields,name,ledger){
 const f=cleanRegistrationFields(fields,{requirePlate:true}),named=name.match(/(?:[가-힣]{2})?\d{2,3}[가-힣]\d{4}/)?.[0];
 if(named&&named!==f.plateNo)throw Error('파일명과 원부의 차량번호가 다릅니다.');
 if(!f.vin)throw Error('차대번호 판독 필요');
 const expected=matchRegistration(f,ledger);
 if(!expected)throw Error('기존 차량 없음 · 한 대 확인에서 신규 등록');
 const old=registrationValues(expected);
 if(old.vin&&old.vin!==f.vin)throw Error('차대번호 불일치 · 개별 확인');
 const older=!!(old.inspectionExpiry&&f.inspectionExpiry&&old.inspectionExpiry>f.inspectionExpiry);
 const keys=Object.keys(f).filter(k=>k!=='plateNo'&&String(old[k]??'')!==String(f[k])&&!(older&&['inspectionStart','inspectionExpiry'].includes(k)));
 return {expected,old,keys,older};
}
export function openRegistryBatch(onSaved){
 if(!canManageEquipment())throw Error('차량 관리 권한이 필요합니다.');
 const controller=new AbortController(),rows=[],urls=[];
 let busy=false,saving=false;
 openModal({title:'등록원부 PDF 일괄 대조',size:'wide',sub:'PDF를 한 장씩 읽고 차량번호와 차대번호를 대조한 뒤 선택한 차량만 저장합니다.',
 body:'<label>자동차등록원부(갑) PDF 여러 개 선택 <input type="file" accept=".pdf,application/pdf" multiple data-files></label><p>원본은 이 기기에서 읽습니다. 등록명의는 구청 점검 대상 확인에, 연식·차명·검사기한은 안전계획서 작성에 사용합니다.</p><p data-status role="status"></p><div data-list></div>',
 foot:'<button class="btn" data-close>닫기</button><button class="btn btn-primary" data-save disabled>선택 차량 저장</button>',canDismiss:()=>!saving,onClose:()=>{controller.abort();urls.forEach(URL.revokeObjectURL);},
 onMount(el){
  const q=k=>el.querySelector('[data-'+k+']'),status=q('status'),input=q('files'),save=q('save');
  function compare(row){try{Object.assign(row,compareRegistry(row.fields,row.file.name,state.equipment));row.note=row.keys.length?'반영 가능':'이미 일치';}catch(e){row.keys=[];row.note=e.message;}}
  function draw(){
   const seen=new Map();for(const r of rows)if(r.fields?.plateNo)seen.set(r.fields.plateNo,(seen.get(r.fields.plateNo)||0)+1);
   q('list').innerHTML='<table class="data"><thead><tr><th>선택</th><th>파일·원본</th><th>결과·변경값</th></tr></thead><tbody>'+rows.map((r,i)=>{
    const dup=seen.get(r.fields?.plateNo)>1;r.eligible=!dup&&!!r.keys?.length&&!r.saved&&!r.pending;
    const changes=(r.keys||[]).map(k=>esc(labels[k])+' · '+esc(String(r.old[k]||'미등록'))+' → '+esc(String(r.fields[k]))).join('<br>');
    return '<tr><td><input type="checkbox" aria-label="'+esc(r.file.name)+' 선택" data-row="'+i+'" '+(r.eligible&&r.selected?'checked ':'')+(!r.eligible||busy?'disabled':'')+'></td><td><a target="_blank" rel="noopener" href="'+r.url+'">'+esc(r.file.name)+'</a></td><td><b>'+esc(dup?'중복 PDF · 하나만 선택해 다시 열기':r.note)+'</b> '+(r.older?' · 기존 검사기한 유지':'')+(r.fields?.inspectionExpiry&&r.fields.inspectionExpiry<new Date().toLocaleDateString('sv-SE')?' · 원부상 검사기한 경과':'')+(changes?'<details><summary>변경 '+r.keys.length+'개 확인</summary>'+changes+'</details>':'')+(r.fields&&!r.fields.vin?'<label>원본 차대번호 <input maxlength="17" data-vin="'+i+'"></label><button class="btn" data-check="'+i+'">다시 대조</button>':'')+'</td></tr>';
   }).join('')+'</tbody></table>';
   save.disabled=busy||!rows.some(r=>r.pending||r.eligible&&r.selected);input.disabled=busy||rows.some(r=>r.pending);
  }
  q('list').onchange=e=>{if(e.target.matches('[data-row]')){rows[e.target.dataset.row].selected=e.target.checked;draw();}};
  q('list').onclick=e=>{if(!e.target.matches('[data-check]')||busy)return;const i=e.target.dataset.check,r=rows[i],v=q('list').querySelector('[data-vin="'+i+'"]').value.trim().toUpperCase();if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(v)){status.textContent='차대번호 17자리를 확인하세요.';return;}r.fields.vin=v;compare(r);draw();};
  input.onchange=async()=>{
   if(busy)return;busy=true;rows.length=0;urls.splice(0).forEach(URL.revokeObjectURL);draw();
   const files=[...input.files];try{for(const file of files){
    if(controller.signal.aborted)return;
    const title=(rows.length+1)+' / '+files.length+' · '+file.name+' · ',url=URL.createObjectURL(file);urls.push(url);
    const r={file,url,selected:true};rows.push(r);
    try{const res=await readVehicleRegistry(file,m=>status.textContent=title+m,controller.signal);r.fields=res.fields;compare(r);}catch(e){r.note=e.message;}draw();
   }}finally{busy=false;if(!controller.signal.aborted){draw();status.textContent=files.length+'개 대조 완료 · 반영 가능 '+rows.filter(r=>r.eligible).length+'대';}}
  };
  save.onclick=async()=>{
   if(busy)return;busy=saving=true;draw();
   try{for(const r of rows.filter(r=>r.pending||r.eligible&&r.selected)){
    status.textContent=(r.fields?.plateNo||r.file.name)+' 저장 확인 중…';
    try{if(!r.pending){await saveVehicleRegistration(r.fields,r.keys,r.expected,{provider:'gov24-register-local'});r.pending=true;}
     await confirmEquipmentSync();r.pending=false;r.saved=true;r.note=supabaseMode()?'서버 저장 확인':'이 기기에 저장';
    }catch(e){r.note=e.message;break;}
   }}finally{busy=saving=false;draw();status.textContent='저장 확인 '+rows.filter(r=>r.saved).length+'대 · 결과를 확인하세요.';if(rows.some(r=>r.saved))await onSaved?.();}
  };
 }});
}
