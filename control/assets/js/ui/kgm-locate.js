import {matchMany} from '../core/multi-search.js';
import {esc} from '../core/utils.js';

const bandPattern=/^[1-9]\d?00$/;
const chassis=r=>String(r.chassis??'').trim();
const tail=r=>/^[A-Za-z0-9]{3,17}$/.test(chassis(r))&&/^\d+$/.test(chassis(r).slice(-6))?chassis(r).slice(-6).padStart(6,'0'):'';
// The sheet may store 012345 as 12345. Compare VIN suffixes without changing the original key.
const clean=v=>String(v??'').normalize('NFKC').trim().replace(/^[‘’']|[\s\u200b-\u200d\ufeff-]/g,'').toUpperCase();
const suffix=v=>/^\d{5,6}$/.test(v)?v.padStart(6,'0'):/^[A-Z0-9]{11}\d{6}$/.test(v)?v.slice(-6):'';
export function matchKgmOrder(row,fields,query){
 const key=tail(row);
 const alt=String(query).split(/[,，;；|\t\r\n]+/).map(clean);
 if(key&&alt.some(v=>suffix(v)===key&&(v.length<=6||chassis(row).length<=6||clean(chassis(row))===v)))return true;
 return matchMany(fields.join(' '),query);
}
const clock=v=>new Date(v).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Seoul'});
export const locateBar=`<div class="kg-locate" aria-label="차량 인도">
 <label>인도 <kbd>F2</kbd> <input type="text" autocomplete="off" inputmode="numeric" aria-label="인도 시간대 또는 차대번호" placeholder="차대번호 → Tab" data-locate-input></label>
 <label>시간대 <input data-locate-code type="text" autocomplete="off" inputmode="numeric" aria-label="인도 시간대" placeholder="100" disabled></label>
 <b data-band hidden></b>
 <select data-matches aria-label="인도 차량 선택" hidden></select>
 <button type="button" class="btn btn-sm btn-primary" data-confirm-locate disabled>확인 ↵</button>
 <span data-feedback aria-live="polite">인도 이력 조회 중…</span>
 <button type="button" class="btn btn-sm" data-reload-locate title="다른 직원의 인도 결과를 다시 조회">인도 조회</button>
 </div>`;

export function mountLocate(dialog,base,day,rpc,reveal,eligible){
 const get=s=>dialog.querySelector(s),bar=get('.kg-locate'),input=get('[data-locate-input]'),select=get('[data-matches]');
 const codeInput=get('[data-locate-code]');
 const feedback=get('[data-feedback]'),confirmBtn=get('[data-confirm-locate]'),refresh=get('[data-reload-locate]');
 const groups=new Map(),positions=new Map();
 const blocked=r=>r.source?.carriedTo?'이월 → '+r.source.carriedTo:r.status==='cancelled'?'배차 취소':'';
 let events=new Map(),band='',ready=false,saving=false,loading=false,ticket=0,hits=[],selected='',last='';
 for(const r of base.values()){
  if(!tail(r))continue;
  const key=tail(r);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(r);if(!blocked(r))positions.set(r.id,positions.size+1);
 }
 const group=r=>(groups.get(tail(r))||[]).filter(x=>positions.has(x.id));
 const say=(s,error=false)=>{feedback.textContent=s;feedback.classList.toggle('kg-warn',error);};
 const hint=()=>last||(band?'차대번호 입력 → Enter 확인 · 200 등으로 시간대 변경':'차대번호 → Tab → 시간대 → Tab 저장 · 연속 입력은 100 등 시간대 먼저 입력 후 Enter');
 const focus=()=>{input.focus({preventScroll:true});input.select();};
 function cell(id){
  if(!positions.has(id))return esc(blocked(base.get(id))||'—');
  if(!ready)return '미조회';
  const ev=events.get(id);
  if(!ev?.band&&id===selected&&eligible(id))return '<strong class="kg-await">인도 확인 · 대기</strong>';
  return ev?.band?`<button type="button" data-undo-locate title="인도 확인 취소 · ${clock(ev.at)} 확인" aria-label="${esc(chassis(base.get(id)))} 인도 확인 취소">✓ ${esc(ev.band)} <small>${clock(ev.at)}</small></button>`:'미인도';
 }
 function paint(){
  let n=0;
  for(const id of positions.keys())if(events.get(id)?.band)n++;
  get('[data-located-count]').textContent=ready?n+'/'+positions.size:'';
  for(const tr of dialog.querySelectorAll('tbody tr[data-id]')){
   const id=tr.dataset.id,td=tr.querySelector('.kg-found-cell');
   tr.classList.toggle('kg-locate-hit',id===selected);
   tr.classList.toggle('kg-found',ready&&positions.has(id)&&!!events.get(id)?.band);
   if(td){const html=cell(id);if(td.dataset.rendered!==html){td.innerHTML=html;td.dataset.rendered=html;}}
  }
 }
 const valid=(x,r)=>x&&x.id===r.id&&x.chassis===chassis(r)&&x.model===(r.model||'')&&x.token&&
   (x.band===null||bandPattern.test(x.band))&&Number.isFinite(Date.parse(x.at));
 async function load(){
  if(saving||loading||!dialog.isConnected)return;
  const seq=++ticket;loading=true;refresh.disabled=true;
  try{
   const rows=await rpc({p_day:day});
   if(seq!==ticket||!dialog.isConnected)return;
   if(!Array.isArray(rows)||rows.some(x=>!base.has(x?.id)||!valid(x,base.get(x.id))))throw Error();
   events=new Map(rows.map(x=>[x.id,x]));ready=true;paint();preview();
  }catch{
   if(seq!==ticket||!dialog.isConnected)return;
   ready=false;events.clear();paint();last='';preview();
   say('인도 조회 실패 · 인도 조회를 다시 누르거나 편집 창을 다시 여세요.',true);
  }finally{if(seq===ticket){loading=false;refresh.disabled=false;}}
 }
 function preview(){
  const s=input.value.trim(),row=base.get(selected);
  const can=ready&&!saving&&row&&positions.has(row.id)&&!events.get(row.id)?.band&&eligible(row.id);
  codeInput.disabled=!can;
  confirmBtn.disabled=true;
  if(!ready)return;
  if(saving)return;
  if(!s){say(hint());return;}
  if(bandPattern.test(s)){say('Enter로 시간대 '+s+' 적용');confirmBtn.disabled=false;return;}
  if(!suffix(clean(s))){say('시간대 100·200… 또는 차대번호 6자리 입력');return;}
  if(!hits.length){say(day+' 배차에 '+s+' 없음 · 기준일 확인 또는 서버 새로고침',true);return;}
  if(!row){say('같은 번호 '+hits.length+'건 · ↑↓로 차량 선택 후 Tab',true);return;}
  if(blocked(row)){say(day+' · '+chassis(row)+' · '+blocked(row)+' · 인도 저장 불가',true);return;}
  const ev=events.get(row.id);
  if(ev?.band){say('이미 인도완료 · '+ev.band+' · '+clock(ev.at));return;}
  if(!eligible(row.id)){say('해당 행의 편집을 먼저 저장하거나 취소하세요.',true);return;}
  if(codeInput.value){confirmBtn.disabled=!bandPattern.test(codeInput.value.trim());say(confirmBtn.disabled?'100·200·300 등 100 단위 입력':'Tab으로 인도 저장',confirmBtn.disabled);return;}
  if(!band){say('Tab → 시간대 입력 → Tab 저장');return;}
  say('Enter로 확인');confirmBtn.disabled=false;
 }
 function search(){
  const s=input.value.trim();
  codeInput.value='';
  const v=clean(s);
  hits=(groups.get(suffix(v))||[]).filter(r=>v.length!==17||chassis(r).length<=6||clean(chassis(r))===v);
  selected=hits.length===1?hits[0].id:'';
  select.replaceChildren();
  if(hits.length>1)select.add(new Option('차량 선택 · '+hits.length+'건',''));
  for(const r of hits){
   const a=r.assignment||{};
   select.add(new Option([chassis(r),blocked(r),r.model,r.color,r.destination,a.driverName||r.sourceDriver,a.tp||r.sourceTp,r.turn&&r.turn+'회전',r.sourceRow&&'원본 '+r.sourceRow+'행',events.get(r.id)?.band&&'완료'].filter(Boolean).join(' · '),r.id));
  }
  select.hidden=!hits.length;select.value=selected;
  if(selected)reveal(selected);
  paint();preview();
 }
 function choose(){
  selected=select.value;codeInput.value='';if(selected)reveal(selected);paint();preview();
 }
 async function record(r,undo=false){
  if(saving||!ready||!r||!positions.has(r.id)||!eligible(r.id))return;
  const prior=events.get(r.id);
  if(undo&&(!prior?.band||!confirm(chassis(r)+' · '+r.model+' · '+r.destination+'\n'+prior.band+' 인도 확인만 취소할까요?')))return;
  const code=undo?null:(codeInput.value.trim()||band);
  if(!undo&&(prior?.band||!bandPattern.test(code)))return;
  ++ticket;saving=true;loading=false;refresh.disabled=confirmBtn.disabled=true;
  select.disabled=true;last='';say(chassis(r)+' 저장 중…');
  codeInput.disabled=true;
  if(!undo){input.value='';search();focus();}
  let failure=false;
  try{
   const result=await rpc({p_day:day,p_action:undo?'undo':'confirm',p_row:r.id,p_chassis:chassis(r),p_revision:r.revision,
    p_band:code,p_previous:prior?.token||null,p_peers:group(r).map(x=>x.id)});
   if(!valid(result,r)||result.band!==code)throw Error();
   events.set(r.id,result);
   last=chassis(r)+(undo?' 인도 확인 취소됨':' · '+code+' 인도완료 ✓')+' · '+clock(result.at);
   paint();
  }catch{
   failure=true;last='';ready=false;paint();
  }finally{
   saving=false;select.disabled=refresh.disabled=false;
   if(failure){
    await load();
    if(dialog.isConnected)say(chassis(r)+' 저장 결과를 다시 확인하세요. 배차 변경 시 창을 다시 여세요.',true);
   }else preview();
  }
 }
 function submit(){
  if(saving){say('저장 중 · 잠시 후 Enter를 눌러 주세요.');return;}
  if(!ready){load();return;}
  preview();
  if(confirmBtn.disabled){focus();return;}
  const s=input.value.trim();
  if(bandPattern.test(s)){
   band=s;get('[data-band]').hidden=false;get('[data-band]').textContent='Enter 연속 '+band;input.value='';last='';search();focus();return;
  }
  record(base.get(selected));
 }
 codeInput.oninput=preview;
 input.oninput=search;select.onchange=choose;confirmBtn.onclick=submit;refresh.onclick=load;
 bar.onkeydown=e=>{
  e.stopPropagation();
  if(e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();input.value='';last='';search();focus();return;}
  if(e.target===codeInput){
   if((e.key==='Tab'&&!e.shiftKey)||e.key==='Enter'){
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(!codeInput.value&&e.key==='Tab'){say('시간대 미입력 · 저장하지 않았습니다.');return;}
    e.preventDefault();
    if(e.repeat||saving)return;
    if(!bandPattern.test(codeInput.value.trim())){say('시간대는 100·200·300 등으로 입력하세요.',true);codeInput.select();return;}
    submit();
   }
   return;
  }
  if(e.target!==input&&e.target!==select)return;
  if(e.key==='Tab'&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
   preview();
   if(saving&&input.value){e.preventDefault();say('저장 중 · 잠시 후 Tab을 다시 누르세요.');return;}
   if(!codeInput.disabled){e.preventDefault();codeInput.focus();codeInput.select();}
   else if(!selected&&hits.length>1&&e.target===input){e.preventDefault();select.focus();}
   return;
  }
  if(e.key==='Enter'){e.preventDefault();if(!e.repeat)submit();}
  if(hits.length>1&&['ArrowDown','ArrowUp'].includes(e.key)){
   e.preventDefault();const i=select.selectedIndex+(e.key==='ArrowDown'?1:-1);
   select.selectedIndex=i<1?hits.length:i>hits.length?1:i;choose();
  }
 };
 const hotkey=e=>{
  if(e.key!=='F2'||!bar.isConnected||e.defaultPrevented)return;
  if(!dialog.matches('dialog')&&document.querySelector('dialog[open]'))return;
  e.preventDefault();bar.scrollIntoView({block:'nearest'});focus();
 };
 const owner=dialog.matches('dialog')?dialog:document;
 owner.addEventListener('keydown',hotkey,true);
 dialog.addEventListener('click',e=>{
  const btn=e.target.closest('[data-undo-locate]');
  if(btn)record(base.get(btn.closest('tr').dataset.id),true);
 });
 const dispose=()=>{clearInterval(timer);owner.removeEventListener('keydown',hotkey,true);};
 const timer=setInterval(()=>{if(!bar.isConnected)dispose();else if(!document.hidden)load();},30000);
 dialog.addEventListener('close',dispose,{once:true});
 load();
 return {paint,load,busy:()=>saving};
}
