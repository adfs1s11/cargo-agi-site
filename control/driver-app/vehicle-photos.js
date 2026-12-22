// The caller supplies the existing authenticated RPC. Images live only in this view.
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const when=v=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(v));
const sides={front:'전면',rear:'후면',left:'좌측',right:'우측'};
const kindLabel=r=>sides[r.kind]?'차량 '+sides[r.kind]:r.caption;
function jpegURL(data){
 if(typeof data!=='string'||data.length>262144||!data.startsWith('/9j/'))throw Error('사진을 불러오지 못했습니다.');
 return URL.createObjectURL(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/jpeg'}));
}
async function prepare(file){
 if(!file||file.size>20*1024*1024||!['image/jpeg','image/webp','image/png'].includes(file.type))throw Error('JPEG, PNG, WebP 사진을 20MB 이내로 선택하세요.');
 const bm=await createImageBitmap(file);
 const canvas=document.createElement('canvas');
 try{
  if(bm.width*bm.height>52000000)throw Error('촬영 해상도를 낮춰 다시 선택하세요.');
  for(const max of [1440,1152,960,800]){
   const ratio=Math.min(1,max/Math.max(bm.width,bm.height));
   canvas.width=Math.round(bm.width*ratio);canvas.height=Math.round(bm.height*ratio);
   if(Math.min(canvas.width,canvas.height)<96)break;
   const ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.drawImage(bm,0,0,canvas.width,canvas.height);
   for(const quality of [.84,.7,.54]){
    const jpg=canvas.toDataURL('image/jpeg',quality).split(',')[1];
    if(jpg.length<=262144&&jpg.length>=684)return jpg;
   }
  }
  throw Error('해상도나 크기를 확인하고 다시 촬영하세요.');
 }finally{bm.close();canvas.width=canvas.height=1;}
}
function history(host,call,office){
 host.innerHTML='<h2>'+(office?'차량·안전장비 사진':'내가 등록한 사진')+'</h2><p class="muted">등록 후 1년간 보관합니다. 사진을 열면 열람 기록이 남습니다.</p>'+
 '<form class="row vp-find"><input class="input" aria-label="사진 검색" placeholder="차량번호 · 항목 · 메모'+(office?' · 기사명':'')+'" maxlength="80"><button class="btn btn-primary">검색</button></form>'+
 '<p role="status"></p><div class="vp-records"></div><div class="row vp-pager"><button class="btn secondary" data-prev>이전</button><span></span><button class="btn secondary" data-next>다음</button></div>';
 const q=s=>host.querySelector(s),status=q('[role=status]'),list=q('.vp-records');
 let offset=0,query='',ticket=0;
 function render(result){
  ++ticket;list.replaceChildren();status.textContent=result.rows.length?'':'등록된 사진이 없습니다.';
  q('[data-prev]').disabled=!offset;q('[data-next]').disabled=!result.more;
  q('.vp-pager').hidden=!offset&&!result.more;q('.vp-pager span').textContent=(1+offset/40)+'페이지';
  for(const r of result.rows){
   const item=node('article',null,'vp-entry'),info=node('div'),open=node('button','사진 보기','btn secondary');
   info.append(node('strong',kindLabel(r)),node('p',[r.plate,office?r.driver:'',when(r.at)].filter(Boolean).join(' · ')));
   if(r.memo)info.append(node('p',r.memo));
   item.append(info,open);list.append(item);
   open.onclick=async()=>{
    open.disabled=true;status.textContent='사진을 확인하고 있습니다.';
    try{
     const image=await call('image',{id:r.id});if(!item.isConnected)return;
     const url=jpegURL(image.jpeg),dialog=node('dialog',null,'vp-view'),img=node('img'),close=node('button','닫기','btn btn-primary');
     img.alt=kindLabel(r);img.src=url;
     dialog.append(node('h2',kindLabel(r)),node('p',[r.plate,when(r.at)].join(' · ')),img,close);
     item.append(dialog);const stop=()=>{URL.revokeObjectURL(url);observer.disconnect();dialog.remove();};
     const observer=new MutationObserver(()=>{if(!dialog.isConnected)stop()});
     observer.observe(document.body,{childList:true,subtree:true});
     dialog.onclose=stop;close.onclick=()=>dialog.close();dialog.showModal();status.textContent='';
    }catch{open.textContent='열람 실패 · 다시 시도';status.textContent='사진을 열 수 없습니다. 권한과 보관 기한을 확인하세요.';}
    finally{open.disabled=false;}
   };
  }
 }
 async function search(){
  const t=++ticket;status.textContent='조회 중…';list.replaceChildren();q('.vp-pager').hidden=true;
  try{const r=await call(office?'office':'home',{q:query,offset});if(t===ticket&&host.isConnected)render(r);}
  catch{if(t===ticket)status.textContent='사진 내역 조회 실패 · 다시 검색해 주세요.';}
 }
 q('form').onsubmit=e=>{e.preventDefault();offset=0;query=q('input').value.trim();search();};
 q('[data-prev]').onclick=()=>{offset=Math.max(0,offset-40);search();};
 q('[data-next]').onclick=()=>{offset+=40;search();};
 return {search,reset(result){offset=0;query='';q('input').value='';render(result);}};
}
export function renderOfficePhotos(host,rpc){
 host.classList.add('card','card-pad','vp-office');
 history(host,(p_action,p_data)=>rpc('mm_vehicle_photos',{p_action,p_data}),true).search();
}
export function renderVehiclePhotos(host,{data,rpc,demo,signal,onDirty}){
 const cars=data.vehicles||[];
 if(!cars.length){host.append(node('section','연결된 차량이 없습니다. 담당자에게 차량 연결을 요청해 주세요.'));return;}
 host.innerHTML=`<section class="vp-panel"><h1>차량·안전장비 사진</h1>
 <label>촬영 차량<select data-car></select></label>
 <div class="vp-sub"><h2>차량 외관</h2><strong data-total></strong></div><div class="vp-sides"></div>
 <h2>안전장비</h2><div class="vp-gear"></div>
 <label>일일 안전점검 항목<select data-check></select></label>
 <p class="muted">사진은 점검 증빙으로 활용합니다. 일일 안전점검은 별도로 제출해 주세요.</p>
 <p data-info role="status"></p><button type="button" class="secondary" data-reload hidden>다시 조회</button>
 <fieldset hidden><legend></legend><p>안전하게 정차한 뒤 촬영하세요. 사람 얼굴, 개인 서류, 다른 차량 번호가 나오지 않도록 확인하세요.</p>
 <div class="vp-actions"><button data-camera>카메라 촬영</button><button class="secondary" data-pick>앨범 선택</button></div>
 <input type="file" accept="image/*" capture="environment" data-shoot hidden><input type="file" accept="image/jpeg,image/png,image/webp" data-file hidden>
 <img hidden class="vp-preview" alt="제출할 사진 미리보기">
 <label>메모 (선택)<input data-memo maxlength="120" placeholder="이상 부위나 확인 사항"></label>
 <label class="check"><input type="checkbox" data-confirm>차량과 항목이 맞고 개인정보가 노출되지 않습니다.</label>
 <p class="muted">본인 및 관리자·안전·배차 담당자만 조회합니다. 사진은 1년 후 삭제됩니다.</p>
 <div class="vp-actions"><button class="secondary" data-cancel>취소</button><button data-send disabled>사진 등록</button></div><p role="status" data-result></p></fieldset>
 </section><section class="vp-history"></section>`;
 const q=s=>host.querySelector(s),car=q('[data-car]'),select=q('[data-check]'),panel=q('fieldset'),preview=q('.vp-preview'),info=q('[data-info]'),msg=q('[data-result]'),memo=q('[data-memo]'),check=q('[data-confirm]');
 for(const v of cars)car.add(new Option(v.plateNo,v.id));
 const samples=[];let kind='',photo='',req='',busy=false,version=0,previewURL='',labels={};
 const call=(p_action,p_data={})=>{
  if(!demo)return rpc('mm_vehicle_photos',{p_action,p_data:{...p_data,vehicle:car.value}});
  if(p_action==='send'){
   samples.unshift({...p_data,plate:car.selectedOptions[0].textContent,caption:labels[kind],at:new Date().toISOString()});return {};
  }
  if(p_action==='image')return samples.find(r=>r.id===p_data.id);
  return {items:[{id:'d18',label:'안전난간'},{id:'d19',label:'래싱벨트'},{id:'d16',label:'안전핀'}],latest:Object.fromEntries(samples.map(r=>[r.kind,r.at])),rows:samples.filter(r=>(r.memo+r.caption).includes(p_data.q||''))};
 };
 const log=history(q('.vp-history'),call,false);
 function clean(){
  if(previewURL)URL.revokeObjectURL(previewURL);
  previewURL='';preview.removeAttribute('src');preview.hidden=true;photo='';req='';memo.value='';check.checked=false;
  q('[data-send]').disabled=true;msg.textContent='';onDirty(false);
 }
 signal.addEventListener('abort',()=>{version++;clean();samples.length=0;},{once:true});
 const dirty=()=>!!(photo||memo.value.trim());
 const ok=()=>!dirty()||confirm('등록하지 않은 사진과 메모를 지울까요?');
 function choose(k){
  if(busy||!ok()){select.value=kind in sides?'':kind;return;}
  clean();kind=k;select.value=k in sides?'':k;panel.hidden=!k;car.disabled=!!k;
  host.querySelectorAll('[data-slot]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.slot===k)));
  q('legend').textContent=labels[k]||'';if(k)panel.scrollIntoView({block:'nearest'});
 }
 async function load(success=''){
  const v=++version;info.textContent='차량 사진 조회 중…';q('[data-reload]').hidden=true;
  q('.vp-sides').replaceChildren();q('.vp-gear').replaceChildren();select.replaceChildren();select.disabled=true;
  q('[data-total]').textContent='';log.reset({rows:[]});
  try{
   const result=await call('home');if(v!==version||signal.aborted)return;
   labels={...sides,...Object.fromEntries(result.items.map(i=>[i.id,i.label]))};
   const latest=result.latest||{};
   q('[data-total]').textContent=Object.keys(sides).filter(k=>latest[k]).length+' / 4면 등록';
   select.add(new Option('점검 항목 선택',''));
   for(const item of result.items)select.add(new Option(item.label+(latest[item.id]?' · 등록됨':''),item.id));
   select.disabled=!result.items.length;
   for(const k of [...Object.keys(sides),'d19','d18']){
    if(!labels[k]||(k==='d19'&&!/래싱|라싱|벨트/.test(labels[k]))||(k==='d18'&&!/난간/.test(labels[k])))continue;
    const side=k in sides;
    const b=node('button',side?sides[k]:k==='d19'?'래싱벨트':'안전난간','secondary');
    b.type='button';b.dataset.slot=k;b.setAttribute('aria-pressed','false');
    b.append(node('small',latest[k]?'등록됨':'＋ 촬영'));b.onclick=()=>choose(k);
    q(side?'.vp-sides':'.vp-gear').append(b);
   }
   log.reset(result);info.textContent=success||(!result.items.length?'안전점검 항목 조회 불가 · 다시 조회해 주세요.':'');
   q('[data-reload]').hidden=!!result.items.length;
  }catch{if(v===version){info.textContent=success+' 사진 이력을 불러오지 못했습니다.';q('[data-reload]').hidden=false;}}
 }
 car.onchange=()=>load();q('[data-reload]').onclick=()=>load();select.onchange=()=>choose(select.value);
 q('[data-cancel]').onclick=()=>choose('');
 const sync=()=>{q('[data-send]').disabled=!photo||!check.checked;onDirty(dirty());};
 check.onchange=sync;memo.oninput=()=>{req='';sync();};
 q('[data-camera]').onclick=()=>q('[data-shoot]').click();q('[data-pick]').onclick=()=>q('[data-file]').click();
 function lock(value){busy=value;panel.disabled=value;select.disabled=value||select.options.length<2;host.querySelectorAll('[data-slot]').forEach(b=>b.disabled=value);}
 q('[data-shoot]').onchange=q('[data-file]').onchange=async e=>{
  const file=e.target.files?.[0];e.target.value='';if(!file||busy)return;
  lock(true);photo='';check.checked=false;preview.hidden=true;sync();msg.textContent='사진 준비 중…';
  try{
   const next=await prepare(file);if(signal.aborted)return;
   if(previewURL)URL.revokeObjectURL(previewURL);previewURL=jpegURL(next);photo=next;req='';check.checked=false;
   preview.src=previewURL;preview.hidden=false;msg.textContent='사진과 등록 항목을 확인하세요.';sync();
  }catch{msg.textContent='사진을 읽을 수 없습니다. 20MB 이하의 JPEG·PNG·WebP로 다시 선택하세요.';}
  finally{lock(false);}
 };
 q('[data-send]').onclick=async()=>{
  if(!photo||!check.checked||!kind||busy)return;
  req||=crypto.randomUUID();lock(true);msg.textContent='등록 중…';
  try{
   await call('send',{id:req,kind,jpeg:photo,memo:memo.value.trim(),confirmed:true});if(signal.aborted)return;
   const label=labels[kind];clean();panel.hidden=true;car.disabled=false;kind='';
   await load(label+(demo?' · 체험용 미리보기, 서버 미전송':' · 등록 완료'));
  }catch(e){msg.textContent='등록 결과를 확인하지 못했습니다. '+e.message+' 같은 사진은 다시 등록해도 한 번만 저장됩니다.';}
  finally{lock(false);}
 };
 load();
}
