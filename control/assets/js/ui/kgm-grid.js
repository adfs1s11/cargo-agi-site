import {esc} from '../core/utils.js';
import {KGM_STATUS} from '../core/kgm-model.js';
import {matchMany} from '../core/multi-search.js';
const cols=[['releaseTime','출고시간'],['customer','매출처'],['customerName','고객명'],['salesOffice','영업소'],['destination','세부 도착지'],['region','코드'],['note','비고'],['spec','스팩'],['color','컬러']];
const locked=r=>['transit','completed'].includes(r.status);
export function syncSummary(sync,day='',saved=0){
 const time=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'없음';
 const reasons={missing:'일자 탭 없음',permission:'시트 권한 확인',format:'머리글·기준일·행 형식 확인',editing:'원본 변경 중 · 다음 주기 재확인',duplicate:'같은 날짜 탭이 여러 개입니다',empty:'원본에 자료 없음',timeout:'조회 시간 초과',save:'저장 충돌 또는 지연',source:'원본 연결 확인'};
 const s=sync?.result,review=s?.review||[],blocked=s?.match?.blocked||[];
 const missing=sync?.error==='missing';
 const hint=missing?'<p class="kgm-subtle">구글시트에 '+esc(day)+' 탭이 없어 자동 갱신만 대기 중입니다. '+(saved?'저장된 배차 '+saved+'건은 아래에서 조회할 수 있습니다.':'엑셀 업로드는 별도로 가능합니다.')+'</p>':'';
 return `<div class="kgm-panel kg-sync"><strong>구글시트 자동 갱신 · 오늘과 내일 10분 간격</strong> <span>마지막 성공 ${esc(time(sync?.successful))} · 최근 시도 ${esc(time(sync?.attempted))}</span>
 ${hint||(sync?.error?'<p class="kgm-error">구글시트 자동 갱신 · '+esc(reasons[sync.error]||'연결 확인')+' · 기존 원장 유지</p>':'')}
 ${s?'<p>최근 대조 '+s.total+'행 · 신규 '+s.added+' · 변경 '+s.updated+' · 동일 '+s.same+' · 보류 '+s.held+' · 기사 매칭 확인 '+blocked.length+'</p>':''}
 ${review.length||blocked.length?'<details><summary>확인 대상 보기 · 숨김 / TP 미회수·미도착 / 원장 충돌</summary><div class="kgm-table-wrap"><table class="kgm-table"><thead><tr><th>원본 행</th><th>차종 · 차대번호</th><th>도착지</th><th>사유</th></tr></thead><tbody>'+[...review,...blocked].map(x=>'<tr><td>'+esc(x.row)+'</td><td>'+esc([x.model,x.chassis].filter(Boolean).join(' '))+'</td><td>'+esc(x.destination||'')+'</td><td>'+esc(x.reason)+'</td></tr>').join('')+'</tbody></table></div></details>':''}</div>`;
}
export function openKgmGrid(view,data,day,save,reload){
 const base=new Map(data.orders.map(o=>[o.id,o])),removed=new Map((data.removed||[]).map(r=>[r.id,r]));
 const initial=[...base.keys()],checks=new Set(),undo=[],redo=[];
 let ids=initial.slice(),patch={},drag='',saving=false,previous=null;
 const dialog=document.createElement('dialog');
 dialog.className='kgm-workspace kgm-dialog kg-grid';
 const actions=[['up','↑ 위로'],['down','↓ 아래로'],['undo','실행 취소'],['redo','다시 실행'],['cancel','배차 취소'],['resume','취소 해제'],['remove','삭제']];
 dialog.innerHTML=`<header><div><b>배차표 편집 · ${esc(day)}</b><p>셀 클릭 · 엑셀 여러 칸 붙여넣기 · 행 번호를 끌어 순서 이동 · Ctrl+Z 되돌리기</p></div><button type="button" class="btn" data-do="close">닫기</button></header>
 <div class="kgm-actions"><input class="input" type="search" data-query placeholder="기사·차대번호·도착지 복수 검색" aria-label="배차표 검색">
 ${actions.map(([key,label])=>'<button type="button" class="btn btn-sm" data-do="'+key+'">'+label+'</button>').join('')}</div>
 <details><summary>삭제 이력 · ${removed.size}건</summary><div data-removed></div></details>
 <div class="kg-scroll"><table><thead><tr><th>선택</th><th>순번</th><th>차종 · 차대번호</th><th>배차 · 기사 / TP</th>${cols.map(([,name])=>'<th>'+name+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <footer><p role="status"></p><div class="kgm-actions"><input class="input" maxlength="500" data-reason placeholder="변경 사유 (필수)" aria-label="변경 사유"><button type="button" class="btn btn-primary" data-do="save">변경 확인 후 저장</button></div></footer>`;
 view.append(dialog);
 const find=s=>dialog.querySelector(s),info=m=>find('[role=status]').textContent=m;
 const sorted=()=>ids.some((id,i)=>id!==initial[i]);
 const dirty=()=>sorted()||!!Object.keys(patch).length;
 const state=()=>({ids:[...ids],patch:structuredClone(patch)});
 const record=()=>{undo.push(state());if(undo.length>60)undo.shift();redo.length=0;};
 const value=(id,k)=>String(patch[id]?.fields?.[k]??base.get(id)?.[k]??'');
 const visible=()=>ids.filter(id=>{const r=base.get(id);return matchMany([r.model,r.chassis,r.assignment?.driverName,r.sourceDriver,r.sourceTp,...cols.map(([k])=>value(id,k))].join(' '),find('[data-query]').value)});
 const editable=id=>!locked(base.get(id))&&base.get(id).status!=='cancelled'&&(!patch[id]||patch[id].op==='edit');
 function status(){
  view.dataset.kgmDirty=String(dirty());
  find('[data-do=save]').disabled=!dirty()||saving;
  find('[data-do=undo]').disabled=!undo.length;find('[data-do=redo]').disabled=!redo.length;
  info('선택 '+checks.size+'건 · 변경 '+Object.keys(patch).length+'건'+(sorted()?' · 순서 변경':'')+' · 삭제 복원 및 취소 해제 시 미배차로 돌아갑니다.');
 }
 function draw(){
  const index=new Map(ids.map((id,i)=>[id,i+1]));
  find('tbody').innerHTML=visible().map(id=>{
   const r=base.get(id),op=patch[id]?.op,can=editable(id),stage=({cancel:'취소 예정',resume:'해제 예정',remove:'삭제 예정'})[op]||KGM_STATUS[r.status]||'';
   return '<tr data-id="'+esc(id)+'" class="'+(op?'kg-touched':'')+'"><td><input type="checkbox" aria-label="'+index.get(id)+'행 선택" '+(checks.has(id)?'checked':'')+'></td><td draggable="true" title="끌어서 이동">'+index.get(id)+'</td><td>'+esc(r.model)+'<br><b>'+esc(r.chassis)+'</b></td><td>'+esc(stage)+'<br>'+esc([r.assignment?.driverName||r.sourceDriver,r.assignment?.tp||r.sourceTp].filter(Boolean).join(' / '))+'</td>'+cols.map(([k,name],j)=>'<td><input data-col="'+j+'" aria-label="'+index.get(id)+'행 '+name+'" value="'+esc(value(id,k))+'" '+(can?'':'readonly')+' class="'+(patch[id]?.fields?.[k]!==undefined?'kg-changed':'')+'"></td>').join('')+'</tr>';
  }).join('');
  find('[data-removed]').innerHTML=[...removed.values()].map(r=>'<div>'+esc([r.model,r.chassis,r.destination].join(' · '))+' <button type="button" class="btn btn-sm" data-restore="'+esc(r.id)+'">'+(patch[r.id]?'복원 취소':'복원')+'</button></div>').join('');
  status();
 }
 function edit(id,j,v){
  const key=cols[j][0];const fields={...patch[id]?.fields,[key]:v.trim()};
  if(fields[key]===String(base.get(id)[key]??''))delete fields[key];
  if(Object.keys(fields).length)patch[id]={id,revision:base.get(id).revision,op:'edit',fields};else delete patch[id];
 }
 function close(){if(saving||dirty()&&!confirm('저장하지 않은 변경을 모두 버릴까요?'))return;view.dataset.kgmDirty='false';dialog.close();dialog.remove();}
 dialog.oncancel=e=>{e.preventDefault();close();};
 find('[data-query]').oninput=()=>{checks.clear();draw();};
 const body=find('tbody');
 body.onchange=e=>{
  const t=e.target,id=t.closest('tr').dataset.id;
  if(t.type==='checkbox'){if(t.checked)checks.add(id);else checks.delete(id);status();return;}
  if(!editable(id))return;
  const j=+t.dataset.col;record();edit(id,j,t.value);t.value=value(id,cols[j][0]);
  t.classList.toggle('kg-changed',patch[id]?.fields?.[cols[j][0]]!==undefined);status();
 };
 body.oninput=e=>{if(e.target.hasAttribute('data-col')){find('[data-do=save]').disabled=false;view.dataset.kgmDirty='true';}};
 body.onpaste=e=>{
  const t=e.target,txt=e.clipboardData?.getData('text/plain')||'';
  if(!t.hasAttribute('data-col')||!/[\n\r\t]/.test(txt))return;
  e.preventDefault();const rows=txt.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(s=>s.split('\t'));
  const list=visible(),start=list.indexOf(t.closest('tr').dataset.id),j=+t.dataset.col;
  if(rows.length>500||rows.some((a,i)=>a.length+j>cols.length||!list[start+i]||!editable(list[start+i])||a.length!==rows[0].length))return info('범위를 벗어나거나 잠긴 행이 포함되어 붙여넣지 않았습니다.');
  if(!confirm(rows.length+'행 × '+rows[0].length+'열을 표시된 순서로 붙여넣을까요? 빈칸은 기존 값을 지웁니다.'))return;
  record();rows.forEach((a,i)=>a.forEach((v,c)=>edit(list[start+i],j+c,v)));draw();
 };
 body.ondragstart=e=>{drag=e.target.closest('tr')?.dataset.id;e.dataTransfer.setData('text/plain',drag);};
 body.ondragover=e=>{if(drag)e.preventDefault();};
 body.ondragend=()=>{drag='';};
 body.ondrop=e=>{
  if(!drag)return;e.preventDefault();const dest=e.target.closest('tr')?.dataset.id;
  if(find('[data-query]').value)return info('순서를 이동하려면 검색을 지우세요.');
  if(dest&&drag!==dest){record();const to=ids.indexOf(dest);ids.splice(ids.indexOf(drag),1);ids.splice(to,0,drag);draw();}drag='';
 };
 function revert(from,to){
  if(!from.length)return;to.push(state());({ids,patch}=from.pop());draw();
 }
 dialog.onkeydown=e=>{
  if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())&&!e.target.matches('[data-query],[data-reason]')){
   e.preventDefault();e.target.blur();if(e.shiftKey||e.key.toLowerCase()==='y')revert(redo,undo);else revert(undo,redo);
  }else if(e.key==='Enter'&&e.target.hasAttribute('data-col')){
   e.preventDefault();const t=e.target;t.blur();t.closest('tr').nextElementSibling?.querySelector('[data-col="'+t.dataset.col+'"]')?.focus();
  }
 };
 dialog.onclick=async e=>{
  const key=e.target.dataset.do,restore=e.target.dataset.restore;
  if(saving)return;
  if(restore){record();if(patch[restore])delete patch[restore];else patch[restore]={id:restore,revision:removed.get(restore).revision,op:'restore'};draw();return;}
  if(!key)return;
  if(key==='close')return close();
  if(key==='undo')return revert(undo,redo);
  if(key==='redo')return revert(redo,undo);
  if(key==='save'){
   const changes=Object.values(patch),reason=find('[data-reason]').value.trim();
   if(!reason||changes.length>500)return info('변경 사유를 입력하고 한 번에 500건 이하로 저장하세요.');
   if(changes.some(x=>x.fields?.destination===''))return info('세부 도착지는 비울 수 없습니다.');
   const summary=['edit','cancel','resume','remove','restore'].map((op,i)=>['수정','취소','취소 해제','삭제','복원'][i]+' '+changes.filter(x=>x.op===op).length+'건').join(' · ');
   if(!confirm(summary+(sorted()?' · 순서 변경':'')+'\n배차 원장에 저장할까요?'))return;
   const payload={p_day:day,p_changes:changes,p_sort:sorted()?ids:null,p_rev:data.layoutVersion||0,p_reason:reason};
   const hash=JSON.stringify(payload);if(previous?.hash!==hash)previous={hash,req:crypto.randomUUID()};
   saving=true;dialog.inert=true;info('변경 사항을 저장하고 있습니다…');
   try{await save({...payload,p_request:previous.req});view.dataset.kgmDirty='false';dialog.close();dialog.remove();await reload();}
   catch(err){info(err.message+' · 편집 내용은 이 창에 유지됩니다.');}finally{saving=false;dialog.inert=false;}
   return;
  }
  if(!checks.size)return info('왼쪽 체크박스에서 행을 먼저 선택하세요.');
  if(key==='up'||key==='down'){
   if(find('[data-query]').value)return info('순서를 이동하려면 검색을 지우세요.');
   record();const next=key==='up'?ids:ids.reverse();
   for(let i=1;i<next.length;i++)if(checks.has(next[i])&&!checks.has(next[i-1]))[next[i],next[i-1]]=[next[i-1],next[i]];
   ids=key==='up'?next:next.reverse();
  }else{
   if([...checks].some(id=>locked(base.get(id))||!!patch[id]||(key==='resume')!==(base.get(id).status==='cancelled')&&key!=='remove'))return info('운송 상태 또는 아직 저장하지 않은 변경이 있습니다. 선택한 행을 확인하세요.');
   record();for(const id of checks)patch[id]={id,revision:base.get(id).revision,op:key};checks.clear();
  }
  draw();
 };
 draw();dialog.showModal();
}

