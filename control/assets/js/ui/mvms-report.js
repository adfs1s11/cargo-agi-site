import {esc,openModal,loadWorkbookLibrary} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {parseReport,compareReport,unreleasedVehicles,locationOf} from '../core/mvms-report.js';
import {commissionKey} from '../core/mvms-sheet-rows.js';
import {mountPh} from './tesla-ph.js';
import {readYard} from './product-yard.js';
import {yardIndex,yardMatch} from '../core/product-yard.js';

import {transportBrand} from '../core/transport-brands.js';

const sonaOrder=r=>transportBrand(r)==='MBK'||/벤츠|MBK|MERCEDES|BENZ/i.test(r.brand||'')||/SONA|소나/i.test(r.origin||'');
const reportUrl='https://mvms.sonavpckorea.co.kr/report/report_out_req_list.asp';
const formatTime=value=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});
const kstInput=value=>new Date(new Date(value).getTime()+9*3600000).toISOString().slice(0,16);
const cell=value=>esc(value||'—');
function lines(values){return values.filter(Boolean).map(esc).join('<br>')||'—';}
function tableRow(item){
  const {order:o,changes,notes}=item,source=item.row||item.old;
  const slot=o?.formationSlot,turn=slot?.turn||o?.turn;
  const sameNumber=source?.commission&&commissionKey(source.commission)===commissionKey(o?.vin);
  const crew=slot?.driver||o?.driver||(o?'기사 미지정':'배차 미연결');
  return '<tr><td><strong>'+cell(crew)+'</strong><br>'+lines([Number(turn)>0&&turn+'회전',o?.vehicleNo,source?.tp&&'SONA T/P '+source.tp,source?.truck,source?.driver,item.truckCheck,item.driverCheck])+'</td>'+
    '<td><strong>'+cell(o?.vin||source?.vin)+'</strong><br>'+lines([source?.vin!==o?.vin&&o&&source?.vin,source?.commission!==String(o?.vin)&&source?.commission&&(sameNumber?'SONA '+source.commission+' · 앞자리 0 보정 일치':source.commission),o?.model||source?.model])+'</td>'+
    '<td>'+lines([o&&'배차 '+o.date+' · '+(o.destination||'도착지 미입력'),source&&'SONA '+source.day+' · '+(source.destination||'도착지 미입력')])+'</td>'+
    '<td>'+lines([source?.approval&&'승인 '+source.approval,source?.release&&'반출 '+source.release,source?.status])+'</td>'+
    '<td>'+lines([source&&'SONA '+(locationOf(source)||'미입력'),o&&'배차 '+(o.position||'미입력')])+'</td>'+
    '<td>'+lines([...notes.filter(note=>note!=='미출고'),...changes,source?.dealerGroup,source?.note])+'</td></tr>';
}
export function openMvms(day,orders,initial='sona'){
  const refreshMs=30*60*1000;
  let stopRefresh=()=>{};
  const body='<div class="toolbar"><button type="button" class="btn btn-primary" data-sync>구글시트 최신 불러오기</button><button class="btn" data-reload>저장 자료 다시 조회</button><a class="btn btn-ghost" target="_blank" rel="noreferrer noopener" href="'+reportUrl+'">SONA 출고 리포트 열기</a></div>'+
    '<p data-summary aria-live="polite"></p><p data-health role="status"></p><p class="small">자동 조회는 매일 06:05 · 07:05 · 11:05 · 13:05 · 15:05 (한국시간)입니다. 날짜는 딜러도착일 기준이며, 원본에 반출일이 없는 차량만 미출고 목록에 표시합니다.</p><div class="toolbar" data-filters></div><div data-table class="scroll-x"></div>'+
    '<details data-audit><summary>전체 배차 대조 및 변경 내역</summary><div data-audit-body></div></details>'+
    '<details><summary>최신 출고 리포트 등록</summary><p>SONA에서 딜러도착일 시작·종료를 '+esc(day)+'로 맞추고 출고유무와 그 외 조건을 전체로 조회한 뒤 엑셀을 내려받으세요. 반출일이 비어 있으면 미출고로 표시합니다.</p>'+
    '<label>SONA 엑셀 <input data-file type="file" accept=".xls,.xlsx"></label> <label>원본 조회 시각 (한국시간) <input data-time type="datetime-local"></label>'+
    '<p data-preview></p><label><input type="checkbox" data-all>선택한 일자의 전체 조회 결과와 대수를 확인했습니다.</label> <button class="btn btn-primary" data-apply disabled>공유 자료로 반영</button></details><p role="status" data-msg></p>';
  const tabs='<div class="toolbar" role="group" aria-label="출고장 선택"><button type="button" class="btn btn-primary" data-sona aria-pressed="true">벤츠 · SONA</button><button type="button" class="btn" data-ph aria-pressed="false">테슬라 · PH선광</button></div>';
  openModal({title:initial==='ph'?'출고 리포트 조회':'미출고 차량 조회',sub:day+' · 딜러도착일 기준',size:'wide',body:tabs+'<section data-benz>'+body+'</section><section data-tesla hidden></section>',foot:'<button class="btn" data-close>닫기</button>',onClose:()=>stopRefresh(),onMount(el,close){
    const benz=el.querySelector('[data-benz]'),tesla=el.querySelector('[data-tesla]');
    const q=s=>benz.querySelector(s),say=t=>{q('[data-msg]').textContent=t;};
    let ph;
    const buttons=[el.querySelector('[data-sona]'),el.querySelector('[data-ph]')];
    buttons.forEach((btn,i)=>btn.onclick=()=>{
      if(btn.getAttribute('aria-pressed')==='true')return;
      benz.hidden=i===1;tesla.hidden=i===0;
      buttons.forEach(b=>{b.classList.toggle('btn-primary',b===btn);b.setAttribute('aria-pressed',String(b===btn));});
      if(i===1){ph??=mountPh(tesla,day,orders,initial==='ph');ph.load();}
      else if(!snap)reload();
      else scheduledRead();
    });
    let snap=null,locations=[],plan=null,filter='all',auditFilter='attention',busy=false,seq=0,yardFailed=false,closed=false;
    function controls(){
      q('[data-apply]').disabled=busy||!snap||!plan||!q('[data-all]').checked||!q('[data-time]').value;
      q('[data-reload]').disabled=busy;q('[data-sync]').disabled=busy;q('[data-file]').disabled=busy;
    }
    function paint(){
      const index=yardIndex(locations);
      const linked=orders.filter(sonaOrder).map(order=>{
        const y=yardMatch(index,order);
        return {...order,yardVin:y?.vin,position:y?.position&&(!order.position||Date.parse(y.updated_at)>=Date.parse(order.positionUpdatedAt||'1970-01-01'))?y.position:order.position};
      });
      const list=unreleasedVehicles(linked,snap);
      const sync=snap.sync||{};
      const stale=sync.error&&snap.source==='sheet';
      const categories={all:[stale?'이전 반출일 공란':'전체 미출고',list],linked:['배차 연결',list.filter(x=>x.order)],unlinked:['배차 미연결',list.filter(x=>!x.order)]};
      q('[data-summary]').textContent=(snap.at?'미출고 '+list.length+'대 · 선택일 '+snap.rows.length+'건 · '+(snap.source==='sheet'?'구글시트':'저장 보고서')+' 기준 '+formatTime(snap.at):'이 날짜에 등록한 SONA 보고서가 없습니다.')+
        (sync.at?' · 시트 전체 '+sync.total.toLocaleString('ko-KR')+'건 · 마지막 동기화 '+formatTime(sync.at):' · 구글시트 동기화 전')+(yardFailed?' · 현장 위치 조회 지연':'');
      if(stale)q('[data-summary]').textContent='이전 자료 · '+formatTime(snap.at)+' 기준 반출일 공란 '+list.length+'대 · 현재 출고 여부 미확인';
      q('[data-health]').textContent=sync.error?'최근 동기화 실패 · '+sync.error+(stale?' · 현재 출고 여부는 미확인입니다. 최신 불러오기를 다시 시도하세요.':''):sync.running?'서버에서 구글시트를 확인하고 있습니다.':'';
      q('[data-health]').classList.toggle('text-red',!!sync.error);
      const filters=q('[data-filters]');
      filters.innerHTML=snap.at?Object.entries(categories).map(([key,[name,rows]])=>'<button type="button" data-filter="'+key+'" aria-pressed="'+(key===filter)+'" class="btn '+(key===filter?'btn-primary':'btn-ghost')+'">'+name+' '+rows.length+'</button>').join(''):'';
      filters.querySelectorAll('button').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;paint();});
      const rows=categories[filter][1];
      q('[data-table]').innerHTML=rows.length?'<table class="data"><thead><tr>'+['편성 기사 · 회전 · 운송차량','VIN / Commission','일자 · 도착지','출고승인일','상품차량 위치','확인 사항'].map(t=>'<th scope="col">'+t+'</th>').join('')+'</tr></thead><tbody>'+rows.map(tableRow).join('')+'</tbody></table>':(snap.at?'<p>해당하는 미출고 차량이 없습니다.</p>':'');
      const audit=q('[data-audit]');
      audit.hidden=!snap.at;
      function showAudit(){
        if(!audit.open)return;
        const items=compareReport(linked,snap,snap.nearby);
        const groups={attention:['확인 필요',items.filter(x=>x.category==='attention')],matched:['일치',items.filter(x=>x.category==='matched')],unknown:['원본 미확인',items.filter(x=>x.category==='unknown')],source:['배차 미연결',items.filter(x=>x.category==='source')],changes:['변경',items.filter(x=>x.changes.length)]};
        const area=q('[data-audit-body]'),results=groups[auditFilter][1];
        area.innerHTML='<div class="toolbar">'+Object.entries(groups).map(([key,[label,entries]])=>'<button class="btn" type="button" data-group="'+key+'" aria-pressed="'+(auditFilter===key)+'">'+label+' '+entries.length+'</button>').join('')+'</div>'+
          (results.length?'<div class="scroll-x"><table class="data"><thead><tr>'+['편성','VIN / Commission','일자 · 도착지','승인 · 반출','위치','확인 사항'].map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'+results.map(tableRow).join('')+'</tbody></table></div>':'<p>해당 내역이 없습니다.</p>');
        area.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{auditFilter=b.dataset.group;showAudit();});
      }
      audit.ontoggle=showAudit;showAudit();
    }
    async function reload(){
      if(busy)return;busy=true;controls();say('출고 자료 조회 중…');
      try{
        const [s,y]=await Promise.all([workspaceRpc('mm_sona_sheet_view',{p_day:day}),readYard(day).then(rows=>({rows})).catch(()=>({failed:true,rows:[]}))]);
        snap=s;locations=y.rows;yardFailed=y.failed;plan=null;q('[data-all]').checked=false;q('[data-preview]').textContent='';q('[data-file]').value='';
        paint();say('');
      }catch(e){if(snap)paint();say('저장 자료 조회 실패 · '+(snap?.at?'마지막 확인 자료를 표시합니다. ':'')+'다시 조회하세요. '+e.message);}
      finally{busy=false;controls();}
    }
    q('[data-reload]').onclick=reload;
    q('[data-sync]').onclick=async()=>{
      if(busy)return;
      busy=true;controls();say('서버에서 최신 구글시트를 확인하고 있습니다…');
      try{
        await workspaceRpc('mm_sona_sheet_request',{});
        const until=Date.now()+110000;
        while(!closed && Date.now()<until){
          await new Promise(resolve=>setTimeout(resolve,2000));
          if(closed)return;
          const status=await workspaceRpc('mm_sona_sheet_status',{},{timeoutMs:12000});
          if(status.running)continue;
          if(status.error){if(snap){snap.sync=status;paint();}throw Error(status.error);}
          snap=await workspaceRpc('mm_sona_sheet_view',{p_day:day});paint();say('구글시트 조회를 완료했습니다.');return;
        }
        if(!closed)throw Error('서버 응답이 지연됩니다. 저장 자료 다시 조회로 결과를 확인하세요.');
      }catch(e){say('최신 조회 실패 · 기존 자료를 유지합니다. '+e.message);}
      finally{busy=false;controls();}
    };
    q('[data-all]').onchange=q('[data-time]').oninput=controls;
    q('[data-file]').onchange=async e=>{
      const id=++seq,file=e.target.files[0];plan=null;q('[data-all]').checked=false;q('[data-preview]').textContent='';controls();
      if(!file)return;
      try{
        if(file.size>12*1024*1024)throw Error('하루 전체 조회 파일로 나누어 선택하세요.');
        const lib=await loadWorkbookLibrary(),rows=parseReport(await file.arrayBuffer(),lib,day);
        if(id!==seq)return;
        plan=rows;q('[data-time]').value=kstInput(file.lastModified);
        q('[data-preview]').textContent='반영 예정 '+rows.length+'대 · 출고 '+rows.filter(r=>r.release).length+'대 · 미출고 '+rows.filter(r=>!r.release).length+'대';say('');
      }catch(e){if(id===seq)say(e.message);}finally{controls();}
    };
    q('[data-apply]').onclick=async()=>{
      if(busy||!plan||!snap||!q('[data-all]').checked)return;
      busy=true;controls();say('저장 중…');
      try{
        const at=new Date(q('[data-time]').value+':00+09:00').toISOString();
        if(snap.source==='sheet'&&Date.parse(at)<Date.parse(snap.at))throw Error('선택한 엑셀이 최신 시트 조회보다 이전 자료입니다.');
        await workspaceRpc('mm_mvms_report',{p_day:day,p_rows:plan,p_expected:snap.revision,p_at:at});
        snap=await workspaceRpc('mm_sona_sheet_view',{p_day:day});
        plan=null;q('[data-preview]').textContent='';q('[data-file]').value='';q('[data-all]').checked=false;paint();say('출고 자료를 반영했습니다.');
      }catch(e){say(e.message);}finally{busy=false;controls();}
    };
    let nextRead=Date.now()+refreshMs;
    function scheduledRead(){
      if(!el.isConnected){stopRefresh();return;}
      if(benz.hidden||document.hidden||busy||q('[data-file]').files.length||Date.now()<nextRead)return;
      nextRead=Date.now()+refreshMs;
      reload();
    }
    const timer=setInterval(scheduledRead,60000);
    document.addEventListener('visibilitychange',scheduledRead);
    window.addEventListener('hashchange',close,{once:true});
    stopRefresh=()=>{ph?.stop();window.removeEventListener('hashchange',close);closed=true;clearInterval(timer);document.removeEventListener('visibilitychange',scheduledRead);};
    if(initial==='ph')buttons[1].click();
    else reload();
  }});
}
