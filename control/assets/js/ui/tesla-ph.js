import {esc} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {comparePh} from '../core/tesla-ph.js';

const stamp=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'기록 없음';
const lines=(...xs)=>xs.filter(Boolean).map(esc).join('<br>')||'—';
function tr({row,old,other,order:o,notes,label,changes}){
  const r=row||other||old,slot=o?.formationSlot,turn=slot?.turn||o?.turn;
  const state=!row?(other?'다른 일자':'미확인'):row.release?'출고':'미출고';
  return '<tr><td><span class="badge '+(state==='미출고'?'amber':'')+'">'+state+'</span><br>'+
    lines(row?.release,r?.status,r?.code)+'</td><td><b>'+lines(slot?.driver||o?.driver)+'</b><br>'+
    lines(o?.vehicleNo,Number(turn)>0&&turn+'회전',r?.tp&&'T/P '+r.tp)+'</td><td><strong>'+
    lines(r?.vin||o?.vin)+'</strong><br>'+lines(r?.model||o?.model,[r?.option,r?.exterior,r?.interior].filter(Boolean).join(' · '))+
    '</td><td>'+lines(r&&(row?'PH ':other?'타일 ':'이전 ')+r.day+' · '+(r.destination||'미입력'),o&&'배차 '+o.date+' · '+(o.destination||'미입력'))+
    '</td><td>'+lines(r&&[r.yard||'—',r.line||'—',r.cell||'—'].join(' / '))+'</td><td>'+
    lines(row&&o&&'VIN 일치',label,...notes,...changes)+'</td></tr>';
}
export function mountPh(root,day,orders){
  root.innerHTML='<div class="toolbar"><button type="button" class="btn btn-primary" data-latest>구글시트 최신 불러오기</button>'+
    '<button type="button" class="btn" data-read>저장 자료 다시 조회</button></div>'+
    '<p data-message role="status"></p><div data-summary></div><p class="text-red" data-health role="alert"></p>'+
    '<div data-options class="toolbar"></div><div data-results class="scroll-x"></div>'+
    '<p class="small">한국시간 05~17시 매시 5분 자동 조회 · 하루 13회<br>배차판에서 조회한 날짜와 딜러도착일이 같고 출고일이 빈 차량만 미출고로 집계합니다. 배차와의 연결은 VIN 17자리 기준입니다. 다른 일자는 배차판에서 해당 날짜를 조회한 뒤 열어 주세요.</p>';
  const q=s=>root.querySelector(s),say=s=>{q('[data-message]').textContent=s;};
  let snap=null,groups=null,filter='pending',closed=false,busy=false;
  function render(){
    const sync=snap.sync;
    const counts=snap.at?(snap.archived||sync.error?'이전 자료 · ':'')+'선택일 '+snap.current.length+'대 · 출고 '+groups.released.length+'대 · 미출고 '+groups.pending.length+'대':'선택일 자료 없음';
    q('[data-summary]').innerHTML='<strong>'+esc(day)+' · '+counts+'</strong><br>마지막 동기화 '+esc(stamp(sync.at))+
      ' · 전체 시트 '+(sync.at?Number(sync.total)+'대':'—')+(snap.previousAt?' · 변경 비교 '+esc(stamp(snap.previousAt)):' · 이전 조회 없음');
    q('[data-health]').textContent=[sync.error&&'최신 조회 실패 · '+sync.error,snap.archived&&'최신 시트에 선택일이 없어 '+stamp(snap.at)+' 보관 자료를 표시합니다.',
      !snap.at&&'선택한 날짜의 출고 여부를 판단할 수 없습니다.'].filter(Boolean).join(' ');
    const names={pending:'미출고',released:'출고',matched:'VIN 일치',unlinked:'배차 미연결',all:'전체 배차 대조',review:'확인 필요',changes:'변경',nearby:'다른 도착일'};
    q('[data-options]').innerHTML=Object.entries(names).map(([k,label])=>'<button type="button" class="btn '+(filter===k?'btn-primary':'')+'" data-key="'+k+'" aria-pressed="'+(filter===k)+'">'+label+' '+
      ((!snap.at&&k!=='nearby'||k==='changes'&&!snap.previousAt)?'—':groups[k].length)+'</button>').join('');
    q('[data-options]').querySelectorAll('button').forEach(b=>b.onclick=()=>{filter=b.dataset.key;render();});
    const rows=groups[filter];
    const empty=!snap.at&&filter!=='nearby'?'선택일 자료가 없습니다.':filter==='changes'&&!snap.previousAt?'두 번째 정상 조회부터 변경 사항을 확인할 수 있습니다.':
      filter==='pending'?'이 자료에서 출고일이 비어 있는 차량은 없습니다.':'해당 내역이 없습니다.';
    const hint=filter==='all'||filter==='review'?'<p class="small">배차만 있는 건도 포함합니다. VIN이 일치해도 도착지가 불분명하면 확인 대상입니다.</p>':'';
    q('[data-results]').innerHTML=hint+(rows.length?'<table class="data"><thead><tr>'+
      ['출고 · 작업','기사 · 편성','VIN · 차종','딜러도착일 · 도착지','Yard / Line / Cell','대조 · 변경 사항'].map(h=>'<th scope="col">'+h+'</th>').join('')+
      '</tr></thead><tbody>'+rows.map(tr).join('')+'</tbody></table>':'<p>'+empty+'</p>');
  }
  async function load(fresh=false){
    if(closed||busy)return;
    busy=true;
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
          groups=next;snap=data;render();
        }
        if(!data.sync.running){
          say(data.sync.error?(data.sync.at?'마지막 정상 자료를 유지합니다.':'동기화되지 않았습니다.'):fresh?'최신 시트 확인 완료':'');
          break;
        }
        if(Date.now()>=until)throw Error('서버 응답 시간 초과');
        say('원본 확인 중 · 완료 후 자동으로 표시합니다.');
        await new Promise(r=>setTimeout(r,2500));
      }
    }catch(e){
      if(!closed)say((/timeout|시간 초과/i.test(e.message)?'조회 시간 초과':/권한|로그인/.test(e.message)?'직원 로그인과 조회 권한을 확인하세요.':'서버 연결을 확인하세요.')+
        (snap?.at?' · 마지막 정상 자료를 표시합니다.':'')+' 저장 자료 다시 조회를 눌러 주세요.');
    }finally{busy=false;q('[data-read]').disabled=q('[data-latest]').disabled=false;}
  }
  q('[data-read]').onclick=()=>load();
  q('[data-latest]').onclick=()=>load(true);
  const timer=setInterval(()=>{if(!document.hidden&&!root.hidden&&root.isConnected)load();},5*60000);
  return {load,stop(){closed=true;clearInterval(timer);}};
}
