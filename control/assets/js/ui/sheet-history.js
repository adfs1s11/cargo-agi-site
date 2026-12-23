import {workspaceRpc} from '../core/supabase-session.js';
import {esc,openModal} from '../core/utils.js';

const labels={origin:'출발지',destination:'도착지',customer:'거래처',model:'차종',color:'색상',code:'코드',note:'비고',arrivalDate:'도착일',departTime:'출발 시간',status:'상태',driver:'기사',vehicleNo:'차량번호',driverPhone:'기사 연락처',turn:'회전',sourceAssignmentMarker:'배정 표시'};
const kst=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function value(field,v){
  if(v==null||v==='')return '<span class="muted">비어 있음</span>';
  if(field==='status')v=({normal:'정상',cancelled:'취소',notshipped:'미출고'})[v]||v;
  return esc(String(v));
}
function renderOrder(r){
  const link='#/board?'+new URLSearchParams({view:'manage',from:r.day,date:r.day,q:r.vin});
  const first='<td rowspan="'+r.change_list.length+'">'+esc(kst.format(new Date(r.changed_at)))+'<br>운송일 '+esc(r.day)+'<br><a target="_blank" rel="noopener" href="'+esc(link)+'">'+esc(r.vin)+' ↗</a>'+(r.source_row?'<br>원본 '+esc(String(r.source_row))+'행':'')+'</td>';
  return r.change_list.map(({field,before,after},i)=>'<tr>'+(i?'':first)+'<th scope="row">'+esc(labels[field]||field)+'</th><td>'+value(field,before)+'</td><td><strong>'+value(field,after)+'</strong></td></tr>').join('');
}

export function openSheetHistory(from,to){
  openModal({title:'시트 변경 이력',size:'xwide sheet-change-log',
    sub:'기능 적용 이후 서버가 기존 배차에 반영한 변경만 표시합니다. 식별번호를 누르면 해당 운송일 배차판을 새 창에서 엽니다.',
    body:`<form class="row" data-search>
      <label>운송 시작일<input class="input" type="date" required name="start" value="${esc(from)}"></label>
      <label>운송 종료일<input class="input" type="date" required name="end" value="${esc(to)}"></label>
      <label>VIN / Commission<input class="input" name="vin" type="search" maxlength="80" placeholder="전체 또는 일부 번호"></label>
      <button class="btn btn-primary" type="submit">이력 조회</button>
    </form><p role="status" aria-live="polite"></p><div data-list class="scroll-x"></div>`,
    foot:'<button type="button" class="btn" data-prev disabled>이전</button><button type="button" class="btn" data-next disabled>다음</button><button class="btn" data-close>닫기</button>',
    onMount(el){
      const find=q=>el.querySelector(q),form=find('[data-search]'),msg=find('[role=status]'),list=find('[data-list]');
      const prev=find('[data-prev]'),next=find('[data-next]');
      let query,stack=[],cursor=null,busy=false;
      async function show(before,trail){
        if(busy)return;
        busy=true;
        prev.disabled=next.disabled=true;
        for(const e of form.elements)e.disabled=true;
        msg.textContent='시트 변경 이력을 조회하고 있습니다.';
        list.replaceChildren();
        try{
          const rows=await workspaceRpc('mm_final_sheet_history',{...query,p_before:before},{timeoutMs:16000});
          if(!Array.isArray(rows))throw Error();
          const visible=rows.slice(0,100);
          stack=trail;
          cursor=rows.length>100?visible[99].stamp:null;
          list.innerHTML=visible.length?'<table class="data"><thead><tr><th>반영 시각 (한국) · 배차</th><th>항목</th><th>변경 전</th><th>시트 반영 후</th></tr></thead><tbody>'+visible.map(renderOrder).join('')+'</tbody></table>':'';
          msg.textContent=visible.length?'최신순 · '+(trail.length*100+1)+'–'+(trail.length*100+visible.length)+'건'+(cursor?' · 다음 이력 있음':''):'해당 조건에 반영된 변경 이력이 없습니다.';
          prev.disabled=!stack.length;
          next.disabled=!cursor;
        }catch{
          msg.textContent='이력을 불러오지 못했습니다. 로그인 상태와 배차판 권한을 확인한 뒤 다시 조회해 주세요.';
        }finally{
          busy=false;
          for(const e of form.elements)e.disabled=false;
        }
      }
      function search(){
        const fields=new FormData(form);
        const start=fields.get('start'),end=fields.get('end');
        const days=(Date.parse(end)-Date.parse(start))/86400000;
        if(!Number.isFinite(days)||days<0||days>31){
          list.replaceChildren();
          prev.disabled=next.disabled=true;
          msg.textContent='운송 시작일부터 종료일까지 최대 32일을 선택해 주세요.';
          return;
        }
        query={p_from:start,p_to:end,p_query:fields.get('vin').trim()};
        show(null,[]);
      }
      form.onsubmit=e=>{e.preventDefault();search();};
      prev.onclick=()=>show(stack.at(-2)??null,stack.slice(0,-1));
      next.onclick=()=>show(cursor,[...stack,cursor]);
      search();
    }
  });
}
