import {openModal,esc,toast} from '../core/utils.js';
import {catalog} from './menu-catalog.js';
const menus=catalog.flatMap(g=>g.tasks.flatMap(t=>t.items));
const sensitive=new Set(['sale-rates','purchase-rates','sale-closing','purchase-closing','port-closing','settlement','forwarding-advances','forwarding-settlement']);
const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&b.every(k=>a.includes(k));
export function openStaffMenuRights({row,name,roleLabel,rpc}){
 let busy=false;
 openModal({title:'직원별 메뉴 권한',sub:name+' · '+roleLabel,size:'wide staff-rights',canDismiss:()=>!busy,
  body:'<div data-panel></div><p role="status" aria-live="polite" data-status></p>',
  foot:'<button type="button" class="btn" data-restore hidden>역할 기본값</button><button type="button" class="btn" data-cancel>닫기</button><button type="button" class="btn btn-primary" data-save disabled>권한 저장</button>',
  onMount(el,close){
   const find=s=>el.querySelector(s),panel=find('[data-panel]'),status=find('[data-status]'),save=find('[data-save]'),restore=find('[data-restore]');
   const request=p=>rpc('mm_staff_menu',{p:{id:row.id,...p}});
   function note(t,warn=false){status.textContent=t;status.classList.toggle('rights-warning',warn);}
   find('[data-cancel]').onclick=()=>{if(!busy)close();};
   async function load(){
    save.disabled=true;restore.hidden=true;panel.replaceChildren();note('현재 권한을 확인하고 있습니다.');
    try{
     const s=await request({action:'get'});
     if(!el.isConnected)return;
     if(s?.id!==row.id||s.role!==row.role||!s.version||!s.staffVersion||![s.eligible,s.blocked,s.assignable,s.extra].every(Array.isArray))throw Error();
     if(!s.active){note('중지된 계정입니다. 재개 후 권한을 변경하세요.');return;}
     const ids=menus.map(m=>m.id),base=new Set(s.eligible),extra=new Set(s.assignable);
     if([...base,...extra].some(id=>!ids.includes(id))||s.extra.some(id=>!extra.has(id))||s.blocked.some(id=>!base.has(id)))throw Error();
     const allowed=id=>base.has(id)||extra.has(id);
     const initial=id=>base.has(id)?!s.blocked.includes(id):s.extra.includes(id);
     const locked=id=>['profit','division-results','executive'].includes(id)?'경영진 전용':'관리자 전용';
     const field=({id,label})=>`<label><input type="checkbox" data-entry="${id}" ${initial(id)?'checked':''} ${allowed(id)?'':'disabled'}><span>${esc(label)}<small>${base.has(id)?'기본 업무':!extra.has(id)?locked(id):sensitive.has(id)?'추가 조회 · 정산 자료':id==='mobile'?'접속 안내만':'추가 조회'}</small></span></label>`;
     const board='<label class="rights-issue"><input type="checkbox" data-board><span><b>배차판 등록·수정</b><small>배차판 선택 시 별도 허용합니다. 전체 선택에 포함되지 않습니다. 삭제·마감·문자 발송 권한은 추가되지 않습니다.</small></span></label>';
     const issue='<label class="rights-issue"><input type="checkbox" data-issue><span><b>상용트럭 기사 신규 계정 발급</b><small>별도 위임 · 계정 초기화와 중지 및 재개는 관리자 전용입니다.</small></span></label>';
     panel.innerHTML=`<div class="rights-intro"><strong data-count></strong><p>기본 업무는 기존 역할로 이용합니다. 다른 업무를 선택하면 해당 메뉴의 조회 화면이 열립니다. 새 권한은 대상 직원이 다시 로그인한 후 이용합니다.</p>
     <div class="row"><input type="search" class="input"  aria-label="메뉴 검색" placeholder="메뉴 검색" data-search><button type="button" class="btn btn-sm" data-all>전체 선택</button><button type="button" class="btn btn-sm" data-none>전체 해제</button></div></div>
     ${catalog.map(g=>{const items=g.tasks.flatMap(t=>t.items);return `<fieldset class="rights-group"><legend>${esc(g.group)}</legend>
      <button type="button" class="btn btn-sm" data-group>그룹 선택</button><div class="rights-options">${items.map(field).join('')}</div>
      ${items.some(i=>i.id==='board')&&s.role!=='executive'?board:''}
      ${items.some(i=>i.id==='commercial-trucks')&&s.role==='dispatch'?issue:''}</fieldset>`;}).join('')}
      <p data-empty hidden>일치하는 메뉴가 없습니다.</p>`;
     const boxes=[...panel.querySelectorAll('[data-entry]')].filter(b=>!b.disabled),groups=[...panel.querySelectorAll('fieldset')];
     const box=id=>boxes.find(b=>b.dataset.entry===id);
     const edit=find('[data-board]'),truck=find('[data-issue]'),search=find('[data-search]');
     if(edit)edit.checked=s.boardEdit;if(truck)truck.checked=s.truckIssue;
     const changed=()=>boxes.filter(b=>b.checked!==initial(b.dataset.entry));
     const delegated=()=>!!edit?.checked,issued=()=>!!truck?.checked;
     function sync(){
      for(const [flag,key] of [[edit,'board'],[truck,'commercial-trucks']])if(flag){
       flag.disabled=busy||!box(key)?.checked;if(!box(key)?.checked)flag.checked=false;
      }
      const n=boxes.filter(b=>b.checked).length;
      find('[data-count]').textContent=roleLabel+' · '+n+' / '+boxes.length+'개 선택 · 전용 메뉴 '+(menus.length-boxes.length)+'개 잠금';
      const count=changed().length+Number(delegated()!==s.boardEdit)+Number(issued()!==s.truckIssue);
      save.disabled=busy||count===0;
      note((count?count+'개 변경 · 저장 전':'변경 사항이 없습니다.')+(!n?' · 모든 업무 메뉴가 닫힙니다.':''),!n);
      groups.forEach(g=>{
       const list=boxes.filter(b=>g.contains(b)&&!b.closest('label').hidden),btn=g.querySelector('[data-group]');
       btn.disabled=!list.length||busy;btn.textContent=list.length&&list.every(b=>b.checked)?'그룹 해제':'그룹 선택';
       g.hidden=![...g.querySelectorAll('[data-entry]')].some(b=>!b.closest('label').hidden);
       g.querySelectorAll('.rights-issue').forEach(l=>l.hidden=!!search.value.trim()&&l.textContent.indexOf(search.value.trim())<0&&!!g.querySelector('[data-entry="board"],[data-entry="commercial-trucks"]')?.closest('label').hidden);
      });
      find('[data-empty]').hidden=groups.some(g=>!g.hidden);
      for(const key of ['all','none'])find('[data-'+key+']').textContent=(search.value.trim()?'검색 결과 ':'전체 ')+(key==='all'?'선택':'해제');
     }
     search.oninput=()=>{const q=search.value.trim().toLowerCase();
      panel.querySelectorAll('[data-entry]').forEach(b=>{const l=b.closest('label');l.hidden=!(l.textContent+' '+l.closest('fieldset').querySelector('legend').textContent+(b.dataset.entry==='board'?' 등록 수정':'')).toLowerCase().includes(q);});sync();};
     function select(scope,value){
      const list=boxes.filter(b=>scope.contains(b)&&!b.closest('label').hidden);
      const on=value??!list.every(b=>b.checked);list.forEach(b=>b.checked=on);sync();
     }
     find('[data-all]').onclick=()=>select(panel,true);find('[data-none]').onclick=()=>select(panel,false);
     groups.forEach(g=>g.querySelector('[data-group]').onclick=()=>select(g));
     panel.onchange=sync;
     restore.hidden=false;restore.disabled=false;
     restore.onclick=()=>{boxes.forEach(b=>b.checked=base.has(b.dataset.entry));if(edit)edit.checked=['dispatch','safety'].includes(s.role);if(truck)truck.checked=false;search.value='';search.oninput();};
     save.onclick=async()=>{
      if(busy||save.disabled)return;
      const blocked=s.eligible.filter(id=>!box(id).checked),added=s.assignable.filter(id=>box(id).checked);
      const boardEdit=delegated(),truckIssue=issued();
      const changes=changed().map(b=>(b.checked?'허용 · ':'제한 · ')+menus.find(m=>m.id===b.dataset.entry).label);
      if(boardEdit!==s.boardEdit)changes.push('배차 등록·수정 '+(boardEdit?'허용':'회수'));
      if(truckIssue!==s.truckIssue)changes.push('기사 계정 발급 '+(truckIssue?'허용':'회수'));
      if(added.some(id=>sensitive.has(id)&&!s.extra.includes(id)))changes.unshift('주의 · 정산 관련 자료 조회가 추가됩니다.');
      if(!boxes.some(b=>b.checked))changes.unshift('모든 업무 메뉴가 닫힙니다.');
      if(!confirm(name+' 님의 메뉴 권한을 저장할까요?\n\n'+changes.join('\n')))return;
      busy=true;restore.disabled=save.disabled=true;panel.querySelectorAll('input,button').forEach(b=>b.disabled=true);note('권한을 저장하고 있습니다.');
      try{
       const out=await request({action:'save',role:row.role,version:s.version,staffVersion:s.staffVersion,eligible:s.eligible,assignable:s.assignable,blocked,extra:added,truckIssue,boardEdit});
       if(out?.id!==row.id||!out.version||out.version===s.version||out.truckIssue!==truckIssue||out.boardEdit!==boardEdit||!same(out.extra,added)||!same(out.blocked,blocked))throw Error();
       busy=false;close();toast('저장했습니다. 해당 직원은 다시 로그인해 주세요.','success');
      }catch{busy=false;retry('저장 결과를 다시 확인하세요. 직원 정보나 권한이 변경되었을 수 있습니다.');}
     };sync();
    }catch{retry('직원 권한을 확인하지 못했습니다. 직원 목록을 새로고침하세요.');}
   }
   function retry(t){restore.hidden=true;save.disabled=true;panel.onchange=null;note(t,true);const b=document.createElement('button');b.type='button';b.className='btn';b.textContent='권한 다시 조회';b.onclick=load;status.append(b);}
   load();
  }
 });
}
