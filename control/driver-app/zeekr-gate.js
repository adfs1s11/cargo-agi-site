const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const turnOf=r=>String(r.turn||'').trim()&&String(r.turn).trim()!=='0'?String(r.turn).trim():'@'+r.id;
export function gateToken(value){
 try{const u=new URL(value);if(u.origin!==location.origin||u.pathname!=='/control/driver-app/')return '';return /^#zeekr-gate=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(u.hash)?.[1]||'';}catch{return '';}
}
let decoder;
async function readGate(file){
 if(!file)return '';
 const url=URL.createObjectURL(file),img=new Image();
 try{
  img.src=url;await img.decode();
  if(globalThis.BarcodeDetector){try{const found=await new BarcodeDetector({formats:['qr_code']}).detect(img);for(const q of found){const t=gateToken(q.rawValue);if(t)return t;}}catch{}}
  if(!decoder)decoder=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=new URL('../vendor/gate-reader/gate-reader.js',import.meta.url);s.onload=resolve;s.onerror=()=>{decoder=null;reject(Error('QR 판독기를 불러오지 못했습니다.'));};document.head.append(s);});
  await decoder;const scale=Math.min(1,1900/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,canvas.width,canvas.height);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  return gateToken(window.jsQR(pixels.data,pixels.width,pixels.height)?.data);
 }finally{URL.revokeObjectURL(url);}
}
const receipt={accepted:'발송사 접수',failed:'발송 실패 · 다시 촬영 가능',missing:'담당자 미등록 · 배차실에 연락',excluded:'거래처 자체 안내 또는 사내 처리',sending:'기존 발송 결과 확인 중',uncertain:'접수 확인 중 · 재발송 보류',queued:'발송 대기 · 다시 촬영 가능',check:'접수 상태 확인 필요'};
export function bindGate(panel,orders,day,submit,refresh){
 const groups=new Map();
 for(const r of orders.filter(r=>r.gate&&!r.arrivedAt)){
  const key=JSON.stringify([r.origin,turnOf(r)]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);
 }
 if(!groups.size){panel.hidden=true;return;}
 panel.hidden=false;const bundles=[...groups.values()];
 panel.innerHTML='<h2>지커 경비실 출문</h2><label>출문할 배차 <select data-bundle></select></label><div data-load></div><p>도착 시간을 선택한 뒤 QR을 촬영하면 이 회전의 출발을 기록하고 전시장 담당자에게 문자를 보냅니다.</p><label class="gate-share"><input type="checkbox" data-gate-share> 이번 출발 위치 공유에 동의합니다 (선택)</label><p>운송 확인용으로 한 번만 측정하며 약 100m 단위 위치를 M&amp;M통운(주) 관리자·배차 담당자에게 표시하고 24시간 후 삭제합니다. 동의 없이도 출발 가능합니다.</p><button data-camera>경비실 QR 촬영 · 출발 문자 발송</button><input hidden data-file type="file" accept="image/*" capture="environment"><p role="status"></p>';
 const get=k=>panel.querySelector('[data-'+k+']'),select=get('bundle'),load=get('load'),camera=get('camera'),file=get('file'),status=panel.querySelector('[role=status]');
 if(!navigator.geolocation||document.featurePolicy?.allowsFeature?.('geolocation')===false){
  get('gate-share').disabled=true;
  get('gate-share').parentNode.lastChild.textContent=' 위치 없이 출문 처리합니다.';
 }
 bundles.forEach((g,i)=>select.add(new Option(g[0].origin+' · '+(turnOf(g[0]).startsWith('@')?'단건':turnOf(g[0])+'회전')+' · '+g.length+'대',i)));
 let choices=new Map(),savedToken=gateToken(location.href),busy=false;
 const suggest=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 function draw(){
  get('gate-share').checked=false;choices=new Map();const g=bundles[+select.value];load.replaceChildren();status.textContent='';
  for(const dest of new Set(g.map(r=>r.destination))){
   const field=document.createElement('fieldset');field.innerHTML='<legend>'+esc(dest)+' · '+g.filter(r=>r.destination===dest).length+'대</legend><label>도착 예정일 <input type="date" min="'+esc(day)+'"></label><button type="button" aria-pressed="false">오전 도착</button> <button type="button" aria-pressed="false">오후 도착</button>';
   const date=field.querySelector('input'),buttons=[...field.querySelectorAll('button')],choice={day:date.value=day>suggest()?day:suggest(),period:''};choices.set(dest,choice);
   date.oninput=()=>{choice.day=date.value;enable();};buttons.forEach((b,i)=>b.onclick=()=>{choice.period=i?'오후':'오전';buttons.forEach(x=>x.setAttribute('aria-pressed',String(x===b)));enable();});load.append(field);
  }camera.textContent=savedToken?'촬영한 QR로 출발 문자 발송':'경비실 QR 촬영 · 출발 문자 발송';enable();
 }
 function enable(){camera.disabled=busy||[...choices.values()].some(v=>!v.period||!v.day||v.day<day);}
 async function submitCode(token){
  if(!token)throw Error('경비실의 지커 출문 QR이 사진에 크게 보이도록 다시 촬영하세요.');
  const g=bundles[+select.value];status.textContent='출발 기록 및 문자 접수 중…';
  const result=await submit({day,turn:turnOf(g[0]),token,load:g.map(r=>({id:r.id,scope:r.scope,...choices.get(r.destination)}))});
  const counts=new Map();for(const r of result.records){const label=receipt[r.state]||'확인 필요';counts.set(label,(counts.get(label)||0)+1);}
  if(savedToken){history.replaceState(null,'',location.pathname+location.search);savedToken='';}
  const msg='출발 기록 '+result.records.length+'대 · '+[...counts].map(([label,n])=>label+' '+n+'건').join(' / ');
  await refresh([msg,result.checkpoint].filter(Boolean).join(' · '));
 }
 async function act(read){
  if(busy)return;busy=true;select.disabled=true;load.querySelectorAll('input,button').forEach(b=>b.disabled=true);enable();
  try{await submitCode(await read());}catch(e){status.textContent=e.message+' · 연결이 끊겼다면 새로 조회한 뒤 같은 QR로 다시 확인하세요.';}
  finally{busy=false;select.disabled=false;load.querySelectorAll('input,button').forEach(b=>b.disabled=false);file.value='';enable();}
 }
 camera.onclick=()=>{if(savedToken)act(()=>savedToken);else file.click();};
 file.onchange=()=>{if(file.files[0])act(()=>readGate(file.files[0]));};select.onchange=draw;draw();
}

