import {weeklyReport} from './weekly-review.js';
import {listOrder} from './column-order.js';
import {matchMany} from '../core/multi-search.js';
import {esc,nf,openModal,confirmBox,todayStr,toast} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {confirmSupabaseSaved} from '../core/supabase-cloud.js';

const query=(from,to,extra={})=>workspaceRpc('mm_actual_review',{p_from:from,p_to:to,...extra},{timeoutMs:20000});
export async function actualForClosing(rows){
  const map=new Map(),months=new Map();
  for(const {day,id,closed} of rows){
    if(closed)continue;
    const key=day.slice(0,7);
    if(!months.has(key))months.set(key,[]);
    months.get(key).push({day,id});
  }
  for(const group of months.values()){
    group.sort((a,b)=>a.day.localeCompare(b.day));
    for(let i=0;i<group.length;i+=1500){
      const slice=group.slice(i,i+1500);
      const data=await query(slice[0].day,slice.at(-1).day,{p_items:slice.map(({id})=>({id}))});
      for(const r of data.rows)map.set(r.id,r);
    }
  }
  return map;
}

const label=r=>r.kept?'제외 보관':r.done?r.peers>1?'구간 확인':'실운송 확인':r.blocked?'배차 보완':r.stale?'변경 재확인':r.peers>1?'중복 대조':'확인 대기';
const short=r=>[r.day,r.vin,r.driver,r.truck,r.origin+' → '+r.dest].join(' · ');
const key=s=>String(s||'').toLowerCase().replace(/\s/g,'');
const time=s=>new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
export default function renderReview(view){
  const page=document.createElement('section');
  page.className='card card-pad';
  view.replaceChildren(page);
  const day=todayStr(),review=reviewOptions(day,day,()=>{});
  page.innerHTML=review.body;
  review.onMount(page);
}
export function openActualReview(from,to=from,after=()=>{}){
  openModal(reviewOptions(from,to,after));
}
function reviewOptions(from,to,after){
  let busy=false,changed=false,removed=false,rows=[],excluded=[],role='',page=0;
  const limit=50,picked=new Set();
  return {title:'실운송 검증',size:'xl',sub:'실제 운송한 기사·차량·구간을 확인한 뒤 매출과 매입을 각각 마감합니다.',
    canDismiss:()=>!busy,onClose:()=>{if(changed)after(removed);},
    body:`<div class="form-grid"><label>운송 시작일<input class="input" type="date" data-a="from" value="${esc(from||todayStr())}"></label><label>종료일 · 최대 31일<input type="date" class="input" data-a="to" value="${esc(to||from||todayStr())}"></label>
    <label>검증 상태<select class="select" data-a="filter"><option value="wait">미확인 전체</option><option value="multi">중복 · 구간 대조</option><option value="ready">일반 확인 대상</option><option value="done">확인 완료</option><option value="archive">제외 이력</option><option value="all">전체 운송</option></select></label>
    <label>검색<input type="search" class="input" data-a="search" placeholder="기사·차량·VIN·거래처·도착지"></label></div>
    <p><button class="btn btn-primary" data-a="read">기간 조회</button> <button type="button" class="btn" data-a="weekly">주간 대조 · 마감</button> <strong data-a="sum"></strong></p>
    <div data-a="controls" hidden><label>실운송 확인 근거 또는 제외 사유<input class="input" maxlength="300" data-a="reason" placeholder="기사 회신, 인수증 등 근거와 요청지 변경 사유를 기재하세요"></label>
    <p><button class="btn" data-a="page">이 페이지 일반 건 선택</button> <button class="btn btn-primary" data-a="save">선택 건 확인</button></p></div>
    <p role="status" data-a="status"></p><div data-a="table" class="table-wrap"></div>
    <p><button class="btn" data-a="prev">이전</button> <span data-a="pages"></span> <button class="btn" data-a="next">다음</button></p>
    <p>출고·출발 정보만으로 도착이 확인되지는 않습니다. 중복은 변경 전 배차를 제외하거나 실제로 각각 운송한 구간만 개별 확인하세요. 배차 보완 건은 기사·차량·경로와 편성 중복을 확인하세요.</p>`,
    onMount(el){
      const get=k=>el.querySelector('[data-a="'+k+'"]'),status=get('status');
      const edit=()=>['admin','dispatch'].includes(role);
      const normal=r=>!r.kept&&!r.done&&!r.blocked&&r.peers===1&&r.day<=todayStr();
      function reset(){picked.clear();page=0;draw();}
      const columnOrder=listOrder();
  function draw(){
        const filter=get('filter').value,needle=get('search').value.trim();
        const list=(filter==='archive'?excluded:rows).filter(r=>({wait:!r.done,multi:r.peers>1,ready:normal(r),done:r.done,all:true,archive:true})[filter]&&matchMany(key([short(r),r.customer,r.model,r.reason,r.keptDriver].join(' ')), needle));
        const part=columnOrder.rows(list,r=>[label(r),r.day+' '+r.vin,r.driver||'',r.origin+' '+r.dest,r.reason]).slice(page*limit,(page+1)*limit);
        get('controls').hidden=!edit()||filter==='archive';
        get('sum').textContent='확인 '+nf(rows.filter(r=>r.done).length)+' / '+nf(rows.length)+'건 · 중복 '+nf(rows.filter(r=>r.peers>1).length)+'행 · 제외 '+nf(excluded.length)+'건';
        get('pages').textContent=(page+1)+' / '+Math.max(1,Math.ceil(list.length/limit))+' · '+nf(list.length)+'건';
        get('prev').disabled=!page;get('next').disabled=(page+1)*limit>=list.length;
        get('save').textContent='선택 '+picked.size+'건 실운송 확인';get('save').disabled=!picked.size;
        get('page').disabled=!part.some(normal);
        get('page').onclick=()=>{const all=part.filter(normal);const method=all.every(r=>picked.has(r.id))?'delete':'add';all.forEach(r=>picked[method](r.id));draw();};
        get('table').innerHTML=!part.length?'<p>해당 조건에 표시할 내역이 없습니다.</p>':`<table class="table"><thead><tr><th>상태</th><th>운송일 · VIN</th><th>실제 기사 · 운송차량</th><th>출발 → 도착</th><th>근거 · 처리</th></tr></thead><tbody>${part.map((r,i)=>{
          const peer=rows.find(o=>o.related===r.id&&o.day===r.day&&o.key===r.key);
          return `<tr><td>${edit()&&normal(r)?'<input type="checkbox" aria-label="운송 선택" data-pick="'+i+'" '+(picked.has(r.id)?'checked':'')+'> ':''}<b>${label(r)}</b><br>${r.peers>1?r.peers+'건 중복':''}</td>
          <td>${esc(r.day)}<br><b>${esc(r.vin)}</b><br>${esc(r.model)}</td>
          <td>${esc(r.driver||'미지정')} · ${esc(r.turn||'—')}회전<br>${esc(r.truck||'차량 없음')}<br>${r.arrived?'도착 기록 '+esc(time(r.arrived)):r.departed?'출발 기록 있음':'도착 기록 없음'}</td>
          <td>${esc(r.customer)}<br>${esc(r.origin)} → ${esc(r.dest)}${r.kept?'<br>유지 · '+esc(r.keptDriver)+' / '+esc(r.keptDest):''}</td>
          <td>${esc(r.reason||'')} ${r.recorded?esc(time(r.recorded)):''}
          ${edit()&&!r.done&&!r.blocked&&r.peers>1?'<button class="btn btn-sm btn-primary" data-leg="'+i+'">복수 운송 구간 확인</button>':''}
          ${role==='admin'&&peer&&!r.done&&r.peers===2&&!r.departed&&!r.arrived?'<button class="btn btn-sm btn-danger" data-exclude="'+i+'">변경 전 건 제외</button>':''}
          ${role==='admin'&&r.done?'<button class="btn btn-sm" data-hold="'+i+'">재검토</button>':''}</td></tr>`;
        }).join('')}</tbody></table>`;
        columnOrder.bind(get('table'),()=>{page=0;draw();});
  get('table').onchange=e=>{if(e.target.matches('[data-pick]')){picked[e.target.checked?'add':'delete'](part[e.target.dataset.pick].id);draw();}};
        get('table').onclick=e=>{for(const a of ['leg','hold','exclude'])if(e.target.dataset[a]!=null)save(a,[part[e.target.dataset[a]]]);};
      }
      async function load(){
        if(busy)return;
        from=get('from').value;to=get('to').value;
        rows=[];excluded=[];role='';reset();
        if(!from||!to||to<from||Date.parse(to)-Date.parse(from)>30*86400000){status.textContent='시작일과 종료일을 31일 이내로 지정하세요.';return;}
        busy=true;status.textContent='검증 이력 대조 중…';
        try{const data=await query(from,to);
          if(from!==get('from').value||to!==get('to').value){status.textContent='기간을 다시 조회하세요.';return;}
          ({rows,excluded,role}=data);reset();status.textContent=removed?'제외한 배차는 원장 새로고침 후 화면에 반영됩니다.':'';
        }catch(e){status.textContent='조회 실패 · '+e.message;}finally{busy=false;}
      }
      async function save(action,group){
        if(busy||!group.length)return;
        const reason=get('reason').value.trim();
        if(reason.length<4){status.textContent='확인 근거 또는 사유를 4자 이상 입력하세요.';get('reason').focus();return;}
        const r=group[0],peer=rows.find(o=>o.related===r.id&&o.day===r.day&&o.key===r.key);
        const title={leg:'별도 실운송 구간 확인',actual:'실운송 확인',hold:'확인 해제 · 재검토',exclude:'변경 전 건 제외'}[action];
        if(!await confirmBox(group.map(short).join('\n')+(action==='exclude'?'\n이 건을 이력으로 보관하고 원장과 정산에서 제외합니다.\n유지 · '+short(peer):'')+'\n근거 · '+reason,{title,ok:title,danger:['exclude','hold'].includes(action)}))return;
        busy=true;status.textContent='저장 중…';
        try{
          await confirmSupabaseSaved({timeoutMs:10000});
          const data=await query(r.day,action==='actual'?to:r.day,{p_items:group.map(({id,ref})=>({id,ref,keep:action==='exclude'?peer.id:undefined})),p_action:action,p_reason:reason});
          changed=true;removed||=action==='exclude';get('reason').value='';
          toast(title+' '+data.count+'건','success');
        }catch(e){status.textContent='처리 결과를 다시 조회하세요 · '+e.message;return;}finally{busy=false;}
        await load();
      }
      get('save').onclick=()=>save('actual',rows.filter(r=>picked.has(r.id)));
      for(const k of ['filter','search'])get(k).oninput=reset;
      for(const k of ['from','to'])get(k).oninput=()=>{rows=[];excluded=[];role='';reset();status.textContent='기간 조회를 눌러주세요.';};
      get('prev').onclick=()=>{page--;picked.clear();draw();};get('next').onclick=()=>{page++;picked.clear();draw();};
      get('weekly').onclick=()=>weeklyReport({actual:openActualReview});
      get('read').onclick=load;load();
    }
  };
}

export function finalBasis(name,side,lines,actual,amount,vat){
  return new Promise(resolve=>{
    const sale=side==='sale',check=sale?'계약상 청구 구간과 매출처':'실운송 기사와 지급처·소속회사';
    openModal({title:(sale?'매출':'매입')+' 최종 확인 · '+name,size:'lg',
      body:`<h3>${nf(lines.length)}건 · 공급가 ${nf(amount)}원 · 부가세 ${nf(vat)}원</h3>
        <div class="table-wrap"><table class="table"><thead><tr><th>운송 · 기사</th><th>실구간 · 근거</th><th>공급가 / 부가세</th></tr></thead><tbody>${lines.map(l=>{const r=actual.get(l.id);return `<tr><td>${esc(r.day)} · ${esc(r.vin)}<br>${esc(r.driver)} · ${esc(r.truck)}</td><td>${esc(r.origin)} → ${esc(r.dest)}<br>${esc(r.reason)}</td><td>${nf(l.amount)} / ${nf(l.vat)}</td></tr>`;}).join('')}</tbody></table></div>
        <label>${check} 확인 근거<input class="input" data-basis maxlength="300" placeholder="${sale?'계약 구간, 변경 승인 내역 등':'운송 확인 내역, 지급 기준 등'}"></label>
        <p><label><input type="checkbox" data-final> ${check} 및 건별 금액을 확인했습니다.</label></p>`,
      foot:'<button class="btn btn-primary" data-confirm disabled>선택 건 마감 확정</button>',
      onMount(el,close){
        const button=el.querySelector('[data-confirm]'),reason=el.querySelector('[data-basis]'),check=el.querySelector('[data-final]');
        reason.oninput=check.onchange=()=>{button.disabled=!check.checked||reason.value.trim().length<2;};
        button.onclick=()=>{resolve(reason.value.trim());close();};
      },onClose:()=>resolve(null)});
  });
}
