import {matchMany} from '../../core/multi-search.js';
import {openModal,esc} from '../../core/utils.js';
import {state,reloadStores} from '../../core/data.js';
import {canManageEquipment} from '../../core/equipment-service-store.js';
import {directoryThumbnails} from '../directory-thumbnails.js';
import {directoryPhotoUrl} from '../../core/directory-photo.js';
import {supabaseMode} from '../../core/supabase-session.js';
import {confirmSupabaseSaved,ensureWorkspaceStores} from '../../core/supabase-cloud.js';
import {OPERATIONS} from '../../core/operation-profile.js';
import {norm,reviewDirectory,commitDirectory,updateDirectoryTeam} from '../../core/fleet-directory.js';
import {readDirectoryBook} from '../../core/fleet-directory-workbook.js';

function openImport(after){
 let source,review,busy=false;
 const {el}=openModal({title:'카캐리어 차량별 현황 엑셀 반영',size:'wide',canDismiss:()=>!busy,
  body:'<label class="field">기사·차량 사진이 포함된 현황 파일<input type="file" accept=".xls,.xlsx" class="input"></label><p>XLS · XLSX 최대 110MB. 기사명과 전체 차량번호로 사진 및 상세 정보를 대조합니다. 중복 없는 신규 기사·장비는 등록하며 기존 계정, 승무 변경, 명단에 빠진 자료는 그대로 유지합니다.</p><p role="status"></p><div data-review></div>',
  foot:'<button class="btn btn-ghost" data-close>닫기</button><button class="btn btn-primary" data-apply disabled>일치 자료 및 신규 등록</button>'});
 const input=el.querySelector('input'),button=el.querySelector('[data-apply]'),report=el.querySelector('[data-review]'),status=t=>el.querySelector('[role=status]').textContent=t;
 function preview(){
  review=reviewDirectory(source.rows,state.drivers,state.equipment);
  const details=(title,lines)=>lines.length?'<details><summary>'+title+' '+lines.length+'건</summary><ul>'+lines.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></details>':'';
  report.innerHTML='<p><b>조직도 기준일 '+esc(source.rows[0].asOf)+'</b>　신규 기사 '+review.changes.filter(c=>c.fresh&&c.store==='drivers').length+'명 · 신규 장비 '+review.changes.filter(c=>c.fresh&&c.store==='equipment').length+'대</p>'+details('신규 등록 대상',review.added)+details('승무·명부 확인',review.held)+details('기존 값·사진 확인',review.warnings);
  status('원본 '+source.rows.length+'대 · 현재 승무 일치 '+review.matched+'대 · 보류 '+review.held.length+'대 · 변경 기사 '+review.changes.filter(c=>c.store==='drivers').length+'명 / 차량 '+review.changes.filter(c=>c.store==='equipment').length+'대 · 사진 '+review.changes.filter(c=>c.photo).length+'장');
  if(review.added.length)report.querySelector('details').open=true;
  button.disabled=!review.changes.length;
 }
 input.onchange=async()=>{busy=true;button.disabled=true;input.disabled=true;report.innerHTML='';
  try{status('서버 저장 상태 확인 중…');if(supabaseMode())await confirmSupabaseSaved();status('현황 시트와 사진 대조 중…');source=await readDirectoryBook(input.files[0]);await reloadStores(['drivers','equipment']);preview();}
  catch(e){status(e.message);}finally{busy=false;input.disabled=false;}
 };
 button.onclick=async()=>{if(busy)return;busy=true;button.disabled=true;input.disabled=true;
  try{if(review.added.length&&!confirm('표시된 신규 대상도 원장에 등록합니다. 기사 앱 계정은 발급하지 않습니다. 계속할까요?')){button.disabled=false;return;}await confirmSupabaseSaved();await commitDirectory(source,review,status);
   const result=reviewDirectory(source.rows,state.drivers,state.equipment);
   if(result.changes.length)throw Error('저장 후 차이가 있습니다. 파일을 다시 대조하세요.');
   status('서버 저장 확인 완료 · 일치 '+result.matched+'대 · 재대조 변경 0건 · 보류 '+result.held.length+'대');after();
  }catch(e){status(e.message+' · 서버 저장이 대기 중이면 창을 닫고 관제 상단의 ‘저장 다시 확인’을 누르세요. 연결 정상 표시 후 엑셀을 다시 대조하세요.');}
  finally{input.disabled=false;busy=false;}
 };
}
export async function openFleetDirectory(){
 if(!canManageEquipment())throw Error('관리자 권한이 필요합니다.');
 if(supabaseMode())await ensureWorkspaceStores(['drivers','equipment']);
 await reloadStores(['drivers','equipment']);
 let thumbnails;
 const {el}=openModal({onClose:()=>thumbnails?.close(),title:'기사·차량 통합 검색 및 조직도',size:'wide',body:'<div class="toolbar"><input class="input" type="search" aria-label="기사·차량 통합 검색" placeholder="기사명, 차량번호, 부서, 팀 검색"><button class="btn btn-ghost" type="button" data-mode>조직도 보기</button><button class="btn btn-primary" type="button" data-upload>차량별 현황 엑셀 반영</button></div><p data-total role="status"></p><div data-list></div>',foot:'<button class="btn btn-ghost" data-close>닫기</button>'});
 const input=el.querySelector('input'),list=el.querySelector('[data-list]'),mode=el.querySelector('[data-mode]');let chart=false,rows=[];
 thumbnails=directoryThumbnails(list);
 const dept=d=>OPERATIONS[d?.operationProfile?.primary]||'부서 미지정';
 const team=d=>d?.operationProfile?.team||'팀 미지정';
 function render(){
  const links=new Map(),unlinked=[];
  for(const eq of state.equipment){
   const candidates=eq.driverId?state.drivers.filter(d=>d.id===eq.driverId):state.drivers.filter(d=>d.vehicleNo&&norm(d.vehicleNo)===norm(eq.plateNo)&&(!eq.driverName||norm(eq.driverName)===norm(d.name)));
   if(candidates.length===1){const id=candidates[0].id;links.set(id,[...(links.get(id)||[]),eq]);}else unlinked.push({eq});
  }
  rows=state.drivers.flatMap(d=>(links.get(d.id)||[null]).map(eq=>({d,eq}))).concat(unlinked)
   .filter(({d,eq})=>matchMany([d?.name,eq?.plateNo,d?.vehicleNo,dept(d),team(d)].map(x=>norm(x)).join(' '), input.value))
   .sort((a,b)=>(a.d?.name||'힣').localeCompare(b.d?.name||'힣','ko')||String(a.eq?.plateNo||'').localeCompare(b.eq?.plateNo||''));
  const groups=new Map();
  rows.forEach(({d,eq},i)=>{
   const label=chart?(d?dept(d)+' › '+team(d):'기사 미연결 차량'):'검색 결과';
   if(!groups.has(label))groups.set(label,[]);
   const previews=chart?[[d,'기사 사진'],[eq,'차량 사진']].filter(([r])=>r?.directoryCard?.photoPath).map(([r,label])=>'<img alt="'+label+'" loading="lazy" width="42" height="42" data-ui-layout="layout-object-fit-contain-ecac89" data-directory-thumb="'+esc(r.directoryCard.photoPath)+'">').join(''):'';
   groups.get(label).push('<button class="btn btn-ghost" type="button" data-card="'+i+'" data-ui-layout="layout-justify-content-flex-start-184a68">'+previews+esc([d?.name||'기사 미연결',eq?.plateNo||'차량 미연결'].join(' · '))+'</button>');
  });
  el.querySelector('[data-total]').textContent='기사 '+new Set(rows.flatMap(r=>r.d?[r.d.id]:[])).size+'명 · 차량 '+new Set(rows.flatMap(r=>r.eq?[r.eq.id]:[])).size+'대';
  list.innerHTML=[...groups].sort(([a],[b])=>a.localeCompare(b,'ko')).map(([g,items])=>'<section><h3>'+esc(g)+'</h3><div data-ui-layout="layout-display-grid-9530b4">'+items.join('')+'</div></section>').join('')||'<p>검색 결과가 없습니다.</p>';
  thumbnails.refresh();
 }
 function card({d,eq}){
  const photo=(row,label)=>'<div><b>'+label+'</b><div data-photo="'+label+'">'+(row?.directoryCard?.photoPath?'불러오는 중…':'등록 사진 없음')+'</div></div>';
  const {el:detail}=openModal({title:[d?.name||'기사 미연결',eq?.plateNo||'차량 미연결'].join(' · '),size:'wide',
   body:'<div class="form-grid">'+photo(d,'기사 사진')+photo(eq,'차량 사진')+'</div><p>장비 '+esc([eq?.directoryCard?.category||eq?.structure,eq?.model,eq?.directoryCard?.model&&eq.directoryCard.model!==eq?.model?'조직도 모델 '+eq.directoryCard.model:'',eq?.manufacturedAt].filter(Boolean).join(' · ')||'미등록')+'</p><p>연락처 '+esc(d?.phone||'미등록')+' · 최초계약 '+esc(d?.joinedAt||'미등록')+' · 계약 변경 '+esc(d?.directoryCard?.contractChangedAt||'미등록')+'</p>'+(d?'<div class="form-grid"><label class="field">주력 부서<select class="select"><option value="">미지정</option>'+Object.entries(OPERATIONS).map(([k,v])=>'<option value="'+k+'" '+(d.operationProfile?.primary===k?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label><label class="field">팀<input class="input" maxlength="60" value="'+esc(d.operationProfile?.team||'')+'"></label></div>':'')+'<p role="status"></p>',
   foot:'<button class="btn btn-ghost" data-close>닫기</button>'+(d?'<button class="btn btn-primary" data-save>조직도에 반영</button>':'')});
  for(const [record,label] of [[d,'기사 사진'],[eq,'차량 사진']]){
   const path=record?.directoryCard?.photoPath;if(!path)continue;
   const box=detail.querySelector('[data-photo="'+label+'"]');
   directoryPhotoUrl(path).then(url=>{const img=new Image();img.alt=label;img.classList.add('layout-max-width-100--116555');img.onerror=()=>box.textContent='사진을 다시 조회하세요.';img.src=url;box.replaceChildren(img);}).catch(()=>box.textContent='사진 조회 권한과 연결을 확인하세요.');
  }
  const save=detail.querySelector('[data-save]');if(save)save.onclick=async()=>{
   save.disabled=true;const status=detail.querySelector('[role=status]');
   try{await updateDirectoryTeam(d,detail.querySelector('select').value,detail.querySelector('input').value.trim());d=state.drivers.find(x=>x.id===d.id);render();status.textContent='조직도 반영 완료';}catch(e){status.textContent=e.message;}finally{save.disabled=false;}
  };
 }
 input.oninput=render;mode.onclick=()=>{chart=!chart;mode.textContent=chart?'목록 보기':'조직도 보기';render();};
 list.onclick=event=>{const button=event.target.closest('[data-card]');if(button)card(rows[Number(button.dataset.card)]);};
 el.querySelector('[data-upload]').onclick=()=>openImport(render);render();
}
