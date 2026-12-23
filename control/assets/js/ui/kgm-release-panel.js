import {esc} from '../core/utils.js';
import {parseRelease,steps} from '../core/kgm-release.js';
const when=t=>t?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'—';
const action={new:'신규 배차',bind:'기존 연결',same:'변경 없음',hold:'확인 필요',update:'작업 반영',finish:'배송 완료'};
const states={queued:'발송 대기',sending:'접수 중',accepted:'접수 완료',delivered:'전달 완료',failed:'접수 실패',delivery_failed:'전달 실패',unknown:'접수 미확인',blocked:'발송 보류',unchecked:'결과 미확인'};
export function stageCell(row){
 if(!row)return '<span class="kgm-subtle">기본자료 미연결</span>';
 if(row.option==null)return '<span class="kgm-subtle">작업 현황 대기</span>';
 return '<div class="kr-steps">'+steps(row).map(({label,time,active,skip})=>'<span class="'+(skip?'skip':time?'done':active?'current':'')+'" title="'+esc(time.replace('T',' '))+'">'+label+(skip?' 생략':time?'완료':active?' 진행':'')+'<small>'+(time?esc(time.slice(5,16).replace('T',' ')):skip?'미장착':active?'시각 대기':'—')+'</small></span>').join('')+'</div>';
}
export function showRelease({view,day,mode,shell,workerCall,stopWorker,call,load,summary,canMap}){
 const gate=mode==='gate',base=mode==='base';
 const tabs=gate?'':'<div class="kr-tabs">'+[['base','1 · 기본 배차 생성'],['work','2 · 작업 현황 갱신']].map(([id,label])=>'<a class="btn '+(mode===id?'btn-primary':'btn-ghost')+'" data-link href="#/kgm-import?date='+day+'&amp;release='+id+'">'+label+'</a>').join('')+'</div>';
 const history=(summary.history||[]).map(r=>'<li>'+esc(when(r.at))+' · '+(r.upload==='base'?'기본':'작업')+' · 반영 '+Number(r.applied)+'건 / 유지·보류 '+Number(r.skipped)+'건</li>').join('');
 shell('<section class="kgm-panel kr">'+tabs+'<h3>'+esc(day)+' · '+(gate?'출문 문자 승인':base?'출고차량 리스트':'출고차량 작업 현황')+'</h3><p class="kr-description">'+(gate?'기사 앱 출발 보고와 전산 출문을 모두 대조합니다. 관리자가 승인한 차량만 고객 연락처로 전송합니다. 고객 번호가 없으면 보류하며 인수자 번호는 사용하지 않습니다.':base?'선택한 운송일에 배차를 만듭니다. 이전 출고분도 포함하며 기존 배차와 수기 수정은 유지합니다.':'계약번호·차대번호·모델·출고일이 일치하는 차량만 갱신합니다. 시각이 없으면 이전 기록을 유지합니다.')+'</p><div data-kr-body></div><p role="status" data-kr-status></p><div data-kr-list></div>'+(history&&!gate?'<details><summary>최근 업로드 이력</summary><ul>'+history+'</ul></details>':'')+'</section>');
 const root=view.querySelector('.kr'),get=s=>root.querySelector(s),body=get('[data-kr-body]'),list=get('[data-kr-list]'),status=get('[data-kr-status]');
 let busy=false;
 const run=fn=>async()=>{if(busy||!root.isConnected)return;busy=true;root.setAttribute('aria-busy','true');try{await fn()}catch(e){status.textContent=e.message||'다시 조회하세요.'}finally{busy=false;root.removeAttribute('aria-busy')}};
 const table=(h,rows)=>'<div class="kr-scroll"><table class="data"><thead><tr>'+h.map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
 if(gate){
  let data;
  const refresh=async()=>{
   status.textContent='출문 일시와 기사 보고 확인 중…';data=await call({op:'gate'});
   const byId=new Map(summary.orders.map(r=>[r.id,r]));
   const rows=data.rows.filter(x=>byId.has(x.id)).sort((a,b)=>Number(!!(a.state||a.reason))-Number(!!(b.state||b.reason)));
   const targets=rows.filter(r=>!r.state&&!r.reason);
   status.textContent='연결 '+rows.length+'대 · 발송 가능 '+targets.length+'대 · 발송 대상은 직접 선택하세요.';
   body.innerHTML='<div class="kr-tools"><label>야간 보류 시작 <input type="time" id="kr-quiet" value="'+esc(data.quiet)+'"></label><label>다음 날 발송 시작 <input type="time" id="kr-resume" value="'+esc(data.resume)+'"></label><button class="btn" id="kr-policy">시간 저장</button><button class="btn" id="kr-reload">다시 조회</button></div><p>문자 예시　[M&amp;M통운] KGM 차량이 출문했습니다. 차종 · 차대번호 끝 4자리 · 출문 일시</p><div class="kr-tools"><label><input type="checkbox" id="kr-all"> 발송 가능 전체</label><button type="button" class="btn btn-primary" id="kr-send" disabled>선택 0건 승인</button></div>';
   list.innerHTML=table(['선택','차종 / 차대번호','고객 / 수신처','기사 앱 출발','전산 출문','발송 결과·사유'],rows.map(x=>{
    const o=byId.get(x.id);return '<tr><td>'+(!x.reason&&!x.state?'<input type="checkbox" data-target="'+esc(x.id)+'" aria-label="'+esc(o.chassis)+' 선택">':'—')+'</td><td>'+esc(o.model)+' · '+esc(o.chassis)+'</td><td>'+esc(o.customerName)+'<br>'+esc(x.phone||'번호 확인')+'</td><td>'+esc(when(x.app))+'</td><td>'+esc((x.gate||'—').replace('T',' '))+'</td><td>'+esc(states[x.state]||x.reason||'발송 가능')+(x.state==='queued'?' · '+esc(when(x.due))+' <button class="btn" data-cancel="'+esc(x.id)+'">예약 취소</button>':x.state?' · '+esc(when(x.updated)):'')+'</td></tr>'}));
   const picks=()=>targets.filter(x=>get('[data-target="'+x.id+'"]')?.checked);
   const change=()=>{const n=picks().length;get('#kr-send').disabled=!n;get('#kr-send').textContent='선택 '+n+'건 출문 문자 승인';get('#kr-all').checked=n>0&&n===targets.length};
   list.onchange=change;
   get('#kr-all').onchange=e=>{list.querySelectorAll('[data-target]').forEach(b=>b.checked=e.target.checked);change()};
   get('#kr-reload').onclick=run(refresh);
   get('#kr-policy').onclick=run(async()=>{if(!confirm('전체 운송일의 발송 시간과 기존 대기 건에도 반영합니다. 저장할까요?'))return;await call({op:'policy',quiet:get('#kr-quiet').value,resume:get('#kr-resume').value});await refresh()});
   for(const b of list.querySelectorAll('[data-cancel]'))b.onclick=run(async()=>{if(confirm('선택한 예약을 취소할까요?')){await call({op:'cancel',id:b.dataset.cancel});await refresh()}});
   get('#kr-send').onclick=run(async()=>{
    const items=picks().map(({id,key})=>({id,key}));if(!items.length)return;
    if(data.quiet!==get('#kr-quiet').value||data.resume!==get('#kr-resume').value)throw Error('시간을 먼저 저장하세요.');
    if(!confirm(day+' 운송 '+items.length+'건에 유료 출문 문자를 발송할까요? '+data.quiet+'부터 다음 날 '+data.resume+' 전까지는 보류됩니다.'))return;
    get('#kr-send').disabled=true;status.textContent='발송 대상 재검증 중…';
    const result=await call({op:'queue',items,quiet:data.quiet,resume:data.resume});await refresh();
    status.textContent='승인 '+result.queued+'건 · 발송 예정 '+when(result.due)+' · 다시 조회로 결과를 확인하세요.';
   });
  };run(refresh)();return;
 }
 body.innerHTML=(base?'<div class="kr-note">주소 변환표 '+(summary.mapped?Number(summary.mapped)+'건 · '+esc(when(summary.mapTime)):'미연결 · 원주소 유지')+(canMap?' <button class="btn" id="kr-map">변환표 갱신</button>':'')+'</div>':'')+'<div class="kr-tools"><label class="btn">엑셀 선택 <input type="file" id="kr-file" accept=".xlsx,.xls"></label><select aria-label="시트 선택" id="kr-tab" hidden></select>'+(!base?'<label><input type="checkbox" id="kr-hidden"> 숨김행도 작업 시각 대조</label>':'')+'<button class="btn" id="kr-preview" disabled>미리보기</button></div>';
 let sha='',file;
 const clear=()=>{list.replaceChildren();status.textContent=''};
 const picker=get('#kr-file'),tab=get('#kr-tab'),hidden=get('#kr-hidden'),preview=get('#kr-preview');
 if(get('#kr-map'))get('#kr-map').onclick=run(async()=>{clear();status.textContent='주소 변환표 확인 중…';await canMap();await load()});
 tab.onchange=clear;if(hidden)hidden.onchange=clear;
 picker.onchange=run(async()=>{
  clear();file=picker.files[0];preview.disabled=true;tab.hidden=true;if(!file)return;
  if(file.size>30*1024*1024)throw Error('30MB 이하의 엑셀을 선택하세요.');
  stopWorker();status.textContent='시트 확인 중…';const bytes=await file.arrayBuffer();
  sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
  const result=await workerCall('open',{bytes});
  tab.innerHTML=result.sheets.map(t=>'<option>'+esc(t)+'</option>').join('');tab.hidden=false;preview.disabled=false;status.textContent='선택한 운송일과 시트를 확인하세요.';
 });
 preview.onclick=run(async()=>{
  clear();status.textContent='차량별 기존 배차와 대조 중…';
  const sheet=tab.value,include=!!hidden?.checked;
  let alertText='';
  if(base&&canMap){
    status.textContent='주소 변환표 업데이트 중…';
    try{const data=await canMap();get('.kr-note').firstChild.textContent='주소 변환표 '+Number(data.count)+'건 · 최신 수신 ';}
    catch(e){alertText=(summary.mapped?'기존 주소 변환표 사용':'변환표 미연결 · 원주소 사용')+' · ';if(!confirm((e.message||'주소 변환 실패')+'\n'+alertText+'계속 미리보기 할까요?')){status.textContent='주소 변환표 연결을 확인해 주세요.';return;}}
  }
  status.textContent='차량별 기존 배차와 대조 중…';
  const {matrix,hiddenRows}=await workerCall('parse',{sheet});
  const {rows,bad}=parseRelease(matrix,hiddenRows,mode,day,include);
  const req={type:mode,sheet,filename:file.name,sha,rows};
  const result=rows.length?await call({...req,op:'preview'}):{rows:[],changes:0};
  if(!root.isConnected)return;
  const outcome=result.rows.map((v,i)=>({...rows[i],...v}));const all=outcome.concat(bad.map(x=>({...x,why:x.reason,action:'hold'})));
  const counts=Object.keys(action).map(k=>action[k]+' '+all.filter(v=>v.action===k).length);
  status.textContent=alertText+counts.join(' · ')+(base?' · 주소 변환 '+outcome.filter(x=>x.mapped).length+'건':' · 숨김 '+hiddenRows.length+'행');
  list.innerHTML='<div class="kr-tools"><label><input id="kr-check" type="checkbox"> '+esc(alertText+day)+' 운송일과 반영 범위 확인</label><button id="kr-save" disabled class="btn btn-primary">'+result.changes+'건 반영</button><button class="btn" id="kr-holds">확인 필요만 보기</button></div>'+table(['행','처리','차종 / 차대번호','출고일',base?'도착지':'작업 단계','확인 사항'],all.map(r=>'<tr data-result="'+r.action+'"><td>'+r.line+(r.hidden?' · 숨김':'')+'</td><td>'+action[r.action]+'</td><td>'+esc([r.model,r.chassis].filter(Boolean).join(' · '))+'</td><td>'+esc(r.releaseDate||'')+'</td><td>'+(base?esc(r.destination||r.addr||''):r.times?stageCell(r):'')+'</td><td>'+esc(r.why||(r.driverMissing?'기사 정보 누락':'')||(base&&!r.mapped?'원주소 유지':''))+'</td></tr>'));
  const save=get('#kr-save');
  get('#kr-holds').onclick=e=>{const show=e.target.textContent==='확인 필요만 보기';list.querySelectorAll('tr[data-result]').forEach(r=>r.hidden=show&&r.dataset.result!=='hold');e.target.textContent=show?'전체 보기':'확인 필요만 보기'};
  get('#kr-check').onchange=e=>save.disabled=!result.changes||!e.target.checked;
  save.onclick=run(async()=>{if(!get('#kr-check').checked||file!==picker.files[0]||sheet!==tab.value||!!hidden?.checked!==include)throw Error('다시 미리보기 하세요.');
   save.disabled=true;status.textContent='저장 중…';const v=await call({...req,op:'apply',token:result.token});
   list.replaceChildren();status.textContent='저장 완료 · '+v.changes+'건 반영 · '+(all.length-v.changes)+'건 유지·보류 · 출문 기준 배송 완료 '+v.rows.filter(x=>x.action==='finish').length+'건 · 기사 정보 누락 '+v.rows.filter(x=>x.driverMissing).length+'건';
   const link=document.createElement('a');link.className='btn btn-primary';link.href='#/kgm?date='+day;link.textContent='배차판 확인';list.append(link);
  });
 });
}
