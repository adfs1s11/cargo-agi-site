import {workspaceRpc,workspaceProfile,supabaseMode} from '../core/supabase-session.js';
import {ensureWorkspaceStores} from '../core/supabase-cloud.js';
import {esc,exportXlsx} from '../core/utils.js';
export const channelNames={unset:'미지정',sms:'회사 문자',external:'고객사 자체 프로그램',internal:'사내 처리'};
export function bindTripDesk(host,{redraw,day,state}){
 const admin=workspaceProfile()?.role==='admin';
 host.innerHTML='<h3>기사 출발·도착 확인</h3><button class="btn" data-refresh>기사 운행 기록 조회</button> <button class="btn" data-exchange disabled>자체 프로그램용 운행 내역 엑셀</button><div data-events role="status"></div><details><summary>거래처·브랜드별 안내 방식</summary><div data-rules></div>'+
 (admin?'<label>오더 거래처<input class="input" list="channel-clients" maxlength="200" placeholder="등록할 거래처명" data-client><datalist id="channel-clients" data-clients></datalist></label><label>브랜드<input class="input" list="channel-brands" maxlength="200" placeholder="공란은 전체 브랜드" data-make><datalist id="channel-brands" data-brands></datalist></label><label>안내 방식<select class="select" data-channel>'+Object.entries(channelNames).map(([v,k])=>'<option value="'+v+'">'+k+'</option>').join('')+'</select></label><button class="btn" data-save>안내 방식 저장</button>':'')+'<p data-msg role="status"></p></details>';
 const el=s=>host.querySelector('[data-'+s+']');let rules=[],seq=0,events=[];
 function channel(row){return (rules.find(r=>r.customer===row.customer&&r.brand&&r.brand===row.brand)||rules.find(r=>r.customer===row.customer&&!r.brand))?.channel||'unset';}
 const externalRows=()=>events.filter(r=>r.channel==='external'&&channel({customer:r.customer,brand:r.brand})==='external');
 el('exchange').onclick=()=>{const rows=externalRows();if(rows.length)exportXlsx({'운행 기록':[['운송 ID','운송일','거래처','브랜드','차대번호','출발지','도착지','출발 시각','도착 시각'],...rows.map(r=>{const [vin,,origin,destination]=JSON.parse(r.scope);return [r.order,day(),r.customer,r.brand,vin,origin,destination,r.departed,r.arrived||''];})]},'외부연동_운행기록_'+day()+'.xlsx');};
 function show(next){rules=next;el('exchange').disabled=!externalRows().length;el('rules').innerHTML=rules.map(r=>'<p>'+esc(r.customer)+' · '+esc(r.brand||'전체 브랜드')+' · '+esc(channelNames[r.channel])+'</p>').join('')||'지정한 거래처가 없습니다.';redraw();}
 if(admin){
  let catalogReady=false,loading=false;
  const panel=host.querySelector('details');
  panel.ontoggle=async()=>{
   if(!panel.open||catalogReady||loading)return;
   loading=true;el('msg').textContent='거래처와 브랜드 목록을 확인하고 있습니다…';
   try{
    if(supabaseMode())await ensureWorkspaceStores(['dispatch']);
    if(!host.isConnected)return;
    const clients=[...new Set(state.dispatch.map(r=>r.customer).filter(Boolean))].sort();
    el('clients').innerHTML=clients.map(c=>'<option>'+esc(c)+'</option>').join('');
    updateBrandOptions();catalogReady=true;el('msg').textContent='';
   }catch(error){el('msg').textContent=error.message+' · 닫았다 다시 열면 목록을 재조회합니다.';}
   finally{loading=false;}
  };
  function updateBrandOptions(){el('brands').innerHTML='<option value="">전체 브랜드</option>'+[...new Set(state.dispatch.filter(r=>r.customer===el('client').value).map(r=>r.brand).filter(Boolean))].sort().map(b=>'<option>'+esc(b)+'</option>').join('');}
  el('client').onchange=()=>{el('make').value='';updateBrandOptions();el('make').onchange();};
  el('make').onchange=()=>{el('channel').value=rules.find(r=>r.customer===el('client').value&&r.brand===el('make').value)?.channel||'unset';};el('client').onchange();
  el('save').onclick=async()=>{const b=el('save');b.disabled=true;try{show(await workspaceRpc('mm_transport_channels',{p_customer:el('client').value,p_brand:el('make').value,p_channel:el('channel').value}));el('msg').textContent='저장했습니다.';}catch(e){el('msg').textContent=e.message;}finally{b.disabled=false;}};
 }
 async function refresh(){const ticket=++seq;el('events').textContent='조회 중…';try{const rows=await workspaceRpc('mm_staff_driver_trips',{p_day:day()});if(ticket!==seq)return;events=rows;el('exchange').disabled=!externalRows().length;redraw();
  el('events').innerHTML=rows.length?'<div class="table-scroll"><table class="data"><tr><th>VIN</th><th>기사</th><th>거래처 / 도착지</th><th>출발</th><th>도착</th></tr>'+rows.map(r=>{const [vin,customer,,destination]=JSON.parse(r.scope);const time=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'운송 중';return '<tr>'+[vin,state.drivers.find(d=>d.id===r.driver)?.name||r.driver,customer+' / '+destination,time(r.departed),time(r.arrived)].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';}).join('')+'</table></div>':'해당 운송일에 기사가 기록한 출발·도착이 없습니다.';
 }catch(e){if(ticket===seq)el('events').textContent=e.message;}}
 el('refresh').onclick=refresh;
 workspaceRpc('mm_transport_channels').then(show).catch(e=>el('msg').textContent=e.message);
 return {reset(){seq++;events=[];el('exchange').disabled=true;el('events').textContent='선택한 운송일의 기록을 조회하세요.';},channel,departed(row){return events.some(r=>r.order===row.id&&r.departed&&r.driver===row.driverId&&JSON.stringify(JSON.parse(r.scope))===JSON.stringify([row.vin,row.customer,row.origin,row.destination].map(v=>v??null)));}};
}
