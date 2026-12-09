import {esc,openModal,loadWorkbookLibrary} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {parseReport,unreleasedVehicles,locationOf} from '../core/mvms-report.js';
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
  const {order:o,row:source,changes,notes}=item;
  const slot=o?.formationSlot,turn=slot?.turn||o?.turn;
  const crew=slot?.driver||o?.driver||(o?'기사 미지정':'배차 미연결');
  return '<tr><td><strong>'+cell(crew)+'</strong><br>'+lines([Number(turn)>0&&turn+'회전',o?.vehicleNo,source?.tp&&'SONA T/P '+source.tp,source?.truck,source?.driver,item.truckCheck,item.driverCheck])+'</td>'+
    '<td><strong>'+cell(o?.vin||source?.vin)+'</strong><br>'+lines([source?.vin!==o?.vin&&o&&source?.vin,source?.commission!==o?.vin&&source?.commission,o?.model])+'</td>'+
    '<td>'+lines([o&&'배차 '+o.date+' · '+(o.destination||'도착지 미입력'),source&&'SONA '+source.day+' · '+(source.destination||'도착지 미입력')])+'</td>'+
    '<td>'+cell(source.approval)+'</td>'+
    '<td>'+lines([source&&'SONA '+(locationOf(source)||'미입력'),o&&'배차 '+(o.position||'미입력')])+'</td>'+
    '<td>'+lines([...notes.filter(note=>note!=='미출고'),...changes])+'</td></tr>';
}
export function openMvms(day,orders){
  const refreshMs=30*60*1000;
  let stopRefresh=()=>{};
  const body='<div class="toolbar"><a class="btn btn-ghost" target="_blank" rel="noreferrer noopener" href="'+reportUrl+'">SONA 출고 리포트 열기</a><button class="btn" data-reload>저장 자료 다시 조회</button></div>'+
    '<p data-summary aria-live="polite"></p><p class="small">당일 SONA 원본은 연동 PC에서 30분마다 조회합니다. 이 화면에는 마지막으로 반영된 원본의 조회 시각이 표시됩니다.</p><div class="toolbar" data-filters></div><div data-table class="scroll-x"></div>'+
    '<details><summary>최신 출고 리포트 등록</summary><p>SONA에서 딜러도착일 시작·종료를 '+esc(day)+'로 맞추고 출고유무와 그 외 조건을 전체로 조회한 뒤 엑셀을 내려받으세요. 반출일이 비어 있으면 미출고로 표시합니다.</p>'+
    '<label>SONA 엑셀 <input data-file type="file" accept=".xls,.xlsx"></label> <label>원본 조회 시각 (한국시간) <input data-time type="datetime-local"></label>'+
    '<p data-preview></p><label><input type="checkbox" data-all>선택한 일자의 전체 조회 결과와 대수를 확인했습니다.</label> <button class="btn btn-primary" data-apply disabled>공유 자료로 반영</button></details><p role="status" data-msg></p>';
  openModal({title:'미출고 차량 조회',sub:day+' · 벤츠 / SONA · 딜러도착일 기준',size:'wide',body,foot:'<button class="btn" data-close>닫기</button>',onClose:()=>stopRefresh(),onMount(el){
    const q=s=>el.querySelector(s),say=t=>{q('[data-msg]').textContent=t;};
    let snap=null,locations=[],plan=null,filter='all',busy=false,seq=0,yardFailed=false;
    function controls(){
      q('[data-apply]').disabled=busy||!snap||!plan||!q('[data-all]').checked||!q('[data-time]').value;
      q('[data-reload]').disabled=busy;q('[data-file]').disabled=busy;
    }
    function paint(){
      const index=yardIndex(locations);
      const list=unreleasedVehicles(orders.filter(sonaOrder).map(order=>{
        const y=yardMatch(index,order);
        return {...order,yardVin:y?.vin,position:y?.position&&(!order.position||Date.parse(y.updated_at)>=Date.parse(order.positionUpdatedAt||'1970-01-01'))?y.position:order.position};
      }),snap);
      const categories={all:['전체 미출고',list],linked:['배차 연결',list.filter(x=>x.order)],unlinked:['배차 미연결',list.filter(x=>!x.order)]};
      const today=kstInput(Date.now()).slice(0,10);
      const stale=day===today&&snap.at&&Date.now()-Date.parse(snap.at)>refreshMs;
      q('[data-summary]').textContent=(snap.at?'미출고 '+list.length+'대 · SONA 원본 '+formatTime(snap.at)+' 기준':'이 날짜에 등록한 SONA 보고서가 없습니다.')+(stale?' · 원본 조회 후 30분 경과':'')+(yardFailed?' · 현장 위치 조회 지연':'');
      const filters=q('[data-filters]');
      filters.innerHTML=snap.at?Object.entries(categories).map(([key,[name,rows]])=>'<button type="button" data-filter="'+key+'" aria-pressed="'+(key===filter)+'" class="btn '+(key===filter?'btn-primary':'btn-ghost')+'">'+name+' '+rows.length+'</button>').join(''):'';
      filters.querySelectorAll('button').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;paint();});
      const rows=categories[filter][1];
      q('[data-table]').innerHTML=rows.length?'<table class="data"><thead><tr>'+['편성 기사 · 회전 · 운송차량','VIN / Commission','일자 · 도착지','출고승인일','상품차량 위치','확인 사항'].map(t=>'<th scope="col">'+t+'</th>').join('')+'</tr></thead><tbody>'+rows.map(tableRow).join('')+'</tbody></table>':(snap.at?'<p>해당하는 미출고 차량이 없습니다.</p>':'');
    }
    async function reload(){
      if(busy)return;busy=true;controls();say('출고 자료 조회 중…');
      try{
        const [s,y]=await Promise.all([workspaceRpc('mm_mvms_report',{p_day:day}),readYard(day).then(rows=>({rows})).catch(()=>({failed:true,rows:[]}))]);
        snap=s;locations=y.rows;yardFailed=y.failed;plan=null;q('[data-all]').checked=false;q('[data-preview]').textContent='';q('[data-file]').value='';
        paint();say('');
      }catch(e){if(snap)paint();say('저장 자료 조회 실패 · '+(snap?.at?'마지막 확인 자료를 표시합니다. ':'')+'다시 조회하세요. '+e.message);}
      finally{busy=false;controls();}
    }
    q('[data-reload]').onclick=reload;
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
        snap=await workspaceRpc('mm_mvms_report',{p_day:day,p_rows:plan,p_expected:snap.revision,p_at:new Date(q('[data-time]').value+':00+09:00').toISOString()});
        plan=null;q('[data-preview]').textContent='';q('[data-file]').value='';q('[data-all]').checked=false;paint();say('출고 자료를 반영했습니다.');
      }catch(e){say(e.message);}finally{busy=false;controls();}
    };
    let nextRead=Date.now()+refreshMs;
    function scheduledRead(){
      if(!el.isConnected){stopRefresh();return;}
      if(document.hidden||busy||q('[data-file]').files.length||Date.now()<nextRead)return;
      nextRead=Date.now()+refreshMs;
      reload();
    }
    const timer=setInterval(scheduledRead,60000);
    document.addEventListener('visibilitychange',scheduledRead);
    stopRefresh=()=>{clearInterval(timer);document.removeEventListener('visibilitychange',scheduledRead);};
    reload();
  }});
}
