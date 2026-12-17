import {rpc,uploadCredential} from './api.js';
import {registrationImage} from '../ocr/registration.js';
import {deadlineText,koreaDay} from './credential-center.js';
import {matchMany} from '../assets/js/core/multi-search.js';

const categories={yard:'출고장·위치',safety:'안전·정비',work:'운송 요령',life:'복지·생활'};
const kinds={education:'교육 이수증',qualification:'자격 증빙'};
const status={submitted:'검토 중',approved:'승인 완료',returned:'보완 필요'};
const when=s=>new Date(s).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'});
const num=n=>Number(n).toLocaleString('ko-KR');
const make=(parent,tag,text,cls='')=>{const item=document.createElement(tag);item.textContent=text??'';item.className=cls;parent.append(item);return item};
const example=op=>{
 const now=new Date().toISOString();
 if(op==='tips')return [{title:'상차 전 차대번호 확인 방법',category:'work',content:'차대번호 17자리를 촬영하고, 화면에 표시된 도착지를 확인하세요. 끝 네 자리가 같은 차가 있을 수 있습니다.',pinned:true,changed:now},
 {title:'위치 정보가 없을 때',category:'yard',content:'차량 위치 모아보기에서 위치 미등록을 선택한 다음 배차 담당자에게 문의하세요.',changed:now}];
 if(op==='credits')return {balance:800,settled:200,entries:[{op:'settle',created:now,points:200,balance:800,reason:'월말 정산 예시'},{op:'grant',created:now,points:1000,balance:1000,reason:'교육 이수 예시'}]};
 return [{kind:'education',title:'안전 운송 교육',acquired:koreaDay(),submitted:now,status:'approved'}];
};
export async function renderHub(view,{page,demo,signal,onDirty}){
 const call=p=>demo?Promise.resolve(example(p.op)):rpc('mm_driver_hub',{p});
 const active=()=>view.isConnected&&!signal.aborted;
 const box=make(view,'section','','dh');
 make(box,'h1',({tips:'기사 정보 게시판',credits:'내 포인트',learning:'교육·자격 증빙'})[page]);
 const loading=make(box,'p','자료를 확인하고 있습니다.');loading.setAttribute('role','status');
 try{
  const data=await call({op:page});
  if(!active())return;
  loading.remove();
  if(page==='tips')return tips(box,data);
  if(page==='credits')return credits(box,data,call);
  learning(box,data,{call,onDirty,signal,demo,active});
 }catch(e){
  if(!active())return;
  loading.textContent='조회하지 못했습니다. 로그인 상태와 연결을 확인하세요.';
  make(box,'button','다시 조회','secondary').onclick=()=>{view.replaceChildren();renderHub(view,{page,demo,signal,onDirty})};
 }
}
function tips(box,data){
 const search=make(box,'input');search.type='search';search.placeholder='제목·본문 검색';search.setAttribute('aria-label','정보 게시판 검색');
 const nav=make(box,'div','','dh-chips'),list=make(box,'div','','dh-feed');
 let current='';
 for(const [key,name] of Object.entries({'':'전체',...categories})){
  const b=make(nav,'button',name);b.dataset.key=key;b.onclick=()=>{current=key;draw()};
 }
 function draw(){
  for(const b of nav.children)b.setAttribute('aria-pressed',String(b.dataset.key===current));
  list.replaceChildren();
  for(const post of data){
   if(current&&current!==post.category||!matchMany(post.title+' '+post.content,search.value))continue;
   const item=make(list,'details'),heading=make(item,'summary');
   make(heading,'small',(post.pinned?'상단 고정 · ':'')+categories[post.category]+' · '+when(post.changed));
   make(heading,'strong',post.title);make(item,'p',post.content);
  }
  if(!list.childElementCount)make(list,'p',data.length?'조건에 맞는 글이 없습니다.':'등록된 정보가 없습니다. 필독 공지는 공지함에서 확인하세요.');
 }
 search.oninput=draw;draw();
}
function credits(box,data,call){
 const balance=make(box,'div','','dh-wallet');
 make(balance,'span','정산 가능');make(balance,'strong',num(data.balance)+' P');
 make(balance,'span','누적 적립 '+num(data.balance+data.settled)+' P · 누적 정산 '+num(data.settled)+' P');
 make(box,'p','관리자가 등록한 포인트입니다. 월별 평가 점수와 운송료 정산은 별도로 관리합니다.','muted');
 make(box,'h2','적립·정산 내역');
 const items=make(box,'div'),more=make(box,'button','이전 내역 보기','secondary'),err=make(box,'p');
 function draw(rows){
  if(!rows.length&&!items.childElementCount)make(items,'p','아직 적립·정산 내역이 없습니다.');
  for(const r of rows.slice(0,50)){
   const line=make(items,'div','','dh-entry');
   make(line,'small',when(r.created)+' · '+(r.op==='grant'?'적립':'정산'));
   make(line,'strong',(r.op==='grant'?'+':'−')+num(r.points)+' P',r.op);
   make(line,'span',r.reason);make(line,'small','잔액 '+num(r.balance)+' P');
  }
  more.hidden=rows.length<51;
  more.onclick=async()=>{
   more.disabled=true;err.textContent='';
   try{const next=await call({op:'credits',before:rows[49].seq});if(next.version!==data.version){err.textContent='잔액이 변경되었습니다. 내 포인트를 다시 열어 주세요.';return}draw(next.entries)}
   catch{err.textContent='조회 실패 · 다시 시도하세요.'}finally{more.disabled=false}
  };
 }
 draw(data.entries);
}
function learning(box,data,{call,onDirty,signal,demo,active}){
 make(box,'p','교육을 이수했거나 자격을 취득했다면 증빙 한 장을 제출하세요. 담당자의 검토 결과는 이곳에서 확인할 수 있습니다.','muted');
 const history=make(box,'div','','dh-history'),form=make(box,'form');
 form.innerHTML=`<fieldset><legend>새 증빙 제출</legend>
 <label>종류<select name="kind"><option value="education">교육 이수증</option><option value="qualification">자격 증빙</option></select></label>
 <label>교육·자격명<input name="subject" required maxlength="90" placeholder="예) 화물운송종사 자격증"></label>
 <label>이수·취득일<input name="acquired" type="date" required max="${koreaDay()}"></label>
 <label>만료일 (있는 경우)<input name="expiry" type="date"></label>
 <p>주민번호, 주소, 증서 번호 등은 가려 주세요. 사진 위를 드래그하면 가릴 수 있습니다.</p>
 <div class="dh-photo"><label>촬영하기<input aria-label="증빙 촬영" type="file" accept="image/*" capture="environment" name="camera"></label>
 <label>사진 선택<input aria-label="증빙 사진 선택" type="file" accept="image/jpeg,image/png,image/webp" name="photo"></label></div>
 <canvas class="doc-mask" hidden></canvas>
 <button type="button" data-reset hidden class="secondary">사진 다시 선택</button>
 <label class="check"><input type="checkbox" name="consent" required>입력한 내용과 사진을 확인하고 불필요한 개인정보를 가렸습니다.</label>
 <button type="submit" ${demo?'disabled':''}>${demo?'체험 화면 · 제출 불가':'검토 요청'}</button></fieldset><p role="status"></p>`;
 const f=form.elements,fields=f[0],msg=form.querySelector('[role=status]'),canvas=form.querySelector('canvas'),reset=form.querySelector('[data-reset]');
 let key=null,drag,seq=0;
 function dirty(){key=null;onDirty(true);msg.textContent=''}
 form.oninput=dirty;
 f.acquired.onchange=()=>{f.expiry.min=f.acquired.value};
 function clear(){seq++;canvas.width=canvas.height=1;canvas.hidden=reset.hidden=true;f.photo.value=f.camera.value='';f.consent.checked=false;key=null}
 reset.onclick=()=>{clear();msg.textContent='촬영하거나 사진을 선택하세요.'};
 f.photo.onchange=f.camera.onchange=async e=>{
  const file=e.target.files?.[0];if(!file)return;
  clear();dirty();const id=seq;
  try{
   if(file.size>15000000)throw Error('15MB 이내의 사진을 선택하세요.');
   const img=await createImageBitmap(await registrationImage(file,true));
   try{if(!active()||seq!==id)return;
    canvas.width=img.width;canvas.height=img.height;canvas.getContext('2d').drawImage(img,0,0);canvas.hidden=reset.hidden=false;
   }finally{img.close()}
  }catch{msg.textContent='사진을 열 수 없습니다. 15MB 이내의 사진을 선택하세요.'}
 };
 const point=e=>{const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height]};
 canvas.onpointerdown=e=>{if(fields.disabled)return;drag=point(e);canvas.setPointerCapture(e.pointerId)};
 canvas.onpointercancel=()=>{drag=null};
 canvas.onpointerup=e=>{
  if(!drag||fields.disabled)return;
  const [x,y]=drag,[a,b]=point(e);drag=null;
  if(Math.abs(x-a)<3||Math.abs(y-b)<3)return;
  const ctx=canvas.getContext('2d');ctx.fillStyle='black';ctx.fillRect(x,y,a-x,b-y);dirty();f.consent.checked=false;
 };
 function show(rows){
  history.replaceChildren();make(history,'h2','제출 내역 '+rows.length+'건');
  if(!rows.length)make(history,'p','제출한 증빙이 없습니다.');
  rows.forEach((r,i)=>{
   const item=make(history,'details');item.open=i===0||r.status==='returned'&&!rows.slice(0,i).some(x=>x.title===r.title&&x.kind===r.kind);
   const head=make(item,'summary');make(head,'small',kinds[r.kind]+' · '+status[r.status]);make(head,'strong',r.title);
   make(item,'p','취득 '+r.acquired+' · 제출 '+when(r.submitted)+(r.expiry?' · 만료 '+r.expiry+' ('+deadlineText(r.expiry,koreaDay())+')':''));
   if(r.feedback)make(item,'p','담당자 의견 · '+r.feedback);
   if(r.status==='returned'&&!rows.slice(0,i).some(x=>x.title===r.title&&x.kind===r.kind&&x.acquired===r.acquired)){
    make(item,'button','보완해서 다시 제출','secondary').onclick=()=>{
     if(fields.disabled||!canvas.hidden&&!confirm('현재 사진을 지우고 보완하시겠습니까?'))return;
     clear();f.kind.value=r.kind;f.subject.value=r.title;f.acquired.value=r.acquired;f.expiry.min=r.acquired;f.expiry.value=r.expiry||'';dirty();f.subject.focus();
    };
   }
  });
 }
 show(data);
 form.onsubmit=async e=>{
  e.preventDefault();if(demo||fields.disabled||signal.aborted)return;
  if(!f.subject.value.trim()||canvas.hidden||!f.consent.checked){msg.textContent='명칭과 증빙 사진, 확인 체크를 모두 입력하세요.';return}
  fields.disabled=true;msg.textContent='사진 전송 중…';
  try{
   let blob;
   for(const quality of [.86,.68,.48]){blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(blob&&blob.size<=1000000)break}
   if(!blob||blob.size>1000000)throw Error('서류가 잘 보이게 가까이 촬영하세요.');
   if(!active())return;
   key??=crypto.randomUUID();
   const started=await call({op:'open',id:key,kind:f.kind.value,title:f.subject.value.trim(),acquired:f.acquired.value,expiry:f.expiry.value});
   if(!active())return;
   if(started.status==='upload'){await uploadCredential(started.path,blob);if(!active())return;await call({op:'submit',id:key})}
   if(!active())return;
   form.reset();f.expiry.min='';clear();onDirty(false);
   msg.textContent='제출 완료 · 담당자 확인 중입니다.';
   try{show(await call({op:'learning'}));history.scrollIntoView({block:'nearest'})}catch{msg.textContent='제출 완료 · 메뉴를 다시 열어 내역을 확인하세요.'}
  }catch(err){msg.textContent=err.message||'제출 실패 · 연결을 확인하세요.'}
  finally{fields.disabled=false}
 };
}
