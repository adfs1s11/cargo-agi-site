import {esc,openModal} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {sonaDay,sonaOrder,sonaFreshness} from '../core/mvms-report.js';
import {returnDepot} from '../core/release-return.js';
import {yardIndex,yardMatch,teslaReleaseVin} from '../core/product-yard.js';
import {readYard} from './product-yard.js';

export function tracksYard(row){return eligibleYard(row,sonaOrder(row));}
function eligibleYard(row,mbk){
  const key=String(row.vin||'').trim().toUpperCase();
  return /^\d{4}-\d{2}-\d{2}$/.test(row.date)&&(!!teslaReleaseVin(row)||/^[A-HJ-NPR-Z0-9]{17}$/.test(key)||(/^[A-Z][0-9]{6}$/.test(key)&&/테슬라|tesla/i.test([row.brand,row.customer].join(' ')))||mbk);
}
function resolvedYard(index,model,row){
  return model?.get(row.id)?.position||yardMatch(index,row)?.position||'';
}
// Screen reads are limited to visible days.
const readReport=day=>workspaceRpc('mm_sona_sheet_view',{p_day:day},{timeoutMs:12000});
const saveField=(day,row)=>workspaceRpc('mm_staff_yard',{p_day:day,p_source:'field',p_rows:[row]});

function editPosition(row,info,save,onSaved){
  let busy=false;
  openModal({title:'상품차량 위치 수정',sub:row.date+' · '+info.vin,
    body:'<p>'+esc([row.model,row.destination,info.commission].filter(Boolean).join(' · '))+'</p>'+
      '<p>SONA 위치 '+esc(info.automatic||'미등록')+'</p>'+
      '<label>현재 위치<input data-position maxlength="120" autocomplete="off" placeholder="지역 / 위치 / 번호"></label>'+
      '<p class="small">이 운송일에 직접 저장한 위치는 SONA 갱신과 엑셀 업로드 후에도 우선 표시됩니다. 출고 여부는 변경되지 않습니다.</p><p role="alert"></p>',
    foot:'<button type="button" class="btn" data-close>취소</button><button type="button" class="btn btn-primary" data-save-position>위치 저장</button>',
    canDismiss:()=>!busy,onMount(el,close){
      const input=el.querySelector('[data-position]'),button=el.querySelector('[data-save-position]'),msg=el.querySelector('[role="alert"]');
      input.value=info.position;input.focus();input.select();
      button.onclick=async()=>{
        if(busy)return;
        const position=input.value.trim();
        if(!position||position.length>120){msg.textContent='현재 위치를 1~120자로 입력하세요.';return;}
        busy=true;button.disabled=input.disabled=true;msg.textContent='위치 저장 중…';
        try{
          const {vin,commission,revision}=info;
          await save(row.date,{vin,commission,revision,position});
          busy=false;close();onSaved(row.date);
        }catch(e){
          busy=false;button.disabled=input.disabled=false;
          msg.textContent=e.message||'위치 저장 실패 · 다시 조회하세요.';
          onSaved(row.date);
        }
      };
    }
  });
}
export function mountBoardYard(owner,allowed,read=readYard,orders=()=>[],report=readReport,save=saveField){
  const records=new Map(),days=new Map(),hosts=new Set();
  let running=0,timer,lastOrders;
  function slot(row){
    records.set(String(row.id),row);
    return '<span class="board-yard" data-order-yard="'+esc(row.id)+'">'+(allowed?'위치 조회 중…':'위치 미등록')+'</span>';
  }
  function paint(){
    if(!owner.isConnected)return;
    const visibleDays=new Set(),mbkDays=new Set(),models=new Map();
    const all=allowed?orders():[];
    if(lastOrders!==all){
      for(const entry of days.values())entry.model=null;
      lastOrders=all;
    }
    for(const host of hosts){
      if(!host.isConnected){hosts.delete(host);continue;}
      for(const cell of host.querySelectorAll('[data-order-yard]')){
        const row=records.get(cell.dataset.orderYard);
        if(!row)continue;
        const depot=allowed&&returnDepot(row);
        const mbk=allowed&&sonaOrder(row);
        const eligible=allowed&&eligibleYard(row,mbk);
        if(eligible)visibleDays.add(row.date);
        if(eligible&&!days.has(row.date))days.set(row.date,{status:'queued'});
        const entry=eligible&&days.get(row.date);
        if(entry&&(mbk||depot==='SONA')){
          if(mbk)mbkDays.add(row.date);
          if(mbk&&entry.status==='ready'&&!entry.requested)entry.status='queued';
          if(entry.index&&!models.has(row.date)){
            const freshness=sonaFreshness(row.date,entry.snap);
            if(!entry.model||entry.stale!==freshness.stale){
              entry.stale=freshness.stale;
              entry.basis=freshness.at;
              entry.model=sonaDay(row.date,all,entry.snap,entry.index).byId;
            }
            models.set(row.date,entry.model);
          }
        }
        const info=(mbk||depot==='SONA')&&models.get(row.date)?.get(row.id);
        const location=entry?.index&&resolvedYard(entry.index,models.get(row.date),row);
        const failed=entry?.status==='error'||(mbk&&entry?.reportError),loading=entry&&['queued','loading'].includes(entry.status);
        const label=location|| (loading?'위치 조회 중…':failed||info?.conflict?'위치 확인 필요':'위치 미등록');
        cell.textContent=label;
        cell.classList.toggle('has-location',Boolean(location));
        if(info||depot){
          const detail=cell.ownerDocument.createElement('small');
          const status=depot?'회송':failed?'출고 미확인':entry.readingReport&&!entry.snap?'출고 조회 중':info.status;
          detail.className='yard-release'+(status==='미출고'?' pending':status==='출고'?' released':'');
          detail.textContent=[status,depot||(!failed&&!entry.readingReport&&info.reason),info?.origin,failed&&location?'이전 자료':''].filter(Boolean).join(' · ');
          detail.title=depot?'출고장 도착 · 출고 확인 제외':[status==='출고'&&'반출일 '+info.release,entry.stale&&'이전 자료 · 현재 출고 미확인',entry.basis&&'출고 원본 기준 '+new Date(entry.basis).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})].filter(Boolean).join(' · ');
          cell.append(detail);
          if(info?.editable&&entry.status==='ready'){
            const edit=cell.ownerDocument.createElement('button');
            edit.type='button';edit.className='yard-edit';edit.textContent='위치 수정';
            edit.setAttribute('aria-label',info.vin+' 위치 수정');
            edit.onclick=e=>{e.stopPropagation();editPosition(row,info,save,invalidate);};
            cell.append(edit);
          }
        }
        if(failed){
          const button=cell.ownerDocument.createElement('button');
          button.type='button';button.className='btn btn-sm btn-ghost';button.textContent='위치 다시 조회';
          button.onclick=e=>{e.stopPropagation();invalidate(row.date);};cell.append(' ',button);
        }
      }
    }
    for(const [day,entry] of days){
      if(running>=2)break;
      if(!visibleDays.has(day)||entry.status!=='queued')continue;
      entry.status='loading';running++;
      const need=mbkDays.has(day)&&(!entry.requested||entry.reportError||Date.now()-entry.at>300000);
      // A slow report must not hold up existing field locations or other brands.
      entry.readingReport=need;
      const yard=Promise.resolve().then(()=>read(day)).then(rows=>{
        entry.index=yardIndex(rows);entry.model=null;
        if(entry.readingReport)paint();
        return true;
      }).catch(()=>false);
      const sona=need&&Promise.resolve().then(()=>report(day)).then(({at,rows,source,sync})=>{
        entry.snap={at,rows,source,sync};entry.at=Date.now();entry.reportError=false;
      }).catch(()=>{entry.reportError=true;}).finally(()=>{
        entry.model=null;entry.requested=true;entry.readingReport=false;
      });
      Promise.all([yard,sona]).then(([ok])=>{
        entry.status=ok?'ready':'error';running--;paint();
      });
    }
  }
  function refresh(){
    if(!owner.isConnected){clearInterval(timer);return;}
    if(document.hidden)return;
    for(const entry of days.values())if(entry.status!=='loading')entry.status='queued';
    paint();
  }
  function invalidate(day){days.set(day,{status:'queued'});paint();}
  function sync(day,snap,locations){
    if(!allowed||!owner.isConnected)return;
    const {at,rows,source,sync:health}=snap;
    days.set(day,{status:'ready',requested:true,at:Date.now(),index:yardIndex(locations),snap:{at,rows,source,sync:health}});
    paint();
  }
  // Sort only positions already read for this board. Sorting never requests a date range.
  function position(row){
    const entry=allowed&&days.get(row.date);
    if(!entry?.index)return '';
    return resolvedYard(entry.index,entry.model,row);
  }
  // Export the entire filter/selection, even when no yard cells are mounted.
  async function exportPositions(rows){
    const positions=new Map();
    if(!allowed)return positions;
    const groups=new Map();
    for(const row of rows){
      if(!eligibleYard(row,sonaOrder(row)))continue;
      if(!groups.has(row.date))groups.set(row.date,[]);
      groups.get(row.date).push(row);
    }
    const all=orders(),queue=groups.entries();
    let failed;
    async function worker(){
      for(const [day,items] of queue){
        if(failed||!owner.isConnected)return;
        try{
          const need=items.some(sonaOrder);
          const [locations,snap]=await Promise.all([read(day),need?report(day):null]);
          if(!Array.isArray(locations)||(need&&!Array.isArray(snap?.rows)))throw Error();
          const index=yardIndex(locations);
          const model=need?sonaDay(day,all,{at:snap.at,rows:snap.rows,source:snap.source,sync:snap.sync},index).byId:null;
          for(const row of items)positions.set(row.id,resolvedYard(index,model,row));
        }catch{failed=day;return;}
      }
    }
    await Promise.all([worker(),worker()]);
    if(failed)throw Error(failed+' 상품차량 위치를 조회하지 못했습니다. 잠시 후 다시 내보내세요.');
    return positions;
  }
  return {slot,invalidate,sync,position,exportPositions,connect(host){if(host){hosts.add(host);paint();if(allowed&&!timer)timer=setInterval(refresh,60000);}}};
}
