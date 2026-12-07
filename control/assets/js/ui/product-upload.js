import {openModal,esc,loadWorkbookLibrary} from '../core/utils.js';
import {openDb,getAll} from '../core/db.js';
import {reloadStores} from '../core/data.js';
import {supabaseMode} from '../core/supabase-session.js';
import {confirmSupabaseSaved} from '../core/supabase-cloud.js';
import {flushShared} from '../core/cloud.js';
import {planProducts,newProductId} from '../core/product-upload.js';

const writable = r => r.status==='신규'||r.status==='변경';
async function readMatrix(file){
  const x=await loadWorkbookLibrary(), bytes=await file.arrayBuffer();
  let workbook;
  if(/\.csv$/i.test(file.name)){
    let csv;
    try{csv=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
    catch{csv=new TextDecoder('euc-kr',{fatal:true}).decode(bytes);}
    workbook=x.read(csv,{type:'string',raw:true,FS:','});
  }else workbook=x.read(bytes,{type:'array',cellDates:true,dateNF:'yyyy-mm-dd'});
  const sheet=workbook.Sheets['상품차량']||workbook.Sheets[workbook.SheetNames[0]];
  const matrix=x.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true});
  return matrix.map(row=>row.map(value=>value instanceof Date
    ? [value.getFullYear(),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-')
    : value));
}
async function applyPlan(matrix,preview){
  const newIds=new Map(await Promise.all(preview.filter(row=>row.status==='신규')
    .map(async row=>[row.line,await newProductId(row.identity)])));
  const db=await openDb();
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('products','readwrite'),store=tx.objectStore('products');
    let failure;
    store.getAll().onsuccess=e=>{
      try{
        const products=e.target.result,current=planProducts(matrix,products);
        if(JSON.stringify(current)!==JSON.stringify(preview))throw Error('미리보기 이후 상품차량이 변경되었습니다. 파일을 다시 선택해 주세요.');
        const records=new Map(products.map(p=>[p.id,p]));
        for(const row of current.filter(writable)){
          const existing=records.get(row.id);
          if(existing)store.put({...existing,...row.patch});
          else store.add({...row.identity,id:newIds.get(row.line),recordType:'detail',price:null,createdAt:new Date().toISOString(),...row.patch});
        }
      }catch(err){failure=err;tx.abort();}
    };
    tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error||Error('업로드 취소'));
  });
}
function previewTable(rows){
  const sections=['변경','신규','확인 필요','동일'];
  return sections.map(status=>{
    const group=rows.filter(r=>r.status===status);
    if(!group.length)return '';
    return '<details '+(status==='확인 필요'?'open':'')+'><summary>'+status+' '+group.length+'건</summary><div class="table-scroll"><table class="data"><thead><tr><th>행</th><th>브랜드 · 모델 · 트림</th><th>내용</th></tr></thead><tbody>'+
      group.map(r=>'<tr><td>'+r.line+'</td><td>'+esc(Object.values(r.identity).filter(Boolean).join(' · '))+'</td><td>'+
        (r.changes?.length?r.changes.map(c=>esc(c.name)+'　'+esc(String(c.before)||'미입력')+' → '+esc(String(c.after))).join('<br>'):esc(r.reason||status))+'</td></tr>').join('')+'</tbody></table></div></details>';
  }).join('');
}
export function openProductUpload(onSaved){
  openModal({title:'상품차량 파일 업로드',size:'wide',
    body:'<p>상품차량 양식(CSV·엑셀)을 선택하세요. 기존 차량은 입력된 값 중 달라진 항목만 반영하고 빈칸은 유지합니다.</p><p class="small muted">등록ID가 없는 파일은 브랜드·모델·트림으로 대조합니다. 운송 이력·검토등급 등은 업로드 참고값으로 보관하며, 실제 운송 집계와 배정 기준은 원장에서 관리합니다.</p><input type="file" aria-label="상품차량 파일 선택" accept=".csv,.xlsx,.xls" class="input"><p role="status"></p><div data-preview></div>',
    foot:'<button class="btn btn-ghost" data-close>닫기</button><button class="btn btn-primary" data-apply disabled>신규·변경 반영</button>',
    onMount(el){
      const input=el.querySelector('input'),status=el.querySelector('[role=status]'),box=el.querySelector('[data-preview]'),apply=el.querySelector('[data-apply]');
      let matrix,rows,committed=false;
      input.onchange=async()=>{
        const f=input.files[0];rows=null;matrix=null;box.innerHTML='';apply.disabled=true;
        if(!f)return;
        input.disabled=true;status.textContent='상품차량 대조 중…';
        try{
          matrix=await readMatrix(f);rows=planProducts(matrix,await getAll('products'));
          status.textContent=['신규','변경','동일','확인 필요'].map(s=>s+' '+rows.filter(r=>r.status===s).length+'건').join(' · ');
          box.innerHTML=previewTable(rows);apply.disabled=!rows.some(writable);
        }catch(e){status.textContent=e.message;}finally{input.disabled=false;}
      };
      apply.onclick=async()=>{
        apply.disabled=true;input.disabled=true;
        try{
          if(!committed){
            if(supabaseMode())await confirmSupabaseSaved();
            await applyPlan(matrix,rows);committed=true;
          }
          status.textContent='저장 확인 중…';await reloadStores(['products']);
          if(supabaseMode())await confirmSupabaseSaved();else await flushShared();
          status.textContent='저장 완료 · 신규 '+rows.filter(r=>r.status==='신규').length+'건 · 변경 '+rows.filter(r=>r.status==='변경').length+'건 · 보류 '+rows.filter(r=>r.status==='확인 필요').length+'건';
          apply.textContent='반영 완료';onSaved();
        }catch(e){
          status.textContent=e.message;
          if(committed){apply.disabled=false;apply.textContent='저장 다시 확인';}
          else input.disabled=false;
        }
      };
    }});
}
