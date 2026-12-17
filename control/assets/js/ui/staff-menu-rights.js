import {openModal,esc,toast} from '../core/utils.js';
import {catalog} from './menu-catalog.js';

// Several tabs share a route. Truck brands can also switch within one page.
function sections(eligible){
 const result=[];
 for(const group of catalog){
  const entries=new Map();
  for(const {id,label} of group.tasks.flatMap(task=>task.items)){
   if(!eligible.includes(id))continue;
   const key=id==='commercial-volvo'?'commercial-trucks':id;
   if(!entries.has(key))entries.set(key,{ids:new Set(),labels:new Set()});
   entries.get(key).ids.add(id);
   entries.get(key).labels.add(label);
  }
  if(entries.size)result.push({name:group.group,items:[...entries.values()].map(e=>({ids:[...e.ids],label:[...e.labels].join(' · ')}))});
 }
 return result;
}
export function openStaffMenuRights({row,name,roleLabel,rpc}){
 let busy=false;
 openModal({title:'메뉴 권한',sub:name+' · '+roleLabel,size:'wide staff-rights',
  canDismiss:()=>!busy,body:`<div data-panel></div><p role="status" aria-live="polite" data-status></p>`,
  foot:`<button type="button" class="btn" data-restore hidden>역할 기본값</button><button type="button" class="btn" data-cancel>닫기</button><button type="button" class="btn btn-primary" data-save disabled>권한 저장</button>`,
  onMount(el,close){
   const find=s=>el.querySelector(s),panel=find('[data-panel]'),status=find('[data-status]'),save=find('[data-save]'),restore=find('[data-restore]');
   const request=p=>rpc('mm_staff_menu',{p:{id:row.id,...p}});
   const statusText=(message,error=false)=>{status.textContent=message;status.classList.toggle('rights-warning',error);};
   find('[data-cancel]').onclick=()=>{if(!busy)close();};
   async function load(){
    save.disabled=true;restore.hidden=true;panel.replaceChildren();statusText('현재 권한을 확인하고 있습니다.');
    try{
     const snapshot=await request({action:'get'});
     if(!el.isConnected)return;
     if(snapshot?.id!==row.id||snapshot.role!==row.role||!snapshot.version||!Array.isArray(snapshot.eligible)||!Array.isArray(snapshot.blocked))throw Error();
     if(!snapshot.active){statusText('중지된 계정입니다. 재개 후 권한을 변경할 수 있습니다.');return;}
     const groups=sections(snapshot.eligible),items=groups.flatMap(g=>g.items);
     if(!items.length){statusText('현재 역할에 연결된 업무가 없습니다. 역할과 포워딩 설정을 먼저 확인하세요.');return;}
     if(items.flatMap(e=>e.ids).length!==snapshot.eligible.length)throw Error();
     const selected=entry=>entry.ids.every(id=>!snapshot.blocked.includes(id));
     const initial=items.map(selected);
     const special=row.role==='dispatch'&&snapshot.eligible.includes('commercial-trucks');
     panel.innerHTML=`<div class="rights-intro"><strong data-count></strong><p>체크한 메뉴만 열 수 있습니다. 같은 화면의 탭은 함께 설정됩니다. 업무별 자료 조회·수정 권한은 기존 역할 기준을 따릅니다.</p></div>
      ${groups.map(group=>`<fieldset class="rights-group"><legend>${esc(group.name)}</legend><div class="rights-options">${group.items.map(item=>`<label><input type="checkbox" data-entry="${esc(item.ids[0])}" ${selected(item)?'checked':''}><span>${esc(item.label)}</span></label>`).join('')}</div>
       ${special&&group.items.some(item=>item.ids.includes('commercial-trucks'))?`<label class="rights-issue"><input type="checkbox" data-issue ${snapshot.truckIssue?'checked':''}><span><b>상용트럭 기사 신규 계정 발급</b><small>별도 위임 · 기존 계정 비밀번호 재설정, 중지 및 재개는 관리자 전용입니다.</small></span></label>`:''}</fieldset>`).join('')}
      <p class="small muted">저장 후 해당 직원이 새로고침하거나 다시 로그인하면 메뉴에 적용됩니다. 신규 발급 권한은 저장 즉시 서버에서 확인합니다.</p>`;
     const boxes=[...panel.querySelectorAll('[data-entry]')],issue=find('[data-issue]'),trucks=find('[data-entry="commercial-trucks"]');
     const delegated=()=>!!issue?.checked;
     function sync(){
      if(issue){issue.disabled=!trucks.checked;if(issue.disabled)issue.checked=false;}
      const n=boxes.filter(b=>b.checked).length;
      find('[data-count]').textContent=roleLabel+' · 메뉴 '+n+' / '+boxes.length+'개 허용';
      const changed=boxes.filter((b,i)=>b.checked!==initial[i]).length+Number(delegated()!==snapshot.truckIssue);
      save.disabled=busy||!n||!changed;
      statusText(!n?'업무 메뉴를 한 개 이상 선택하세요.':changed?changed+'개 변경 · 저장 전':'변경 사항이 없습니다.',!n);
     }
     panel.onchange=sync;
     restore.hidden=false;
     restore.onclick=()=>{boxes.forEach(b=>b.checked=true);if(issue)issue.checked=false;sync();};
     save.onclick=async()=>{
      if(busy||save.disabled)return;
      const blocked=items.flatMap((entry,i)=>boxes[i].checked?[]:entry.ids);
      const truckIssue=delegated();
      const changes=items.flatMap((entry,i)=>boxes[i].checked===initial[i]?[]:[(boxes[i].checked?'허용 · ':'제한 · ')+entry.label]);
      if(truckIssue!==snapshot.truckIssue)changes.push('상용트럭 기사 신규 계정 발급 '+(truckIssue?'허용':'회수'));
      if(!confirm(name+' 님의 메뉴 권한을 저장할까요?\n\n'+changes.join('\n')))return;
      busy=true;restore.disabled=save.disabled=true;
      panel.querySelectorAll('input').forEach(b=>b.disabled=true);
      statusText('권한을 저장하고 있습니다.');
      try{
       const result=await request({action:'save',role:row.role,version:snapshot.version,eligible:snapshot.eligible,blocked,truckIssue});
       if(result?.id!==row.id||!result.version||result.version===snapshot.version||result.truckIssue!==truckIssue||result.blocked?.length!==blocked.length||!blocked.every(id=>result.blocked.includes(id)))throw Error();
       busy=false;close();toast('메뉴 권한을 저장했습니다.','success');
      }catch{
       busy=false;restore.disabled=false;restore.hidden=true;panel.onchange=null;
       retry('저장을 확인하지 못했습니다. 최신 권한을 다시 조회한 후 확인해 주세요.');
      }
     };
     sync();
    }catch{retry('직원 권한을 확인하지 못했습니다. 직원 목록과 화면을 새로고침하세요.');}
   }
   function retry(message){
    statusText(message,true);
    const button=document.createElement('button');button.type='button';button.className='btn';button.textContent='권한 다시 조회';button.onclick=load;
    status.append(button);
   }
   load();
  }
 });
}
