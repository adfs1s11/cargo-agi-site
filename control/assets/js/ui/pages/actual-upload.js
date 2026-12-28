import {journalLabel} from './actual-journal.js';
const same=(a,b)=>a&&b&&['a','x','t','c'].every(k=>JSON.stringify(a[k])===JSON.stringify(b[k]));
const fmt=n=>n.toLocaleString('ko-KR');
const revenue=v=>v.t.reduce((n,[,r,amt])=>n+(r>=6&&r<=15?amt:0),0);

export function attachJournal(root,{rpc,ok,discard,ready,complete}){
 const box=root.querySelector('[data-journal-box]'),open=root.querySelector('[data-upload]');
 const file=root.querySelector('[data-journal-file]');
 let task=null,token=0,saving=false;
 function clear(){
  token++;task?.terminate();task=null;box.replaceChildren();open.disabled=false;
 }
 open.onclick=()=>{if(!saving&&ok()&&discard())file.click();};
 file.onchange=()=>{
  const files=[...file.files];file.value='';
  if(!files.length||!ok()||saving)return;
  ready();clear();
  const current=token;
  const active=()=>current===token&&ok();
  const status=t=>box.textContent=t;
  const fail=e=>{if(active()){clear();status('실적 반영 확인 필요 · '+e.message);}};
  task=new Worker(new URL('./actual-worker.js',import.meta.url));
  task.onerror=()=>fail(Error('전표를 열 수 없습니다. 파일 형식을 확인하세요.'));
  task.onmessage=async({data:r})=>{
   if(!active())return;
   if(r.status){status(r.status);return;}
   task.terminate();task=null;
   try{
    if(r.error)throw Error(r.error);
    const {patch,dup}=r.result,keys=Object.keys(patch);
    const years=[...new Set(keys.map(k=>+k.slice(0,4)))];
    if(years.length>5)throw Error('한 번에 5개 연도까지 선택하세요.');
    status('서버에 등록된 월별 전표와 대조 중…');
    const base=await rpc('mm_journal_actuals',{p_years:years});
    if(!active())return;
    const changes=keys.filter(k=>!same(base.data[k],patch[k]));
    const n=keys.reduce((s,k)=>s+patch[k].a[0],0);
    const replace=changes.filter(k=>base.data[k]).length;
    const reported=years.filter(y=>base.statements?.[y]);
    const rows=keys.map(k=>{
     const v=patch[k],old=base.data[k];
     return '<tr><th>'+k+'</th><td>'+(!old?'신규':changes.includes(k)?'교체':'동일')+'</td><td>'+fmt(v.a[0])+'</td><td>'+fmt(v.a[6])+'</td><td>'+(old?fmt(revenue(old)):'—')+'</td><td>'+fmt(revenue(v))+'</td><td>'+fmt(v.a[1]-v.a[2])+'</td><td>'+fmt(v.a[5])+'</td></tr>';
    });
    box.innerHTML='<h3>월별 실적 등록 전 확인 · '+journalLabel+'</h3><p>전사 '+fmt(n)+'건 · 중복 제외 '+fmt(dup)+'건 · 신규 '+(changes.length-replace)+'개월 · 교체 '+replace+'개월</p>'+
     '<div class="dv-scroll"><table><thead><tr><th>승인월</th><th>처리</th><th>전사 분개</th><th>운송 손익 분개</th><th>기존 전표 매출</th><th>반영 전표 매출</th><th>차대 차이</th><th>열 보정</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>'+
     (reported.length?'<p class="dv-warn">'+reported.join('·')+'년은 손익실적 집계표가 등록되어 있습니다. 전표 대조액만 갱신하고 집계표는 유지합니다.</p>':'')+
     '<p>한 달 전체 전표인지 확인하세요. 해당 월의 운송사업부 전표 집계와 수입차 거래처별 합계를 교체하며 다른 달은 유지합니다. 원본 파일은 저장하지 않습니다.</p>'+
     (changes.length?'<button class="dv-primary" data-register>서버에 '+changes.length+'개월 반영</button>':'<strong>모든 월이 기존 자료와 일치합니다.</strong>')+' <button data-dismiss>닫기</button>';
    box.querySelector('[data-dismiss]').onclick=clear;
    if(!changes.length)return;
    box.querySelector('[data-register]').onclick=async()=>{
     if(!active()||saving||!confirm('월별 전표 집계 '+changes.length+'개월을 서버에 반영할까요? 기존 '+replace+'개월은 교체됩니다.'))return;
     const pick=fn=>Object.fromEntries(changes.map(k=>[k,fn(k)]));
     saving=true;open.disabled=true;status('등록 후 서버 자료를 다시 확인하고 있습니다…');
     try{
      await rpc('mm_journal_actuals',{p_years:years,p_patch:pick(k=>patch[k]),p_versions:pick(k=>base.versions[k]||0)});
      const check=await rpc('mm_journal_actuals',{p_years:years});
      if(!changes.every(k=>same(check.data[k],patch[k])))throw Error('서버 재조회 결과가 다릅니다. 등록 내역을 확인하세요.');
      if(active()){clear();complete(+changes.at(-1).slice(0,4),changes.length);}
     }catch(e){fail(e);}finally{saving=false;}
    };
   }catch(e){fail(e);}
  };
  task.postMessage(files);
 };
 return ()=>{if(saving)return false;clear();return true;};
}
