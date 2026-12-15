import {primaryDriverId} from '../core/driver-directory.js';
import {validDriverName} from '../core/driver-master.js';
import {columns,sheetNames,visibleRow,planMasterImport} from '../core/master-workbook.js';
import {state,reloadStores} from '../core/data.js';
import {ensureWorkspaceStores,confirmSupabaseSaved} from '../core/supabase-cloud.js';
import {supabaseMode,workspaceProfile} from '../core/supabase-session.js';
import {canManageEquipment} from '../core/equipment-service-store.js';
import {openDb,getAll} from '../core/db.js';
import {openModal,esc,uid,todayStr,normalizePlate} from '../core/utils.js';

const stores=Object.keys(sheetNames);
function sheet(book,name,rows,widths){
 const ws=XLSX.utils.aoa_to_sheet(rows);
 ws['!cols']=widths.map(wch=>({wch}));
 XLSX.utils.book_append_sheet(book,ws,name);
 return ws;
}
export function masterBook(values,first='drivers',fleet={}){
 const book=XLSX.utils.book_new(),guide=[
   ['구분','입력 방법'],
   ['기존 명부 수정','최신 명부를 내려받아 수정하세요. 등록키와 원장 버전은 유지합니다. 행을 빼거나 셀을 비워도 원장의 값은 유지됩니다.'],
   ['배차 상태','연기·셀프·개별배차 등은 기사명이나 별칭으로 입력할 수 없습니다.'],
   ['신규 등록','빈 행에 기사는 실제 이름, 차량은 전체 차량번호와 장비 구조를 입력하세요. 신규 행의 등록키와 원장 버전은 비워 둡니다.'],
   ['기사·차량 연결','신규 기사의 차량번호 또는 차량의 배정 기사명 중 한 곳만 작성해도 됩니다. 양쪽을 입력하면 서로 일치해야 합니다. 기존 승무 교체는 차량 수정에서 처리하세요.'],
   ['형식','날짜는 YYYY-MM-DD, 시간은 HH:MM, 목록은 쉼표로 구분합니다. 연락처는 010-0000-0000 형식으로 입력하세요. 수식은 값으로 붙여넣으세요.'],
   ['안전장치','스토퍼·래싱벨트·고무판은 확인한 수량을 입력하세요. 숫자 0은 없음, 빈칸은 기존 값 유지 또는 신규 미입력입니다.'],
   ['용차 구분·소속·사진','조회 열입니다. 용차 구분은 명단 관리, 사진은 개별 등록 화면에서 수정합니다. 기존 사진·승무 이력·날짜별 스케줄은 보존합니다.'],
   ['저장 전 확인','신규·수정·동일 행을 미리 비교합니다. 확인할 행이 있으면 표시된 시트와 행을 고친 뒤 다시 선택하세요.'],
   ['매입 마감 이메일','정산 연락처는 기존 매입 마감 이메일 메뉴에서 관리합니다.']
 ];
 for(const store of [first,...stores.filter(s=>s!==first)]){
   // Export original editable rows only. Merged aliases are virtual and must not be re-imported.
   const records=store==='drivers'?values.drivers.filter(d=>validDriverName(d.name)&&primaryDriverId(d.id)===d.id):values[store];
   const spec=columns[store],rows=records.map(r=>visibleRow(store,r,fleet,store==='equipment'?(values.safety||[]).find(s=>s.recordType!=='vehicleSafety'&&normalizePlate(s.plateNo)===normalizePlate(r.plateNo)):undefined));
   const ws=sheet(book,sheetNames[store],[spec.map(c=>c.label),...rows.map(r=>spec.map(c=>r[c.label]))],spec.map(c=>Math.min(42,Math.max(16,c.kind==='meta'?32:c.label.length*2+3))));
   ws['!autofilter']={ref:ws['!ref']};
   for(const c of spec)if(c.options)guide.push([sheetNames[store]+' · '+c.label,Object.values(c.options).filter(Boolean).join(' / ')]);
 }
 sheet(book,'입력 안내',guide,[30,115]);return book;
}
export function parseMasterBook(book){
 const input={drivers:[],equipment:[]};
 if(!stores.some(s=>book.Sheets[sheetNames[s]]))throw Error('기사 또는 운송차량 시트가 있는 표준 양식을 선택하세요.');
 for(const store of stores){
   const ws=book.Sheets[sheetNames[store]];if(!ws)continue;
   if(!ws['!ref'])throw Error(sheetNames[store]+' 시트의 머리글이 없습니다.');
   const bounds=XLSX.utils.decode_range(ws['!ref']);
   if(bounds.s.r!==0||bounds.s.c!==0||bounds.e.r>20000||bounds.e.c>200)throw Error('A1부터 시작하는 표준 양식으로 시트당 20,000행까지 나누어 입력하세요.');
   const header=Array.from({length:bounds.e.c+1},(_,c)=>String(ws[XLSX.utils.encode_cell({r:0,c})]?.v??'').trim());
   const spec=columns[store],known=new Map(spec.map(c=>[c.label,c]));
   if(![spec[0].label,'등록키(유지)','원장 버전(유지)'].every(h=>header.includes(h))||header.some(h=>!known.has(h))||new Set(header).size!==header.length)throw Error(sheetNames[store]+' 시트의 열 이름이나 중복 열을 확인하세요. 표준 양식의 머리글을 그대로 사용하세요.');
   for(let r=1;r<=bounds.e.r;r++){
     const cells={};
     for(const [c,h] of header.entries()){
       const cell=ws[XLSX.utils.encode_cell({r,c})];if(!cell)continue;
       if(cell.f||cell.t==='e')throw Error(sheetNames[store]+' '+(r+1)+'행 '+h+' · 수식 또는 오류 셀을 값으로 바꾸세요.');
       let v=cell.v;const kind=known.get(h).kind;
       if(cell.t==='n'&&['date','time'].includes(kind)){
         const date=XLSX.SSF.parse_date_code(v,{date1904:!!book.Workbook?.WBProps?.date1904});if(!date)throw Error(h+' 날짜 또는 시간 형식을 확인하세요.');
         const pad=n=>String(n).padStart(2,'0');
         v=kind==='date'?[date.y,pad(date.m),pad(date.d)].join('-'):pad(date.H)+':'+pad(date.M);
       }
       if(v!=null&&String(v).trim()!=='')cells[h]=String(v).trim();
     }
     if(Object.keys(cells).length)input[store].push({row:r+1,cells,id:uid(store==='drivers'?'drv':'eqp')});
   }
 }
 return input;
}
function signature(plan){
 return JSON.stringify([plan.result,plan.writes.map(w=>[w.store,w.record.id,w.prior]).sort((a,b)=>a[1].localeCompare(b[1]))]);
}
export async function commitMasterImport(input,preview,now,actor){
 if(!canManageEquipment())throw Error('기사·차량 명부 관리 권한을 확인하세요.');
 if(preview.errors.length||!preview.writes.length)throw Error('반영 가능한 미리보기를 먼저 확인하세요.');
 const db=await openDb(),safety=await getAll('safety');
 await new Promise((resolve,reject)=>{
   const tx=db.transaction(stores,'readwrite'),values={safety,settings:state.settings};let remaining=stores.length,failure;
   for(const s of stores)tx.objectStore(s).getAll().onsuccess=e=>{
     values[s]=e.target.result;if(--remaining)return;
     try{
       const latest=planMasterImport(input,values,now,{actor});
       if(latest.errors.length||signature(latest)!==signature(preview))throw Error('미리보기 후 명부가 변경됐습니다. 파일을 다시 비교하세요.');
       for(const w of latest.writes)tx.objectStore(w.store).put(w.record);
     }catch(error){failure=error;tx.abort();}
   };
   tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error||Error('저장이 취소됐습니다.'));tx.onerror=()=>reject(tx.error);
 });
}
export async function openMasterWorkbook(first,refresh){
 if(!canManageEquipment())throw Error('기사·차량 명부 관리 권한을 확인하세요.');
 if(supabaseMode())await ensureWorkspaceStores([...stores,'settings','safety']);
 await reloadStores([...stores,'safety']);
 let busy=false;
 openModal({title:'기사·운송차량 표준 엑셀',size:'wide',canDismiss:()=>!busy,
   sub:'기존 명부를 내려받아 수정하고, 새 기사·차량을 빈 행에 추가하세요.',
   body:'<div class="toolbar"><button class="btn btn-primary" data-current>기존 명부 포함 다운로드</button><button class="btn" data-empty>빈 양식 다운로드</button></div><p>두 양식 모두 기사와 운송차량 시트를 포함합니다. 기존 행의 등록키와 원장 버전은 유지하세요. 빈칸은 종전 값을 유지하고, 안전장치 수량 0은 그대로 반영합니다.</p><label>작성한 표준 엑셀 <input type="file" accept=".xlsx" data-file></label><p role="status"></p><div data-preview></div>',
   foot:'<button class="btn" data-close>닫기</button><button class="btn btn-primary" data-save disabled>변경 사항 반영</button>',
   onMount(el){
     const q=s=>el.querySelector(s),file=q('[data-file]'),save=q('[data-save]'),status=q('[role=status]'),box=q('[data-preview]');
     const actor=workspaceProfile()?.name||'관리자';let input,preview,now,localSaved=false;
     function lock(value){busy=value;for(const control of [file,q('[data-current]'),q('[data-empty]'),save])control.disabled=value;}
     for(const [selector,empty] of [['[data-current]',false],['[data-empty]',true]])q(selector).onclick=()=>{
       try{const book=masterBook(empty?{drivers:[],equipment:[]}:state,first,state.settings.fleet);XLSX.writeFile(book,'기사_운송차량_'+(empty?'빈양식':'기존명부')+'_'+todayStr()+'.xlsx');}
       catch(e){status.textContent=e.message;}
     };
     file.onchange=async()=>{
       const selected=file.files[0];preview=null;localSaved=false;box.innerHTML='';save.disabled=true;if(!selected)return;
       lock(true);status.textContent='파일과 기존 명부를 비교하고 있습니다.';
       try{
         if(selected.size>20*1024*1024)throw Error('파일은 20MB 이하로 나누어 올려 주세요.');
         input=parseMasterBook(XLSX.read(await selected.arrayBuffer(),{type:'array'}));now=new Date().toISOString();
         preview=planMasterImport(input,state,now,{actor});
         const rows=preview.result,counts=k=>rows.filter(r=>r.status===k).length;
         status.textContent='신규 '+counts('신규')+'행 · 수정 '+counts('수정')+'행 · 동일 '+counts('동일')+'행 · 확인 필요 '+preview.errors.length+'건';
         box.innerHTML=preview.errors.map(x=>'<p class="warn">'+esc(x)+'</p>').join('')+
           '<div class="table-scroll"><table class="data"><thead><tr><th>시트·행</th><th>기사 / 차량</th><th>구분</th><th>입력 항목</th></tr></thead><tbody>'+rows.filter(r=>r.status!=='동일').map(r=>'<tr>'+[r.label,r.identity,r.status,r.fields.join(', ')].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
       }catch(e){status.textContent=e.message;}
       finally{lock(false);save.disabled=!preview||!!preview.errors.length||!preview.writes.length;file.value='';}
     };
     save.onclick=async()=>{
       if(busy||!preview)return;
       lock(true);
       try{
         if(!localSaved){await commitMasterImport(input,preview,now,actor);localSaved=true;}
         await reloadStores(stores);status.textContent='명부에 반영했습니다. 저장 결과를 확인하고 있습니다.';
         if(supabaseMode())await confirmSupabaseSaved();
         status.textContent=supabaseMode()?'기사·운송차량 명부의 서버 저장을 확인했습니다.':'이 PC의 기사·운송차량 명부에 저장했습니다.';
         preview=null;refresh();
       }catch(e){status.textContent=e.message;}
       finally{lock(false);save.disabled=!preview;if(localSaved&&preview){save.textContent='서버 저장 다시 확인';file.disabled=true;}}
     };
   }});
}
