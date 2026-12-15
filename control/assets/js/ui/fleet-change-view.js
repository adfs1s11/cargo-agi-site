import {matchMany} from '../core/multi-search.js';
import {esc,openModal} from '../core/utils.js';
import {affiliation} from '../core/fleet-lifecycle.js';
export function openChangeHistory(records,kind){
 const driver=kind==='driver',entries=[];
 for(const row of records){
  const subject=driver?[row.name,affiliation(row),row.vehicleNo,row.id].filter(Boolean).join(' · '):[row.plateNo,row.model,row.id].filter(Boolean).join(' · ');
  const events=[...(row.changeHistory||[])];
  for(const h of (driver?row.vehicleHistory:row.crewHistory)||[])events.push({...h,label:'승무 변경',before:driver?h.previousPlate:h.previousDriverName,after:driver?h.plateNo:h.driverName});
  for(const event of events)entries.push({...event,subject});
 }
 entries.sort((a,b)=>String(b.recordedAt||'').localeCompare(String(a.recordedAt||'')));
 openModal({title:driver?'기사 변경 이력':'장비 변경 이력',size:'wide',body:'<label>이름·소속·차량번호·변경 내용 검색<input class="input" type="search" data-search></label><div data-events></div><button class="btn" data-more>더 보기</button>',foot:'<button class="btn" data-close>닫기</button>',onMount(el){
  const search=el.querySelector('[data-search]'),more=el.querySelector('[data-more]');let limit=80;
  function draw(){const q=search.value.trim().toLowerCase();const rows=entries.filter(r=>matchMany([r.subject,r.label,r.before,r.after,r.reason].join(' ').toLowerCase(), q));
   el.querySelector('[data-events]').innerHTML='<p>변경 기록 '+rows.length+'건</p><div class="table-scroll"><table class="data"><thead><tr><th>변경일 / 기록일</th><th>대상</th><th>항목</th><th>변경 전 → 후</th><th>사유</th></tr></thead><tbody>'+rows.slice(0,limit).map(r=>'<tr>'+[r.effectiveDate||r.recordedAt?.slice(0,10),r.subject,r.label,(r.before||'—')+' → '+(r.after||'—'),r.reason||'—'].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';more.hidden=rows.length<=limit;
  }search.oninput=()=>{limit=80;draw();};more.onclick=()=>{limit+=80;draw();};draw();
 }});
}
