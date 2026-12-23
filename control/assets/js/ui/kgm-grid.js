import {legLabel,pathText,isSplit,routeTools,orderMatch} from './kgm-routes.js';

import {locateBar,mountLocate,matchKgmOrder} from './kgm-locate.js';
import {sortButton,sortIndicator,orderBands,bandClass,bandLabel,releaseCell} from './kgm-display.js';
import {gridControls,installViews,bindKgmScroll} from './kgm-views.js';
import {zoneStrip} from './kgm-capacity.js';
import {freeOrder,orderZone} from '../core/kgm-capacity.js';
import {actualStage} from '../core/kgm-planner.js';
import {zoneLabel,moveRows,ordered,placement,destinationSequence} from '../core/kgm-planner.js';
import {esc} from '../core/utils.js';
import {KGM_STATUS} from '../core/kgm-model.js';
const cols=[['releaseTime','출고일시'],['customer','매출처'],['customerName','고객명'],['salesOffice','영업소'],['destination','세부 도착지'],['region','코드'],['note','비고'],['spec','스팩'],['color','컬러'],['dispatchMemo','특이사항']];
const locked=r=>!!r.source?.carriedTo||!!r.trip||['transit','completed'].includes(r.status);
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
export function openKgmGrid(view,data,day,save,reload,options={}){
 const base=new Map(data.orders.map(o=>[o.id,o])),removed=new Map((data.removed||[]).map(r=>[r.id,r]));
 const bands=orderBands(data);
 let sortKey=options.position?.order??options.order??'destination',sortDesc=options.position?.descending??options.descending??false,matched=[];
 const initial=[...base.keys()],checks=new Set(options.selection||[]),undo=[],redo=[];
 // Opening a sorted view must not change the saved order on a field-only save.
 const baseline=sortKey?ordered(initial,id=>base.get(id),sortKey,data.planning,sortDesc):initial;
 const stops=new Map(data.orders.filter(destinationSequence).map(r=>[r.destination.trim(),r.stop]));
 let ids=baseline.slice(),patch={},drag=null,cut=[],anchor='',target='',saving=false,previous=null;
 const dialog=document.createElement('dialog');
 dialog.className='kgm-workspace kgm-dialog kg-grid';
 dialog.innerHTML=`<header><div><b>배차표 편집 · ${esc(day)}</b><p>${options.capacity?'1회전 가용 기준 · ':''}순번 드래그 또는 Ctrl+X, Ctrl+V로 이동 · Shift로 구간 선택</p></div>
 <div class="kg-buttons"><button type="button" class="btn btn-sm" data-do="focus-table" aria-pressed="false">표 넓게</button><button class="btn btn-sm" data-do="group">기사 매칭</button>
 ${options.capacity?'<button class="btn btn-primary" data-do="capacity">CAPA 묶음 편성</button>':''}
 <button class="btn" data-do="close">닫기</button></div></header>
 ${options.capacity?zoneStrip(data,1,true):''}
 ${gridControls(cols)}
 ${options.route?routeTools():""}
 ${options.locate?locateBar:''}
 <div class="kg-aux"><strong data-num></strong>
 <button class="btn btn-sm" data-do="cancel">배차 취소</button><button class="btn btn-sm" data-do="resume" title="저장 전 취소는 되돌리고, 이미 취소된 건은 사유 입력 후 미배차로 저장합니다">취소 해제</button><span data-resume-info role="status" hidden></span>
 <button class="btn btn-sm" data-do="remove">삭제</button>
 <details><summary>삭제 이력 · ${removed.size}건</summary><div data-removed></div></details></div>
 <div class="kg-scroll" tabindex="0" aria-label="배차표 가로·세로 스크롤"><table><thead><tr><th><input type="checkbox" data-all-rows aria-label="검색 결과 전체 선택"></th><th>${sortButton('index','순번')}</th><th>${sortButton('driver','배차 · 기사 / TP')}</th><th>${sortButton('model','차종 · 차대번호')}</th>${options.work?'<th scope="col" class="kr-work">출고 작업 · 현재 단계</th>':''}${options.locate?'<th class="kg-found-cell">인도완료 <span data-located-count></span></th>':''}${cols.map(([k,name],i)=>'<th data-column-head="'+i+'">'+sortButton(k==='region'?'code':k,name)+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <footer><p role="status"></p><div class="kgm-actions"><input class="input" maxlength="500" data-reason placeholder="변경 사유 (필수)" aria-label="변경 사유"><button type="button" class="btn btn-primary" data-do="save">변경 확인 후 저장</button></div></footer>`;
 view.append(dialog);
 const find=s=>dialog.querySelector(s),info=m=>find('footer [role=status]').textContent=m;
 let locate;
 const layout=installViews(dialog,cols,draw);
 bindKgmScroll(find('.kg-scroll'),find('.kg-aux'));
 find('.kg-sortline').insertAdjacentHTML('beforeend','<span class="kg-sort-help">정렬 범위 · 선택 → 필터 결과 → 전체</span>');
 find('[data-do=pick-free]').textContent='미편성 선택';
 find('[data-do=invert]').textContent='선택 반전';
 find('[data-do=release]').textContent='전체 선택 해제';
 find('[data-do=sort]').title='체크한 행이 있으면 선택 행끼리, 없으면 필터에 맞는 전체 행을 정렬합니다.';
 function syncSort(){
  find('[data-sort]').value=sortKey||'index';
  find('[data-direction]').value=sortDesc?'desc':'asc';
  sortIndicator(dialog,sortKey,sortDesc);
 }
 const sorted=()=>ids.some((id,i)=>id!==baseline[i])&&ids.some((id,i)=>id!==initial[i]);
 const dirty=()=>sorted()||!!Object.keys(patch).length;
 const state=()=>({ids:[...ids],patch:structuredClone(patch),sortKey,sortDesc});
 const record=()=>{undo.push(state());if(undo.length>60)undo.shift();redo.length=0;};
 const value=(id,k)=>String(patch[id]?.fields?.[k]??base.get(id)?.[k]??'');
 const zoneField=find('[data-zone-filter]'),stateField=find('[data-order-filter]'),search=find('[data-query]');
 const filtered=()=>!!(search.value.trim()||zoneField.value||stateField.value);
 const editable=id=>!locked(base.get(id))&&base.get(id).status!=='cancelled'&&(!patch[id]||patch[id].op==='edit');
 const rowFor=id=>{
  const row={...base.get(id),...patch[id]?.fields};
  if(patch[id]?.fields?.destination!==undefined)row.stop=stops.get(row.destination.trim());
  return row;
 };
 function locationBadge(row){
  const loc=placement(row,data.planning),seq=destinationSequence(row);
  const label=zoneLabel(loc.zone)+' · '+(seq?'도착지 '+seq+'번':data.fallback?'순번 조회 실패':'순번 미확인')+(loc.conflict?' · 코드 확인':'');
  return '<small class="kgm-geo'+(loc.conflict?' kg-code-conflict':'')+'" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+(seq?'#'+seq:data.fallback?'조회 실패':'순번 미확인')+'</small>';
 }
 const free=id=>freeOrder(base.get(id))&&editable(id);
 const visible=()=>ids.filter(id=>{
  const r=rowFor(id),st=stateField.value;
  if(zoneField.value&&orderZone(r,data.planning)!==zoneField.value)return false;
  if(st&&(st==='free'?!free(id):st==='draft'?!r.draft:actualStage(r)!==st))return false;
  return !search.value||(orderMatch(r,search.value)??matchKgmOrder(r,[r.model,r.chassis,r.origin,legLabel(r),r.assignment?.driverName,r.assignment?.vehicleNo,r.sourceDriver,r.sourceTp,r.assignment?.tp,r.releaseDate,...cols.map(([k])=>r[k])],search.value));
 });
 const shown=()=>matched;
 function highlight(){
  const rows=find('tbody').querySelectorAll('tr'),cutSet=new Set(cut);
  let count=0;
  for(const r of rows){
   const key=r.dataset.id,on=checks.has(key);
   r.classList.toggle('kgm-picked',on);r.classList.toggle('kgm-cut',cutSet.has(key));r.classList.toggle('kgm-target',key===target);
   r.querySelector('input[type=checkbox]').checked=on;if(on)count++;
  }
  const all=find('[data-all-rows]');all.checked=count>0&&count===rows.length;all.indeterminate=count>0&&count<rows.length;
 }
 function status(){
  if(options.route){
   const msg=find('[data-route-help]'),r=checks.size===1?base.get([...checks][0]):null;
   msg.textContent=dirty()?'변경 사항을 저장한 뒤 구간을 설정하세요.':r?[r.model,r.chassis,r.destination].filter(Boolean).join(' · '):'운송 유형을 누르면 차량을 선택할 수 있습니다.';
   msg.classList.remove('kv-alert');
  }
  const outside=checks.size-matched.filter(id=>checks.has(id)).length;
  find('[data-num]').textContent='전체 '+ids.length+'건 · '+(filtered()?'검색 '+matched.length+'건 · ':'')+'선택 '+checks.size+'건'+(outside?' (필터 밖 '+outside+'건)':'');
  dialog.querySelectorAll('[data-filter-card]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filterCard===zoneField.value)));
  if(options.capacity)find('[data-do=capacity]').textContent=(dirty()?'저장 후 ':'')+'CAPA 묶음 편성';
  find('[data-do=paste]').disabled=!cut.length||!target;
  for(const k of ['cut','up','down'])find('[data-do='+k+']').disabled=!checks.size;
  find('[data-do=end]').disabled=!cut.length&&!checks.size;
  find('[data-do=group]').hidden=!options.group;
  find('[data-do=group]').textContent=(dirty()?'저장 후 기사 매칭':'기사 매칭')+(checks.size?' · '+checks.size+'대':'');
  view.dataset.kgmDirty=String(dirty());
  const cancelling=Object.values(patch).filter(p=>p.op==='cancel').length;
  const resuming=Object.values(patch).filter(p=>p.op==='resume').length;
  const note=find('[data-resume-info]');
  note.hidden=!resuming&&!cancelling;note.dataset.mode=cancelling?'cancel':'resume';
  note.textContent=[cancelling?'취소 예정 '+cancelling+'건':'',resuming?'해제 예정 '+resuming+'건':'',cancelling||resuming?'사유 입력 후 저장':''].filter(Boolean).join(' · ');
  find('[data-do=save]').textContent=resuming&&!cancelling?'취소 해제 포함 저장':cancelling&&!resuming?'배차 취소 포함 저장':'변경 확인 후 저장';
  find('[data-do=save]').disabled=!dirty()||saving;
  find('[data-do=undo]').disabled=!undo.length;find('[data-do=redo]').disabled=!redo.length;
  info((cut.length?'잘라낸 '+cut.length+'행 · 붙일 위치의 순번 선택 · ':'')+'선택 '+checks.size+'건 · 변경 '+Object.keys(patch).length+'건'+(sorted()?' · 순서 변경':'')+' · 삭제 복원 및 취소 해제 시 미배차로 돌아갑니다.');
 }
 function draw(follow=''){
  matched=visible();
  const index=new Map(ids.map((id,i)=>[id,i+1]));
  find('tbody').innerHTML=matched.map(id=>{
   const r=base.get(id),op=patch[id]?.op,can=editable(id),stage=({cancel:'취소 예정',resume:'해제 예정',remove:'삭제 예정'})[op]||KGM_STATUS[actualStage(r)]||'';
   const status=op?stage:r.source?.carriedTo?'이월 → '+r.source.carriedTo:r.draft?'편성 대기':stage;
   const shortStatus=status==='취소'?'취소됨':status==='배차 확정'?'확정':status==='배송 완료'?'완료':status;
   const driver=r.assignment?.driverName||r.sourceDriver,tp=r.assignment?.tp||r.sourceTp;
   const trip=r.turn?Number(r.turn)+'회전':'';
   const crew=[driver,tp].filter(Boolean).join(' / ');
   const full=[status,trip,crew].filter(Boolean).join(' · ');
   const cells=layout.order().map(j=>{
    const [k,name]=cols[j];
    const label=index.get(id)+'행 '+name;
    const display=value(id,k).replace(/[\r\n]+/g,' ');
    const attrs=k==='dispatchMemo'?' maxlength="200" autocomplete="off" placeholder="용품 등"':'';
   const input='<input'+attrs+' data-col="'+j+'" aria-label="'+label+'" value="'+esc(display)+'" '+((can&&!(isSplit(r)&&['destination','region'].includes(k)))?'':'readonly')+' class="'+(patch[id]?.fields?.[k]!==undefined?'kg-changed':'')+'">';
    const content=k==='destination'?'<div class="kg-stop-line">'+locationBadge(rowFor(id))+input+'</div>':input;
    return '<td data-cell="'+j+'" '+(layout.hidden(j)?'hidden ':'')+(k==='releaseTime'?releaseCell(r,day,true):'>')+content+'</td>';
   });
   const mode=op==='resume'?'resume':op==='cancel'?'cancel':r.status==='cancelled'?'cancelled':'';
   return '<tr data-kstate="'+mode+'" data-id="'+esc(id)+'" class="'+bandClass(bands.get(id))+(op?' kg-touched':'')+'">'+
    '<td><input type="checkbox" aria-label="'+index.get(id)+'행 선택" '+(checks.has(id)?'checked':'')+'></td>'+
    '<td draggable="true" tabindex="0" data-handle title="드래그 또는 붙여넣을 행 지정">'+(r.orderNo?'<b class="kv-number">'+esc(r.orderNo)+'</b>':index.get(id))+'</td>'+
    '<td title="'+esc(full)+'"><div class="kg-crew-line">'+bandLabel(bands.get(id))+'<span class="kg-stage">'+esc(shortStatus)+'</span><b>'+esc(driver||'')+'</b><span class="kg-tp">'+esc(tp||'')+'</span><small>'+esc(trip)+'</small></div></td>'+
    '<td title="'+esc([r.model,r.chassis].join(' · '))+'"><div class="kg-car-line"><span class="kg-model">'+esc(r.model)+'</span><b>'+esc(r.chassis)+'</b></div>'+(r.routeKind?'<small class="kroute-info" title="'+esc(pathText(r))+'">'+esc(legLabel(r)+' · '+r.origin+' 출발')+'</small>'+(options.route&&['reverse','special'].includes(r.routeKind)&&r.status==='pending'&&!r.draft&&!r.assignment&&!r.resourceId&&!r.trip&&!r.source?.carriedTo?'<button class="kx-edit" type="button" data-route="amend">경로 수정</button>':''):'')+'</td>'+
    (options.work?'<td class="kr-work">'+options.work(id,r)+'</td>':'')+
    (options.locate?'<td class="kg-found-cell"></td>':'')+cells.join('')+'</tr>';
  }).join('');
  find('[data-removed]').innerHTML=[...removed.values()].map(r=>'<div>'+esc([r.model,r.chassis,r.destination].join(' · '))+' <button type="button" class="btn btn-sm" data-restore="'+esc(r.id)+'">'+(patch[r.id]?'복원 취소':'복원')+'</button></div>').join('');
  locate?.paint();highlight();status();
  if(follow&&matched.includes(follow))find('tbody').rows[matched.indexOf(follow)]?.scrollIntoView({block:'nearest'});
 }
 function edit(id,j,v){
  const key=cols[j][0];const fields={...patch[id]?.fields,[key]:v.trim()};
  if(fields[key]===String(base.get(id)[key]??''))delete fields[key];
  if(Object.keys(fields).length)patch[id]={id,revision:base.get(id).revision,op:'edit',fields};else delete patch[id];
 }
 function close(){if(locate?.busy())return info('인도 결과 저장 중입니다.');if(saving||dirty()&&!confirm('저장하지 않은 변경을 모두 버릴까요?'))return;view.dataset.kgmDirty='false';dialog.close();dialog.remove();}
 dialog.oncancel=e=>{e.preventDefault();close();};
 function reset(){checks.clear();cut=[];anchor='';target='';drag=null;}
 function filterChanged(){reset();extend=false;draw();find('.kg-scroll').scrollTop=0;}
 search.oninput=filterChanged;zoneField.onchange=stateField.onchange=filterChanged;
 dialog.querySelectorAll('[data-filter-card]').forEach(b=>{
  if(b.dataset.filterCard==='미지정'){b.disabled=true;return;}
  b.onclick=()=>{zoneField.value=zoneField.value===b.dataset.filterCard?'':b.dataset.filterCard;filterChanged();};
 });
 function selectMatches(test){
  anchor='';cut=[];target='';extend=false;
  for(const id of shown())test(id)?checks.add(id):checks.delete(id);
  highlight();status();
 }
 find('[data-all-rows]').onchange=e=>selectMatches(()=>e.target.checked);
 function rowCut(){
  if(filtered())return info('이동 전 검색과 필터를 지우고 전체 순서를 확인하세요.');
  if(!checks.size)return info('왼쪽에서 옮길 행을 체크하세요.');
  cut=ids.filter(id=>checks.has(id));target='';highlight();status();
 }
 function place(group,to,after=false){
  if(filtered())return info('순서 이동은 검색을 지운 뒤 사용할 수 있습니다.');
  if(!group?.length||to&&group.includes(to))return info('선택 외의 행을 지정하세요.');
  const next=moveRows(ids,group,to,after);
  if(next.some((x,i)=>ids[i]!==x)){record();ids=next;sortKey='';sortIndicator(dialog,'');}
  reset();group.forEach(id=>checks.add(id));draw(group[0]);
  find('tbody tr.kgm-picked')?.scrollIntoView({block:'nearest'});
 }
 function mark(id){target=id;highlight();status();}
 let extend=false;
 const body0=find('tbody');
 body0.onclick=e=>{
   const td=e.target.closest('[data-handle]');
   if(td){mark(td.closest('tr').dataset.id);td.focus();return;}
   if(e.target.type==='checkbox')extend=e.shiftKey;
 };
 const body=find('tbody');
 body.onchange=e=>{
  const t=e.target,id=t.closest('tr').dataset.id;
  if(t.type==='checkbox'){
   const list=shown(),a=list.indexOf(anchor),b=list.indexOf(id);
   for(const k of (extend&&a>=0?list.slice(Math.min(a,b),Math.max(a,b)+1):[id]))t.checked?checks.add(k):checks.delete(k);
   extend=false;anchor=id;cut=[];target='';highlight();status();return;
  }
  if(!editable(id))return;
  const j=+t.dataset.col;record();edit(id,j,t.value);t.value=value(id,cols[j][0]);
  if(['region','destination'].includes(cols[j][0])){
   t.closest('tr').querySelector('.kgm-geo').outerHTML=locationBadge(rowFor(id));
  }
  t.classList.toggle('kg-changed',patch[id]?.fields?.[cols[j][0]]!==undefined);status();
 };
 body.onmouseover=e=>{
  const field=e.target;
  if(field.matches('input[data-col]'))field.title=field.scrollWidth>field.clientWidth?field.value:'';
 };
 body.oninput=e=>{if(e.target.hasAttribute('data-col')){e.target.title=e.target.value;find('[data-do=save]').disabled=false;view.dataset.kgmDirty='true';}};
 body.onpaste=e=>{
  const t=e.target,txt=e.clipboardData?.getData('text/plain')||'';
  if(!t.hasAttribute('data-col')||!/[\n\r\t]/.test(txt))return;
  e.preventDefault();const rows=txt.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(s=>s.split('\t'));
  const list=matched,columns=layout.columns(),start=list.indexOf(t.closest('tr').dataset.id),j=columns.indexOf(+t.dataset.col);
  if(rows.some((a,i)=>isSplit(base.get(list[start+i])||{})&&a.some((v,c)=>['destination','region'].includes(cols[columns[j+c]]?.[0]))))return info('역탁송·특장작업은 차대번호 아래 경로 수정에서 변경하세요. 권역은 기타로 유지됩니다.');
  if(rows.some(a=>a.some((v,c)=>cols[columns[j+c]]?.[0]==='dispatchMemo'&&v.trim().length>200)))return info('특이사항은 200자 이내로 붙여넣으세요.');
  if(j<0||rows.length>500||rows.some((a,i)=>a.length+j>columns.length||!list[start+i]||!editable(list[start+i])||a.length!==rows[0].length))return info('범위를 벗어나거나 잠긴 행이 포함되어 붙여넣지 않았습니다.');
  if(!confirm(rows.length+'행 × '+rows[0].length+'열을 표시된 순서로 붙여넣을까요? 빈칸은 기존 값을 지웁니다.'))return;
  record();rows.forEach((a,i)=>a.forEach((v,c)=>edit(list[start+i],columns[j+c],v)));draw();
 };
 let over;
 const clearDrop=()=>{over?.classList.remove('kgm-before','kgm-after');over=null;};
 body.ondragstart=e=>{
  const handle=e.target.closest('[data-handle]');
  if(!handle)return;
  if(filtered()){e.preventDefault();info('이동 전 검색과 필터를 지우세요.');return;}
  const id=handle.closest('tr').dataset.id;
  drag=checks.has(id)?ids.filter(k=>checks.has(k)):[id];
  e.dataTransfer.setData('application/x-kgm-rows','move');e.dataTransfer.effectAllowed='move';
 };
 const below=(e,row)=>e.clientY>row.getBoundingClientRect().top+row.offsetHeight/2;
 body.ondragover=e=>{
  if(!drag)return;e.preventDefault();clearDrop();
  const tr=e.target.closest('tr');if(!tr||drag.includes(tr.dataset.id))return;
  over=tr;tr.classList.add(below(e,tr)?'kgm-after':'kgm-before');
 };
 body.ondragend=()=>{clearDrop();drag=null;};
 body.ondrop=e=>{
  if(!drag)return;e.preventDefault();clearDrop();
  const row=e.target.closest('tr'),group=drag;drag=null;
  if(row)place(group,row.dataset.id,below(e,row));
 };
 function revert(from,to){
  if(!from.length)return;to.push(state());({ids,patch,sortKey,sortDesc}=from.pop());reset();draw();syncSort();
 }
 dialog.onkeydown=e=>{
  if(e.key==='Escape'&&cut.length){e.preventDefault();cut=[];target='';highlight();status();return;}
  const handle=e.target.closest('[data-handle]');
  if(handle&&['Enter',' '].includes(e.key)){e.preventDefault();mark(handle.closest('tr').dataset.id);return;}
  if((e.ctrlKey||e.metaKey)&&!e.target.matches('[data-col],[data-reason],[data-query],select,textarea')){
   if(e.key.toLowerCase()==='x'&&checks.size){e.preventDefault();rowCut();return;}
   if(e.key.toLowerCase()==='v'&&cut.length){e.preventDefault();if(target)place(cut,target);else info('붙일 행의 순번을 먼저 클릭하세요.');return;}
  }
  if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())&&!e.target.matches('[data-query],[data-reason]')){
   e.preventDefault();e.target.blur();if(e.shiftKey||e.key.toLowerCase()==='y')revert(redo,undo);else revert(undo,redo);
  }else if(e.key==='Enter'&&e.target.hasAttribute('data-col')){
   e.preventDefault();const t=e.target,selector='[data-col="'+t.dataset.col+'"]';
   t.blur();
   let next=t.closest('tr').nextElementSibling;
   next?.querySelector(selector)?.focus();
  }
 };
 dialog.onclick=async e=>{
  const heading=e.target.closest('[data-kg-sort]')?.dataset.kgSort;
  const key=heading?'sort':e.target.dataset.do,restore=e.target.dataset.restore;
  if(saving)return;
  const kind=e.target.closest('[data-route]')?.dataset.route;
  if(kind||key==='state'){
   const warn=m=>{const line=find('[data-route-help]');line.textContent=m;line.classList.add('kv-alert');info(m)};
   if(locate?.busy())return warn('인도 결과 저장 후 다시 시도하세요.');
   if(dirty())return warn('저장 전 수정이 있습니다. 하단에서 저장하거나 되돌린 뒤 실행하세요.');
   const picked=kind==='amend'?[base.get(e.target.closest('tr').dataset.id)]:ids.filter(id=>checks.has(id)).map(id=>base.get(id));
   if(kind){
    if(picked.some(o=>!matched.includes(o.id)))return warn('필터 밖 선택이 있습니다. 전체 선택 해제 후 다시 선택하세요.');
    try{options.route(kind,picked,position())}catch(err){warn(err.message)}
    return;
   }
   const action=find('[data-edit-state]').value;
   if(!action||!picked.length)return warn('차량과 변경할 상태를 선택하세요.');
   if(picked.some(o=>!matched.includes(o.id)))return warn('필터 밖 선택을 해제하세요.');
   options.state(action,picked);return;
  }
  if(locate?.busy()&&['capacity','group','save','close'].includes(key))return info('인도 결과 저장 중입니다.');
  if(key==='focus-table'){
   const on=dialog.classList.toggle('kg-focus');
   e.target.setAttribute('aria-pressed',String(on));e.target.textContent=on?'도구 펼치기':'표 넓게';return;
  }
  if(restore){record();if(patch[restore])delete patch[restore];else patch[restore]={id:restore,revision:removed.get(restore).revision,op:'restore'};draw();return;}
  if(!key)return;
  if(key==='close')return close();
  if(key==='undo')return revert(undo,redo);
  if(key==='redo')return revert(redo,undo);
  if(key==='cut')return rowCut();
  if(key==='reset-filter'){zoneField.value=stateField.value=search.value='';filterChanged();return;}
  if(key==='pick-free'||key==='invert'){
   selectMatches(id=>key==='pick-free'?free(id):!checks.has(id));return;
  }
  if(['columns','show-columns','main-columns'].includes(key))return;
  if(key==='release'){reset();highlight();status();return;}
  if(key==='paste'&&target)return place(cut,target);
  if(key==='end')return place(cut.length?cut:[...checks],null);
  if(key==='sort'){
   if(heading){
    find('[data-sort]').value=heading;
    find('[data-direction]').value=heading===sortKey&&!sortDesc?'desc':'asc';
   }
   const mode=find('[data-sort]').value;
   if(['zone','code'].includes(mode)&&!data.planning?.regions)return info('지역 코드표를 불러오지 못했습니다. 서버 새로고침 후 다시 시도하세요.');
   const subset=checks.size?ids.filter(id=>checks.has(id)):visible(),set=new Set(subset);
   if(subset.length<2)return info('두 행 이상을 선택하거나 선택을 해제한 후 정렬하세요.');
   const desc=find('[data-direction]').value==='desc';
   const original=initial.filter(id=>set.has(id));
   const sortedIds=mode==='index'?(desc?original.reverse():original):ordered(subset,rowFor,mode,data.planning,desc);
   const missing=subset.filter(k=>mode==='destination'?!destinationSequence(rowFor(k)):!placement(rowFor(k),data.planning).sequence).length;
   let j=0;const next=ids.map(id=>set.has(id)?sortedIds[j++]:id);
   if(next.some((id,i)=>ids[i]!==id)){record();ids=next;}
   sortKey=mode;sortDesc=desc;
   cut=[];target='';draw();if(!checks.size)find('.kg-scroll').scrollTop=0;sortIndicator(dialog,sortKey,sortDesc);
   return info((checks.size?'선택 행끼리 ':filtered()?'표시 행끼리 ':'전체 ')+subset.length+'건 정렬 · 저장 전까지 실행 취소 가능'+(mode==='destination'?' · 순번 미확인 '+missing+'건은 뒤에 유지':mode==='code'?' · 코드 미확인 '+missing+'건은 뒤에 유지':''));
  }
  const toCapacity=key==='capacity'&&options.capacity,toGroup=key==='group'||!!toCapacity;
  const groupIds=checks.size?ids.filter(id=>checks.has(id)):toCapacity&&filtered()?visible():[];
  const nextScreen=toCapacity?options.capacity:options.group;
  if(toCapacity){
    if(!groupIds.length&&filtered())return info('현재 필터에 편성할 차량이 없습니다.');
    if(!dirty()){const pos=position();close();return nextScreen(groupIds,pos);}
  }else if(toGroup){
    if(!options.group||!groupIds.length){find('tbody input[type=checkbox]')?.focus();return info('기사 매칭할 차량을 왼쪽에서 선택하세요.');}
    if(groupIds.length>20)return info('한 번에 20대 이하로 나누어 매칭하세요.');
    if(groupIds.some(id=>!editable(id)||!['pending','assigned'].includes(base.get(id).status)))return info('미배차·배차 확정 행만 편성할 수 있습니다.');
    if(!dirty()){const pos=position();close();return options.group(groupIds,pos);}
  }
  if(key==='save'||toGroup){
   const changes=Object.values(patch),reason=find('[data-reason]').value.trim();
   if(changes.some(x=>(x.fields?.dispatchMemo?.length||0)>200))return info('특이사항은 200자 이내로 입력하세요.');
   if(!reason){find('[data-reason]').focus();return info('수정한 내용이 있습니다. 아래에 변경 사유를 입력해 먼저 저장하세요.');}
   if(changes.length>500)return info('한 번에 500건 이하로 저장하세요.');
   if(changes.some(x=>x.fields?.destination===''))return info('세부 도착지는 비울 수 없습니다.');
   const summary=['edit','cancel','resume','remove','restore'].map((op,i)=>['수정','취소','취소 해제','삭제','복원'][i]+' '+changes.filter(x=>x.op===op).length+'건').join(' · ');
   const warning=changes.some(x=>x.op==='resume')?'\n취소 해제 건은 미배차로 저장됩니다. 이전 기사 배정은 복원되지 않습니다.':'';
   const cancelling=changes.filter(x=>x.op==='cancel');
   const loss=cancelling.filter(x=>base.get(x.id)?.status==='assigned').length;
   const caution=loss?'\n배차 확정 '+loss+'건의 기사 배정이 해제됩니다.':'';
   if(!confirm(summary+warning+caution+(sorted()?' · 순서 변경':'')+(toCapacity?'\n변경 사항을 저장하고 CAPA 묶음을 확인할까요?':toGroup?'\n편집 내용을 저장하고 선택한 '+groupIds.length+'대의 기사 매칭을 열까요?':'\n배차 원장에 저장할까요?')))return;
   const payload={p_day:day,p_changes:changes,p_sort:sorted()?ids:null,p_rev:data.layoutVersion||0,p_reason:reason};
   const hash=JSON.stringify(payload);if(previous?.hash!==hash)previous={hash,req:crypto.randomUUID()};
   saving=true;dialog.inert=true;info('변경 사항을 저장하고 있습니다…');
   try{const pos=position();await save({...payload,p_request:previous.req});view.dataset.kgmDirty='false';dialog.close();dialog.remove();if(await reload()&&toGroup)await nextScreen(groupIds,pos);}
   catch(err){info(err.message+' · 편집 내용은 이 창에 유지됩니다.');}finally{saving=false;dialog.inert=false;}
   return;
  }
  if(key==='resume'){
   const note=find('[data-resume-info]');
   const explain=msg=>{note.hidden=false;note.textContent=msg;info(msg);};
   if(!checks.size){
    const candidates=ids.filter(id=>patch[id]?.op==='cancel'||base.get(id).status==='cancelled');
    if(!candidates.length)return explain('해제할 취소 건이 없습니다.');
    const first=visible().find(id=>candidates.includes(id));
    if(!first)return explain('검색·필터를 해제하고 취소 행을 체크하세요.');
    draw(first);
    const tr=[...body.rows].find(r=>r.dataset.id===first);
    tr?.querySelector('input[type=checkbox]')?.focus();
    return explain('취소 행 왼쪽을 체크한 뒤 취소 해제를 누르세요.');
   }
   const chosen=[...checks];
   const staged=chosen.filter(id=>patch[id]?.op==='cancel');
   const saved=chosen.filter(id=>!patch[id]&&base.get(id)?.status==='cancelled'&&!locked(base.get(id)));
   if(staged.length+saved.length!==chosen.length)return explain('취소 또는 취소 예정 행만 선택하세요. 진행 상태를 확인하세요.');
   if(locate?.busy())return explain('인도 저장 후 다시 시도하세요.');
   record();
   for(const id of staged)delete patch[id];
   for(const id of saved)patch[id]={id,revision:base.get(id).revision,op:'resume'};
   reset();draw(chosen[0]);
   if(saved.length){
    explain('해제 예정 '+saved.length+'건 · 사유 입력 후 미배차로 저장');
    find('[data-reason]').focus();
   }else explain('저장 전 취소 '+staged.length+'건을 되돌렸습니다.');
   return;
  }
  if(!checks.size)return info('왼쪽 체크박스에서 행을 먼저 선택하세요.');
  if(key==='cancel'&&checks.size>1&&!confirm('선택한 '+checks.size+'건을 취소 예정으로 표시할까요? 저장하면 기존 기사 배정이 해제됩니다.'))return;
  cut=[];target='';
  if(key==='up'||key==='down'){
   if(filtered())return info('순서를 이동하려면 검색과 필터를 지우세요.');
   record();const next=key==='up'?ids:ids.reverse();
   for(let i=1;i<next.length;i++)if(checks.has(next[i])&&!checks.has(next[i-1]))[next[i],next[i-1]]=[next[i-1],next[i]];
   ids=key==='up'?next:next.reverse();sortKey='';sortIndicator(dialog,'');
  }else{
   if([...checks].some(id=>locked(base.get(id))||!!patch[id]||(key==='resume')!==(base.get(id).status==='cancelled')&&key!=='remove'))return info('운송 상태 또는 아직 저장하지 않은 변경이 있습니다. 선택한 행을 확인하세요.');
   record();for(const id of checks)patch[id]={id,revision:base.get(id).revision,op:key};checks.clear();
  }
  const follow=['up','down'].includes(key)?shown().find(id=>checks.has(id)):null;
  draw(follow);
  if(key==='cancel')find('[data-reason]').focus();
  if(follow)find('tbody tr.kgm-picked')?.scrollIntoView({block:'nearest'});
 };
 function position(){
  const scroller=find('.kg-scroll');
  return {order:sorted()?'':sortKey,descending:sortDesc,selection:[...checks],zone:zoneField.value,stage:stateField.value,query:search.value,top:scroller.scrollTop,left:scroller.scrollLeft};
 }
 if(options.position){search.value=options.position.query;zoneField.value=options.position.zone||'';stateField.value=options.position.stage||'';}
 if(options.locate)locate=mountLocate(dialog,base,day,options.locate,id=>{
  if(!matched.includes(id)){
   search.value='';stateField.value='';zoneField.value='';draw();
  }
  const row=find('tbody').rows[matched.indexOf(id)];
  row?.classList.add('kg-locate-hit');
  row?.querySelector('.kg-found-cell')?.scrollIntoView({block:'center',inline:'center'});
 },id=>!patch[id]&&!saving);
 draw();syncSort();dialog.showModal();
 if(options.result){
  const box=find('[data-route-help]');box.classList.add('kv-ok');box.textContent=options.result;info(options.result);
 }
 if(options.position)find('.kg-scroll').scrollTo(options.position.left,options.position.top);
 else if(checks.size||options.startId){
  const i=checks.size?matched.findIndex(id=>checks.has(id)):matched.indexOf(options.startId);
  if(i>=0)body.rows[i]?.scrollIntoView({block:'center'});
 }
}
