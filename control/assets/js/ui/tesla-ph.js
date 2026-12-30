import {sourceHealth} from '../core/board-shipping.js';
import {esc} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {comparePh} from '../core/tesla-ph.js';

const stamp=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'기록 없음';
const lines=(...xs)=>xs.filter(Boolean).map(esc).join('<br>')||'—';
function tr({row,old,other,order:o,notes,label,changes,duplicate},locations){
  const r=row||other||old,slot=o?.formationSlot,turn=slot?.turn||o?.turn;
  const state=!row?(other?'다른 일자':'미확인'):row.release?'출고':'미출고';
  const field=locations.get(row?.vin||o?.vin);
  const position=field?.position;
  const crew=slot?.driver||o?.driver||(duplicate?'배차 중복':o?'기사 미지정':row?'배차 미연결':'—');
  return '<tr><td><strong>'+lines(crew)+'</strong><br>'+
    lines([Number(turn)>0&&turn+'회전',o?.vehicleNo].filter(Boolean).join(' · '),r?.tp&&'PH T/P '+r.tp)+'</td><td><strong>'+
    lines(r?.vin||o?.vin)+'</strong><br>'+lines(r?.model||o?.model,[r?.option,r?.exterior,r?.interior].filter(Boolean).join(' · '))+
    '</td><td>'+lines(o&&'배차 '+o.date+' · '+(o.destination||'미입력'),r&&(row?'PH ':other?'다른 일자 ':'이전 ')+r.day+' · '+(r.destination||'미입력'))+
    '</td><td><span class="badge '+(state==='미출고'?'amber':'')+'">'+state+'</span><br>'+
    lines(row?.release,[r?.status,r?.code].filter(Boolean).join(' · '))+'</td><td>'+lines(r&&'PH '+[r.yard||'—',r.line||'—',r.cell||'—'].join(' / '),
      (o||position)&&'현장 '+(position||'미입력'))+'</td><td>'+lines(row&&o&&'VIN 일치',label,...notes,...changes)+'</td></tr>';
}
// This device preference contains no login details.
const deviceKey='mnm.ph.localReport.v1';
function bindPhReport(root,day,webUrl){
  const link=root.querySelector('[data-ph-link]');
  const mode=root.querySelector('[data-ph-local]');
  const direct=root.querySelector('[data-ph-web]');
  const message=root.querySelector('[data-ph-help]');
  if(!link||!mode||!direct||!message)return;
  const enabled=/^\d{4}-\d{2}-\d{2}$/.test(day)&&/Windows/i.test(navigator.userAgent);
  mode.closest('label').hidden=!enabled;
  try{mode.checked=enabled&&localStorage.getItem(deviceKey)==='1';}catch{}
  function update(){
    const local=enabled&&mode.checked;
    link.href=local?'mnm-ph-report://open/'+day:webUrl;
    if(local)link.removeAttribute('target');else link.target='_blank';
    direct.hidden=!local;
    message.hidden=!local;
    link.title=local?'이 PC의 전용 창으로 '+day+' 딜러도착일 조회':'PH선광 사이트에서 직접 확인';
  }
  mode.onchange=()=>{
    try{localStorage.setItem(deviceKey,mode.checked?'1':'0');}catch{}
    update();
  };
  update();
}

export function mountPh(root,day,orders,view,positions){
  root.innerHTML='<div class="toolbar"><button type="button" class="btn btn-primary" data-latest>구글시트 최신 불러오기</button>'+
    '<button type="button" class="btn" data-read>저장 자료 다시 조회</button>'+
    '<a class="btn" data-ph-link href="https://phspdi.com/" target="_blank" rel="noopener noreferrer">PH선광 출고 리포트 열기</a></div>'+
    '<div class="row"><label class="check"><input type="checkbox" data-ph-local> 이 PC에서 PH선광 자동 로그인 사용</label> <a data-ph-web hidden target="_blank" rel="noreferrer noopener" href="https://phspdi.com/">일반 창으로 열기</a></div>'+
    '<p data-ph-help class="small muted" hidden>PH선광 전용 연결 프로그램을 설치한 PC에서 사용하세요. 열기 요청을 허용하면 선택일로 조회합니다. 창이 열리지 않으면 일반 창을 이용하세요.</p>'+
    '<p data-message role="status"></p><div data-scope></div><p data-summary aria-live="polite"></p><p class="text-red" data-health role="alert"></p>'+
    '<p class="small">매일 05~17시 매시 5분 자동 조회 · 한국시간 기준 13회 · 딜러도착일로 조회하고 출고일 공란만 미출고로 표시합니다.</p>'+
    '<div data-regions></div><div data-options class="toolbar" role="group" aria-label="PH선광 출고 목록"></div>'+
    '<details data-ph-audit><summary>전체 배차 대조 및 변경 내역</summary>'+
    '<p class="small">VIN 17자리로 대조합니다. 배차만 있는 차량은 원본 미확인으로 구분합니다. VIN이 일치해도 미출고 또는 도착지가 불분명하면 확인이 필요합니다.</p>'+
    '<div data-groups class="toolbar" role="group" aria-label="PH선광 대조 조건"></div><div data-audit-list class="scroll-x"></div></details>'+
    '<div data-results class="scroll-x"></div>';
  const q=s=>root.querySelector(s),say=s=>{q('[data-message]').textContent=s;};
  let snap=null,groups=null,filter='pending',auditFilter='review',closed=false,busy=false;
  let locations=new Map(),yardFailed=false,version=0;
  bindPhReport(root,day,'https://phspdi.com/');
  const audit=q('[data-ph-audit]');
  function list(target,key){
    const rows=view.subset(groups[key]);
    const empty=!snap.at&&key!=='nearby'?'선택일 자료가 없습니다.':key==='changes'&&!snap.previousAt?'두 번째 정상 조회부터 변경 사항을 확인할 수 있습니다.':
      key==='pending'?'해당하는 미출고 차량이 없습니다.':'해당 내역이 없습니다.';
    target.innerHTML=rows.length?'<table class="data"><thead><tr>'+
      ['편성 기사 · 회전 · 운송차량','VIN · 차종','일자 · 도착지','출고일 · 작업상태','상품차량 위치 · Yard / Line / Cell','확인 사항'].map(h=>'<th scope="col">'+h+'</th>').join('')+
      '</tr></thead><tbody>'+rows.map(item=>tr(item,locations)).join('')+'</tbody></table>':'<p>'+empty+'</p>';
  }
  function buttons(area,names,selected,select){
    area.innerHTML=Object.entries(names).map(([k,label])=>'<button type="button" class="btn '+(selected===k?'btn-primary':'btn-ghost')+'" data-key="'+k+'" aria-pressed="'+(selected===k)+'">'+label+' '+
      ((!snap.at&&k!=='nearby'||k==='changes'&&!snap.previousAt)?'—':view.subset(groups[k]).length)+'</button>').join('');
    area.querySelectorAll('button').forEach(b=>b.onclick=()=>select(b.dataset.key));
  }
  function showAudit(){
    if(!groups)return;
    view.controls(q('[data-regions]'),groups[audit.open?auditFilter:filter],render);
    if(!audit.open)return;
    buttons(q('[data-groups]'),{review:'확인 필요',matched:'VIN 일치',unknown:'원본 미확인',unlinked:'배차 미연결',changes:'변경',nearby:'다른 도착일',all:'전체 배차 대조'},auditFilter,k=>{
      auditFilter=k;showAudit();
    });
    list(q('[data-audit-list]'),auditFilter);
  }
  audit.ontoggle=()=>{
    q('[data-results]').hidden=audit.open;
    showAudit();
  };
  let failed=false;
  function render(){
    const sync=snap.sync;
    const status=failed?'조회 실패':!snap.at?'자료 없음':sync.error?'수집 오류':snap.archived?'이전 자료':sync.running?'수집 중':sourceHealth('PH선광',day,snap,Date.now());
    view.publish(1,groups.pending,status,snap.at,yardFailed?'위치 확인 필요':'',locations);
    if(root.hidden)return;
    view.info(q('[data-scope]'),1);
    const counts=(snap.at?(status?'이전 자료 · ':'')+'당사 전국 '+groups.report.length+'대 · 출고 '+groups.released.length+'대':'선택일 자료 없음')+
      (groups.returns.length?' · PH선광 회송 '+groups.returns.length+'건 제외':'');
    q('[data-summary]').innerHTML='<strong>'+esc(day)+' · '+counts+'</strong><br>마지막 동기화 '+esc(stamp(sync.at))+
      ' · 전체 시트 '+(sync.at?Number(sync.total)+'대':'—')+(snap.previousAt?' · 변경 비교 '+esc(stamp(snap.previousAt)):' · 이전 조회 없음');
    q('[data-health]').textContent=[status==='자료 지연'&&'90분 초과 · 이전 자료 표시 중 · 종합 합계 제외',sync.error&&'최신 조회 실패 · '+sync.error,snap.archived&&'최신 시트에 선택일이 없어 '+stamp(snap.at)+' 보관 자료를 표시합니다.',
      !snap.at&&'선택한 날짜의 출고 여부를 판단할 수 없습니다.',yardFailed&&'현장 위치 조회 지연 · PH선광 위치는 조회 가능합니다.'].filter(Boolean).join(' ');
    const names={pending:'전체 미출고',linked:'미출고 · 배차 연결',missing:'미출고 · 배차 미연결'};
    if(groups.conflict.length)names.conflict='미출고 · 배차 중복';
    else if(filter==='conflict')filter='pending';
    buttons(q('[data-options]'),{...names,report:'PH선광 리포트',released:'출고'},filter,k=>{audit.open=false;filter=k;render();});
    list(q('[data-results]'),filter);
    showAudit();
  }
  async function readPositions(){
    const request=++version;
    let rows;
    try{rows=await positions();}
    catch{rows=null;}
    if(closed||version!==request)return;
    yardFailed=!Array.isArray(rows);
    locations=new Map((yardFailed?[]:rows).map(r=>[String(r.vin||'').trim().toUpperCase(),r]));
    if(snap)render();
  }
  async function load(fresh=false){
    if(closed||busy)return;
    busy=true;
    void readPositions();
    q('[data-read]').disabled=q('[data-latest]').disabled=true;
    say(fresh?'구글시트 원본을 확인하고 있습니다…':'저장 자료 조회 중…');
    try{
      if(fresh)await workspaceRpc('mm_tesla_ph_request',{});
      const until=Date.now()+110000;
      while(!closed){
        const data=await workspaceRpc('mm_tesla_ph_view',{p_day:day},{timeoutMs:15000});
        if(closed)return;
        if(!data.sync.running||!snap){
          const next=comparePh(day,orders,data);
          const ours=new Set(view.partition(1,next.report));
          for(const key of Object.keys(next))next[key]=next[key].filter(item=>!item.row||ours.has(item));
          failed=false;groups=next;snap=data;render();
        }
        if(!data.sync.running){
          say(data.sync.error?(data.sync.at?'마지막 정상 자료를 유지합니다.':'동기화되지 않았습니다.'):sourceHealth('PH선광',day,data,Date.now())?'원본 시각을 확인하세요.':fresh?'최신 시트 확인 완료':'');
          break;
        }
        if(Date.now()>=until)throw Error('서버 응답 시간 초과');
        say('원본 확인 중 · 완료 후 자동으로 표시합니다.');
        await new Promise(r=>setTimeout(r,2500));
      }
    }catch(e){
      failed=true;
      if(snap)render();else view.publish(1,[],'조회 실패');
      if(!closed)say((/timeout|시간 초과/i.test(e.message)?'조회 시간 초과':/권한|로그인/.test(e.message)?'직원 로그인과 조회 권한을 확인하세요.':'서버 연결을 확인하세요.')+
        (snap?.at?' · 마지막 정상 자료를 표시합니다.':'')+' 저장 자료 다시 조회를 눌러 주세요.');
    }finally{busy=false;q('[data-read]').disabled=q('[data-latest]').disabled=false;}
  }
  q('[data-read]').onclick=()=>load();
  q('[data-latest]').onclick=()=>load(true);
  const timer=setInterval(()=>{if(!document.hidden&&(!root.hidden||view.visible())&&root.isConnected)load();},5*60000);
  return {load,show(fromOverview){
    if(fromOverview){audit.open=false;q('[data-results]').hidden=false;filter='pending';}
    if(snap)render();
    if(!fromOverview||!snap||failed)load();
  },stop(){closed=true;clearInterval(timer);}};
}
