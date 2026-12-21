import {workspaceProfile,workspaceRpc,workspaceSession} from '../../core/supabase-session.js';
import {canOpenPage} from '../../core/workspace-access.js';
import {esc,nf,openModal,confirmBox,loadWorkbookLibrary,todayStr} from '../../core/utils.js';
import {partyKey,canRegisterParty} from '../../core/billing-names.js';
import {matchMany} from '../../core/multi-search.js';
const rpc=(p_op,p={})=>workspaceRpc('mm_nt_sales',{p_op,p},{timeoutMs:20000});
const can=()=>['settlement','admin'].includes(workspaceProfile()?.role)&&['sale-closing','sale-rates','sale-parties'].every(k=>canOpenPage(workspaceProfile().role,k));
const norm=s=>String(s??'').trim();
const route=(p,o,d,m)=>JSON.stringify([p,norm(o),norm(d),norm(m)]);
const group=(arr,key)=>{
 const map=new Map();
 for(const r of arr){const k=key(r);if(!map.has(k))map.set(k,[]);map.get(k).push(r)}
 return map;
};
const sum=(arr,fn)=>arr.reduce((a,x)=>a+fn(x),0);
const label=(x)=>esc(String(x??''));
const opt=(k,v)=>'<option value="'+label(k)+'">'+label(v)+'</option>';
const button=(k,v,primary=false)=>'<button type="button" class="btn '+(primary?'btn-primary':'')+'" data-action="'+k+'">'+label(v)+'</button>';
const box=(labelText,name,value='',type='text')=>'<label>'+labelText+'<input class="input" name="'+name+'" type="'+type+'" value="'+label(value)+'" required></label>';
const partyHeaders=['거래처명','사업자등록번호','대표자','주소','담당자','연락처','이메일','거래처코드'];
const rateHeaders=['거래처코드','출발지','도착지','차종','대당 공급단가','적용일','변경 사유'];
const money=n=>nf(n)+'원';
function rateIndex(arr){return group(arr.sort((a,b)=>b.starts.localeCompare(a.starts)),r=>route(r.party,r.origin,r.dest,r.model))}
import {catalog,lane,checkPattern,makeBook,txt} from './lane.js';
import {state} from '../../core/data.js';
import {ensureWorkspaceStores} from '../../core/supabase-cloud.js';
export async function bindSalesTools(root,register=false){
 if(!can())return;
 const ok=await rpc('access');
 if(!root.isConnected||!ok?.allowed||!can())return;
 const entry=document.createElement('div');
 entry.className=register?'nt-strip':'nt-nav';
 entry.innerHTML=register?button('거래처','거래처 엑셀 등록·매칭',true):'<strong>배차 정산 입력</strong>'+button('단가','단가 이력')+button('자료','과거 자료 업로드')+button('계약','계약 단가 · 차이만 보기',true)+button('계산안','12월 이전 계산안')+button('실적','NTMS 건별 매출 단가')+button('검증','검증 결과')+button('대조','상호 대조');
 (root.querySelector('.pd-steps')||root.firstElementChild)?.after(entry);
 entry.onclick=e=>{const tab=e.target.dataset.action;if(tab==='계약')openContracts(root);else if(tab==='검증'||tab==='대조')openCross(root,tab==='검증'?'report':'board');else if(tab==='실적')void showActualNT(root);else if(tab==='계산안')void showRatePreview(root);else if(tab)openDesk(tab,root)};
 return true;
}
const getBook=party=>workspaceRpc('mm_nt_lane_book',{p_party:party},{timeoutMs:18000});
const signature=b=>JSON.stringify([b.index,b.prices]);
export async function applyPrivatePrices(target,orders,calculated,allowed,actual=new Map()){
 if(!can()||!allowed||!calculated.size)return null;
 const december=orders.some(o=>calculated.has(o.id)&&o.date>='2026-12-01'&&o.date<='2026-12-21');
 const contract=()=>december?workspaceRpc('mm_nt_dec_contract',{p_party:target},{timeoutMs:20000}):{};
 const [book,originals,dec]=await Promise.all([getBook(target),actualNTPrices(orders,calculated),contract()]);
 if(dec.changed)throw Error('상품차·장비 기준이 바뀌었습니다. 계약 단가를 다시 대조하세요.');
 if(!can())throw Error('정산 권한을 다시 확인하세요.');
 const raw=book.rows.map(([code,o,d,model,q,a,v,n,first,last,month,file,row])=>({code,o,d,model,q,a,v,n,first,last,month,file,row}));
 const linked=book.clients.filter(x=>x.linked);
 const lookup=makeBook(target,raw,book.prices,state.products);
 const map=new Map();
 for(const order of orders){
  const e=calculated.get(order.id),q=e?.sale;
  if(!q)continue;
  const receipt=originals[order.id];
  if(Array.isArray(receipt)){
   const [net,vat,n,client,model,day,bill,tag,file,line,code]=receipt;
   const real=actual.get(order.id);
   const same=day===order.date&&n===e.count&&(!real?.done||((!real.origin||txt(real.origin)===txt(order.origin))&&(!real.dest||txt(real.dest)===txt(order.destination))));
   const use=same&&n===1&&q.issues.length===1&&q.issues[0]==='기본단가 없음'&&!q.lines.length&&!q.manual&&e.source==='rates'&&Number.isSafeInteger(net)&&net>0&&vat===Math.round(net/10);
   const detail={original:true,qty:n,price:net/n,ready:false,draft:false,flags:[same?(use?'NTMS 기청구 · 재마감 제외':'기존 값 유지 · NTMS 기청구'):'실운송 구간·대수 확인'],ref:order.id,name:model,order,rows:[],receipt};
   map.set(order.id,detail);q.match=detail;
   if(use){q.amount=net;q.vat=vat;q.issues=[];q.nt='NTMS 기청구';q.lines=[{kind:'base',basis:'vehicle',quantity:n,price:net,amount:net,vat}]}
   continue;
  }
  const basis=dec[order.id];
  if(Array.isArray(basis)){
   const [amount,mark,hist,repeats,samples,cell,mode,date,vin,origin,dest,model,customer]=basis;
   const fact=actual.get(order.id),same=(x,y)=>norm(x)===norm(y);
   const valid=same(date,order.date)&&same(vin,order.vin)&&same(origin,order.origin)&&same(dest,order.destination)&&same(model,order.model)&&same(customer,order.customer)
    &&(!fact?.done||((!fact.origin||same(origin,fact.origin))&&(!fact.dest||same(dest,fact.dest))));
   const prior=lookup(order,e.count);
   if(valid&&e.count===1&&!prior.approved&&!prior.flags.some(v=>v.includes('승인'))&&q.issues.length===1&&q.issues[0]==='기본단가 없음'&&!q.lines.length&&!q.manual&&e.source==='rates'&&Number.isSafeInteger(amount)&&amount>0){
    const detail={contract:true,qty:1,price:amount,ready:true,draft:false,flags:[],ref:order.id,name:model,order,rows:[],mark,hist,repeats,samples,cell,mode};
    map.set(order.id,detail);q.match=detail;
    q.amount=amount;q.vat=Math.round(amount/10);q.issues=[];q.nt='계약 단가 · '+cell+' · '+mark;
    q.lines=[{kind:'base',basis:'vehicle',quantity:1,price:amount,amount,vat:q.vat}];
    continue;
   }
  }
  if(!linked.length)continue;
  const fact=actual.get(order.id);
  const changed=fact?.done&&((fact.origin&&txt(fact.origin)!==txt(order.origin))||(fact.dest&&txt(fact.dest)!==txt(order.destination)));
  const info=changed?{flags:['실운송 구간 차이'],rows:[]}:lookup(order,e.count);
  const flags=[...info.flags];
  if(linked.some(c=>c.conflict))flags.push('이력 사업자번호 충돌');
  const missing=q.issues.length===1&&q.issues[0]==='기본단가 없음'&&!q.lines.length&&!q.manual&&e.source==='rates';
  const auto=missing&&!e.otherCondition&&!e.note&&!order.note&&!order.otherCondition;
  const amount=info.price*e.count;
  if(info.price&&(!Number.isSafeInteger(amount)||amount>999999999999999))flags.push('합계 범위 확인');
  if(!missing&&!q.issues.length&&info.price&&(q.amount!==amount||q.vat!==Math.round(amount/10)))flags.push('기존 금액 차이');
  if(missing&&!auto)flags.push('특약·비고 확인');
  const usable=info.price&&!flags.length&&auto;
  const detail={...info,flags,order,ref:order.id,ready:!!usable,draft:!!usable&&!info.approved};
  map.set(order.id,detail);q.match=detail;
  if(usable){
   q.amount=amount;q.vat=Math.round(amount/10);q.issues=[];
   q.lines=[{rateId:info.approved?.id,kind:'base',basis:'vehicle',quantity:e.count,price:info.price,amount,vat:q.vat}];
   q.nt=info.approved?.starts||'이력 입력안';
  }
 }
 const check=async()=>{
  const latest=await contract();
  for(const x of map.values())if(x.contract&&JSON.stringify(latest[x.ref])!==JSON.stringify(dec[x.ref]))throw Error('계약 단가 또는 배차가 바뀌었습니다. 다시 조회하세요.');
  if(!can()||signature(book)!==signature(await getBook(target)))throw Error('거래처·단가 이력이 변경됐습니다. 다시 조회하세요.');
 };
 return Object.assign(check,{book,map,calcCount:calculated.size});
}
export function drawAssist(host,root,review,target,subject,refresh,alive){
 if(!review)return;
 const {book,map}=review,clients=book.clients,linked=clients.filter(x=>x.linked);
 const wrap=document.createElement('div');wrap.className='nt-summary';
 host.prepend(wrap);
 const open=tab=>openDesk(tab,root,{target,refresh,alive});
 host.querySelector('[data-orders]').addEventListener('click',ev=>{
  const id=ev.target.closest('[data-nt-check]')?.dataset.ntCheck;
  const match=map.get(id);
  if(match?.rows.length&&alive())openDesk('단가',root,{target,refresh,alive,match});
 });
 const loaded=[...map.values()].filter(x=>x.original);
 if(loaded.length){
  const text=document.createElement('p');text.className='nt-summary';text.textContent='NTMS 기청구 매출 '+nf(loaded.length)+'건 · 기존 금액이 있으면 유지하고 다시 마감하지 않습니다.';wrap.before(text);
 }
 if(!linked.length&&loaded.length===review.calcCount&&loaded.length){
  wrap.innerHTML=button('실적','NTMS 원본 단가 확인',true);
  wrap.querySelector('button').onclick=()=>showActualNT(root);
  return;
 }
 const applied=[...map.values()].filter(x=>x.contract);
 if(applied.length){const text=document.createElement('p');text.textContent='계약 단가 입력 '+nf(applied.length)+'건 · 이력 차이 '+nf(applied.filter(x=>x.mark==='차이').length)+'건 · 마감 확정 전';wrap.before(text);}
 if(!linked.length&&applied.length){wrap.innerHTML=button('계약','계약 단가 · 차이만 보기',true);wrap.querySelector('button').onclick=()=>openContracts(root);return;}
 if(!linked.length){
  const best=clients.filter(x=>partyKey(x.nm)===partyKey(subject)&&!x.conflict);
  wrap.innerHTML='<b>먼저 과거 매출처를 연결하세요</b><p>'+label(subject)+'의 단가를 불러오려면 과거 자료에서 같은 거래처를 한 번 지정하세요. 이름만으로 자동 연결하지 않습니다.</p>'+
   (best.length===1?'<p>이름 일치 후보　'+label(best[0].nm)+' · '+label(best[0].num||'사업자번호 없음')+'</p>':'')+button('거래처','과거 매출처 연결',true);
  wrap.querySelector('button').onclick=()=>open('거래처');return;
 }
 const rows=[...map.values()],drafts=rows.filter(x=>x.draft),flags=rows.filter(x=>x.flags.length);
 const parts=new Map();
 for(const x of drafts){
  if(x.qty!==1||!x.name)continue;
  if(!parts.has(x.key))parts.set(x.key,[]);
  parts.get(x.key).push(x);
 }
 const groups=[...parts.values()].filter(a=>new Set(a.map(x=>x.price)).size===1);
 wrap.innerHTML='<div><b>이력 입력안 '+nf(drafts.length)+'건</b>　승인단가 '+nf(rows.filter(x=>x.approved&&x.ready).length)+'건　대조 필요 '+nf(flags.length)+'건</div><p>연결된 이력　'+label(linked.map(x=>x.nm).join(' · '))+'　|　입력안은 저장 전입니다. 실운송 확인과 마감 확정은 별도입니다.</p>'+
 (groups.length?button('batch','일치 단가 검토 · '+nf(groups.length)+'개 조건',true):'')+button('검증','이상 내역 확인')+button('거래처','이력 연결 관리');
 wrap.onclick=e=>{
  const k=e.target.dataset.action;
  if(k==='batch')return approve(groups,review,target,subject,root,refresh,alive);
  if(k)open(k);
 };
}
function approve(groups,review,target,subject,root,refresh,alive){
 let busy=false;
 const {el,close}=openModal({size:'wide nt-desk',title:subject+' · 이력 단가 확인',sub:'적용일 이후 같은 구간·대표 차종의 1대 운송에 사용합니다. 여러 대 묶음은 건별로 검토하세요.',
 body:'<p>계약과 일치하는 조건만 선택하세요. 한 번에 최대 300개입니다. 마감이 확정되지는 않습니다.</p><div class="nt-grid"><table><thead><tr><th>선택</th><th>출발 → 도착</th><th>대표 차종</th><th>대당 공급가</th><th>과거 근거</th><th>조회 건수</th></tr></thead><tbody>'+
 groups.map((a,i)=>{
  const x=a[0],r=x.order;
  return '<tr><td><input type="checkbox" aria-label="'+label(r.origin+' '+r.destination+' '+x.name)+'" value="'+i+'"></td><td>'+label(r.origin+' → '+r.destination)+'</td><td>'+label(x.name)+'</td><td>'+money(x.price)+'</td><td>'+nf(sum(x.rows,v=>v.n))+'건 · '+label(x.rows.map(v=>v.last).sort().at(-1))+'</td><td>'+nf(a.length)+'</td></tr>';
 }).join('')+'</tbody></table></div><form class="nt-strip">'+box('적용 시작일','starts','','date')+box('확인 근거','why')+'<button class="btn btn-primary">선택 단가 승인</button></form><p data-note role="status"></p>',canDismiss:()=>!busy,onClose:()=>clearInterval(timer)});
 const timer=setInterval(()=>{if(!alive()||!can()||!root.isConnected){busy=false;close()}},800);
 const form=el.querySelector('form'),note=el.querySelector('[data-note]');
 form.onsubmit=async ev=>{
  ev.preventDefault();if(busy||!alive())return;
  busy=true;form.inert=true;
  try{
   const {starts,why}=Object.fromEntries(new FormData(form));
   const items=[...el.querySelectorAll('input[type=checkbox]:checked')].map(b=>{
    const x=groups[+b.value][0],r=x.order;
    return {party:target,origin:r.origin.trim(),dest:r.destination.trim(),model:x.name,starts,price:x.price,why:why.trim(),previous:null};
   });
   if(!items.length||items.length>300||why.trim().length<2||starts<'2026-12-01')throw Error('1~300개 조건과 적용일(2026년 12월 이후), 근거를 확인하세요.');
   if(!await confirmBox(subject+' · '+items.length+'개 조건 · '+starts+'부터 적용합니다. 단가 승인 후 다시 조회하면 진행 중인 검토값은 초기화됩니다.',{title:'계약 단가 확인',ok:'승인'}))return;
   await review();
   if(!alive()||!el.isConnected)return;
   await rpc('rates',{items});busy=false;close();if(alive())refresh();
  }catch(e){note.textContent=e.message}finally{busy=false;form.inert=false}
 };
}

async function download(title,headers,rows){
 const X=await loadWorkbookLibrary(),b=X.utils.book_new();
 const sh=X.utils.aoa_to_sheet([headers,...rows].map(r=>r.map(v=>String(v??''))));
 sh['!cols']=headers.map(h=>({wch:h==='주소'?46:24}));
 X.utils.book_append_sheet(b,sh,'등록');X.writeFile(b,title+'.xlsx');
}
async function inputSheet(file,headers){
 if(!file||file.size>4000000||!file.name.toLowerCase().endsWith('.xlsx'))throw Error('4MB 이하의 등록 양식 XLSX를 선택하세요.');
 const X=await loadWorkbookLibrary(),book=X.read(await file.arrayBuffer(),{type:'array',cellFormula:true,sheetRows:302,cellHTML:false});
 const s=book.Sheets[book.SheetNames[0]];
 if(!s||book.SheetNames.length!==1||X.utils.decode_range(s['!fullref']||s['!ref']).e.r>300||Object.values(s).some(c=>c?.f||c?.l||c?.t==='e'))throw Error('한 시트에 값만 최대 300행까지 입력하세요. 링크·수식·오류 셀은 제외하세요.');
 const [head,...rows]=X.utils.sheet_to_json(s,{header:1,defval:'',blankrows:false,raw:false});
 if(!rows.length||rows.length>300||JSON.stringify(head)!==JSON.stringify(headers))throw Error('다운로드한 양식의 머리글과 내용을 확인하세요.');
 return rows.map(r=>r.map(norm));
}
function openDesk(start,parent,ctx={}){
 let worker,busy=false,changed=false,watch,timer;
 const sess=workspaceSession()?.nonce;
 const {el,close}=openModal({title:start==='자료'?'과거 자료 업로드':start==='거래처'?'과거 매출처 연결':'단가 이력',size:'wide nt-desk',sub:'단가와 매출은 공급가 기준입니다. 기존 확정 마감은 변경되지 않습니다.',
 body:'<div class="nt-tabs"></div><p role="status" data-msg>접근 권한 확인 중…</p><div data-main></div>',canDismiss:()=>!busy,onClose:()=>{clearInterval(watch);clearInterval(timer);worker?.terminate();if(changed&&ctx.alive?.())ctx.refresh();else if(changed&&parent.isConnected)window.dispatchEvent(new HashChangeEvent('hashchange'))}});
 const $=s=>el.querySelector(s),panel=$('[data-main]'),msg=$('[data-msg]'),tabs=$('.nt-tabs');
 const alive=()=>el.isConnected&&parent.isConnected&&can()&&workspaceSession()?.nonce===sess;
 function shut(){panel.replaceChildren();busy=false;if(el.isConnected)close()}
 watch=setInterval(()=>{if(!alive())shut()},800);
 timer=setInterval(()=>rpc('access').then(x=>{if(!x?.allowed)shut()}).catch(shut),60000);
 const tell=(s,bad=false)=>{msg.textContent=s;msg.className=bad?'text-red':'muted'};
 const run=async fn=>{
  if(busy)return;busy=true;panel.inert=tabs.inert=true;
  try{if(!alive())return shut();await fn()}
  catch(e){if([401,403].includes(e.status)||e.code==='42501')return shut();tell(e.code==='23505'?'중복 항목입니다. 최신 목록을 확인하세요.':e.message||'작업을 완료하지 못했습니다.',true)}
  finally{busy=panel.inert=tabs.inert=false}
 };
 let index,people,byId,prices,all=[],loaded=false,tab=start,filter='',ym='',search='',sources;
 let resolve=()=>null;const titles={단가:'구간별 이력',검증:'변경·오류 의심',이력:'승인 내역',매출:'월별 매출',거래처:'매출처 연결'};
 const dir=id=>byId.get(id)?.name||'미연결';
 const fetchIndex=async()=>{
  [index,people,prices]=await Promise.all([rpc('index'),workspaceRpc('mm_billing_directory',{p_kind:'sale'}).then(x=>x.parties),rpc('history')]);
  byId=new Map(people.map(p=>[p.id,p]));
 };
 async function load(){
  if(loaded)return;
  await ensureWorkspaceStores(['products']);resolve=catalog(state.products);
  let pos=0;const rows=[];
  for(let i=0;i<index.months.length;i+=3){
   const part=index.months.slice(i,i+3);const batches=await Promise.all(part.map(m=>rpc('month',{ym:m.ym})));
   for(const [k,m] of part.entries()){
   if(!alive())return;
   tell('월별 집계 확인 중 · '+(++pos)+' / '+index.months.length);
   const g=batches[k];
   if(!g||sum(g,r=>r[9])!==+m.records||sum(g,r=>r[7]*r[9])!==+m.net||sum(g,r=>r[8]*r[9])!==+m.tax||sum(g,r=>r[6]*r[9])!==+m.units)throw Error('월별 합계가 다릅니다. 다시 조회하세요.');
   for(const [code,name,num,o,d,model,q,a,v,n,first,last,file,row] of g)rows.push({code,name,num,o,d,model,q,a,v,n,first,last,file,row,month:m.ym});
  }
  }
  for(const x of rows)x.rep=resolve(x.model);all=rows;loaded=true;sources=[...group(rows,r=>r.code)].map(([code,list])=>({code,name:list[0].name,nums:[...new Set(list.map(x=>x.num).filter(Boolean))],names:[...new Set(list.map(x=>x.name))]})).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
 }
 function table(headers,rows,events={},mount=$('[data-list]')){
  let page=0,col=-1,asc=1;
  function draw(){
   const batch=rows.slice(page*30,page*30+30);
   mount.innerHTML='<div class="nt-grid"><table><thead><tr>'+headers.map((s,i)=>'<th><button type="button" data-col="'+i+'">'+label(s)+(i===col?(asc===1?' ↑':' ↓'):'')+'</button></th>').join('')+'</tr></thead><tbody>'+
    (batch.map((r,i)=>'<tr>'+r.cells.map((v,j)=>'<td class="'+(typeof v==='number'?'num':'')+'">'+(typeof v==='number'?nf(v):label(v))+'</td>').join('')+(r.action?'<td><button type="button" class="btn btn-sm" data-pick="'+i+'">'+label(r.action)+'</button></td>':'')+'</tr>').join('')||'<tr><td colspan="'+headers.length+'">조건에 맞는 내역이 없습니다.</td></tr>')+
    '</tbody></table></div><div class="nt-strip">'+button('prev','이전')+'<span>'+nf(rows.length)+'건 · '+(page+1)+' / '+Math.max(1,Math.ceil(rows.length/30))+'</span>'+button('next','다음')+'</div>';
   mount.querySelector('[data-action=prev]').disabled=!page;mount.querySelector('[data-action=next]').disabled=(page+1)*30>=rows.length;
   mount.onclick=e=>{
    const {pick,col:c,action}=e.target.dataset;
    if(pick!=null){const r=batch[Number(pick)];return run(()=>events[r.action](r))}
    if(c!=null&&+c<rows[0]?.cells.length){asc=col===+c?-asc:1;col=+c;rows.sort((a,b)=>asc*String(a.cells[col]).localeCompare(String(b.cells[col]),'ko',{numeric:true}));page=0}
    else if(action==='prev'||action==='next')page+=action==='next'?1:-1;else return;
    draw();
   }
  }
  draw();
 }

 const keyFor=r=>lane(index.links[r.code]||r.code,r.o,r.d,r.rep||{key:'raw:'+txt(r.model)},r.q);
 function issues(r){
  const list=[];
  if(!r.o||!r.d||!r.model)list.push('구간·차종 누락');
  if(!r.rep)list.push('기준표 확인');if(!r.a)list.push('0원');
  if(r.q!==1)list.push('묶음 '+r.q+'대');
  if(r.a%r.q)list.push('대당 나눗셈 잔액');
  if(r.v!==Math.round(r.a/10))list.push('부가세 차이');
  return list;
 }
 const candidate=r=>r.a>0&&r.q===1&&r.o&&r.d&&r.model&&r.v===Math.round(r.a/10);
 function render(){
  tabs.hidden=tab==='자료';tabs.innerHTML=Object.entries(titles).map(([id,t])=>button(id,t,id===tab)).join('');
  tabs.onclick=e=>{const k=e.target.dataset.action;if(titles[k]){tab=k;ym=filter=search='';run(show)}};
  panel.onclick=null;
  tell('매출일 기준 · 대당 공급가와 부가세 별도 · 원본 마감 보존');
  if(tab==='자료')return upload();
  if(tab==='이력'){
    const idx=rateIndex(prices);
    panel.innerHTML='<p>승인한 구간 단가의 적용일 순입니다. 새 단가는 적용일 이후 미마감 운송에만 적용합니다.</p><div data-list></div>';
    return table(['매출처','출발지','도착지','차종','적용일','이전 단가','변경 단가','변경 근거','확정자','등록 시각'],prices.map(r=>{
     const a=idx.get(route(r.party,r.origin,r.dest,r.model));
     return {cells:[dir(r.party),r.origin,r.dest,r.model,r.starts,a[a.indexOf(r)+1]?.price??'최초',r.price,r.why,r.staff,new Date(r.created).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})]};
    }));
  }
  panel.innerHTML='<div class="nt-strip">'+(tab==='거래처'?button('export','등록 정보 다운로드')+button('seed','원본 매출처 양식')+button('template','신규 양식')+button('import','엑셀 업로드·매칭',true):'<select aria-label="매출월" class="select" data-month>'+opt('','전체 매출월')+index.months.map(x=>opt(x.ym,x.ym)).join('')+'</select><select aria-label="거래처" class="select" data-source>'+opt('','전체 거래처')+sources.map(x=>opt(x.code,x.name+' · '+x.code)).join('')+'</select>')+
    '<input data-q type="search" aria-label="거래처 구간 차종 검색" class="input" placeholder="거래처 · 구간 · 차종 검색"></div><p data-total></p><div data-list></div>';
  const q=$('[data-q]');q.value=search;
  if(tab==='거래처'){
   $('[data-action=export]').onclick=()=>run(()=>download('매출거래처',partyHeaders,people.flatMap(p=>{
     const codes=sources.filter(s=>index.links[s.code]===p.id);
     return [[p.name,p.number,p.representative,p.address,p.contact,p.phone,p.email,codes.length===1?codes[0].code:'']];
   })));
   $('[data-action=seed]').onclick=()=>run(()=>download('매출처 매칭 후보',partyHeaders,sources.filter(s=>!index.links[s.code]).map(s=>[s.name,s.nums.length===1?s.nums[0]:'','','','','','',s.code])));
   $('[data-action=template]').onclick=()=>run(()=>download('거래처 등록 양식',partyHeaders,[]));
   $('[data-action=import]').onclick=()=>fileForm(false);
  }else{
   const m=$('[data-month]'),c=$('[data-source]');m.value=ym;c.value=filter;
   m.onchange=c.onchange=()=>{ym=m.value;filter=c.value;drawList()};
  }
  q.oninput=()=>{search=q.value;drawList()};drawList();
 }
 const fits=values=>!search.trim()||matchMany(values.join(' '),search);
 function drawList(){
  const total=$('[data-total]');
  if(tab==='거래처'){
   total.textContent=(ctx.target?'현재 선택 · '+dir(ctx.target)+'　|　':'')+'이력 코드 '+sources.length+'개 · 미연결 '+sources.filter(s=>!index.links[s.code]).length+'개. 사업자번호 일치 여부를 확인한 뒤 연결하세요.';
   return table(['코드','원본 거래처','사업자번호','매칭 근거','정산 거래처','확인'],sources.map(s=>{
    const p=index.links[s.code],num=s.nums.length===1?s.nums[0]:'';
    const same=people.filter(x=>num&&x.number===num),names=people.filter(x=>partyKey(s.name)===partyKey(x.name));
    const h=same.length===1?same[0]:names.length===1?names[0]:null;
    return {rank:ctx.target&&h?.id===ctx.target&&!p?0:p?2:1,cells:[s.code,s.names.join(' / '),s.nums.join(' / ')||'미입력',p?'연결 완료':same.length===1?'번호 일치':h?'이름 후보':'확인 필요',p?dir(p):h?.name||'—',...(p?['완료']:[])],action:p?'':'연결',s,h};
   }).filter(x=>fits(x.cells)).sort((a,b)=>a.rank-b.rank),{'연결':link});
  }
  const rows=all.filter(r=>(!ym||r.month===ym)&&(!filter||r.code===filter)&&fits([r.code,r.name,r.o,r.d,r.model,r.rep?.name]));
  const net=sum(rows,r=>r.a*r.n),tax=sum(rows,r=>r.v*r.n);
  total.textContent=nf(sum(rows,r=>r.n))+'건 · 원본 기재 '+nf(sum(rows,r=>r.q*r.n))+'대 · 공급가 '+money(net)+' · 부가세 '+money(tax)+' · 합계 '+money(net+tax);
  if(tab==='매출')return table(['매출월','거래처','정산 연결','건수','대수','공급가','부가세','합계','상세'],[...group(rows,r=>JSON.stringify([r.month,r.code]))].map(([,a])=>{
   const r=a[0],net=sum(a,x=>x.a*x.n),vat=sum(a,x=>x.v*x.n);
   return {cells:[r.month,r.name,dir(index.links[r.code]),sum(a,x=>x.n),sum(a,x=>x.n*x.q),net,vat,net+vat],action:'구간',r};
  }).sort((a,b)=>b.cells[0].localeCompare(a.cells[0])||b.cells[5]-a.cells[5]),{'구간':({r})=>{tab='단가';ym=r.month;filter=r.code;render()}});
  const list=[],idx=rateIndex(prices);
  const full=group(all,keyFor);for(const a of group(rows,keyFor).values()){
   const r=a[0],values=new Set(a.map(x=>x.a/x.q)),p=index.links[r.code];
   const variants=checkPattern(full.get(keyFor(r))).filter(k=>k.includes('단가'));const title=r.rep?.name||r.model;const hist=r.q===1?idx.get(route(p,r.o,r.d,title))||[]:[];
   if(tab==='검증'){
    for(const x of a){
     const flags=issues(x);flags.push(...variants);
     const contract=hist.find(h=>h.starts<=x.first);
     if(contract&&x.q===1&&contract.price!==x.a)flags.push('적용 단가 차이');
     if(flags.length)list.push({cells:[flags.join(' · '),x.month,x.name,x.o,x.d,x.model,x.q,x.a,x.n,x.file+'번 파일 / NO '+(x.row-1)],action:'비교',a});
    }
   }else list.push({cells:[r.name,r.o,r.d,title,r.q,sum(a,x=>x.n),Math.min(...values).toLocaleString('ko-KR')+(values.size>1?' ~ '+Math.max(...values).toLocaleString('ko-KR'):''),variants[0]||(!p?'미연결':hist[0]?money(hist[0].price)+' / '+hist[0].starts:issues(r)[0]||'단가 일치')],action:'비교',a});
  }
  if(tab==='검증')total.textContent='검토 후보 '+nf(sum(list,x=>x.cells[8]))+'건 · 동일 조건의 단가 차이는 계약 변경·추가 운임일 수 있습니다. NO는 집계의 첫 원본 번호입니다.';
  table(tab==='검증'?['확인 사유','매출월','거래처','출발지','도착지','차종','대수','건당 공급가','건수','최초 근거','상세']:['거래처','출발지','도착지','대표 차종','건당 대수','건수','대당 환산 범위','최근 확정 / 상태','상세'],list.sort((a,b)=>a.a[0].name.localeCompare(b.a[0].name,'ko')),{비교:compare});
 }
 const back=()=>{$('[data-action=back]').onclick=render};
 function link({s,h}){
  panel.innerHTML=button('back','목록으로')+'<h3>'+label(s.names.join(' / '))+' · '+label(s.code)+'</h3><p>사업자번호 '+label(s.nums.join(' / ')||'미입력')+'</p><label>연결할 매출처<select class="select" data-party>'+opt('','직접 선택')+people.map(p=>opt(p.id,p.name+' / '+(p.number||'번호 없음'))).join('')+'</select></label>'+button('link','선택한 거래처와 연결',true)+'<p>사업자번호가 비어 있으면 계약서와 대조 후 연결하세요. 등록된 거래처가 없으면 거래처 등록 또는 엑셀 업로드를 이용하세요.</p>';
  back();if(ctx.target&&byId.has(ctx.target))$('[data-party]').value=ctx.target;else if(h&&h.number&&s.nums.length===1&&h.number===s.nums[0])$('[data-party]').value=h.id;
  $('[data-action=link]').onclick=()=>run(async()=>{
   const party=$('[data-party]').value;if(ctx.target&&party!==ctx.target)throw Error('선택한 정산 대상과 다릅니다. 거래처를 다시 선택하세요.');
   if(!party||s.nums.length>1)throw Error('거래처와 사업자번호를 확인하세요.');
   if(!await confirmBox(s.name+' → '+dir(party)+' · 기존 마감은 유지하고 이력 코드와 연결합니다. 중복 연결은 차단됩니다.',{title:'매출처 연결',ok:'연결 확정'}))return;
   await rpc('link',{party,code:s.code});changed=true;await fetchIndex();render();tell('연결 완료 · 창을 닫으면 배차 정산에 반영됩니다.');
  });
 }
 const previous=(p,o,d,m)=>rateIndex(prices).get(route(p,o,d,m))?.[0];
 function priceItem(code,origin,dest,model,amount,starts,why){
  const party=index.links[code],last=previous(party,origin,dest,model);
  if(!byId.has(party)||![origin,dest,model].every(Boolean)||!/^[1-9][0-9]{0,8}$/.test(amount)||!/^\d{4}-\d\d-\d\d$/.test(starts)||starts<'2026-12-01'||last?.starts>=starts||why.length<2)throw Error('매출처 연결, 출발지, 도착지, 차종, 양수 단가, 기존보다 늦은 적용일과 근거를 확인하세요.');
  return {party,origin,dest,model,price:+amount,starts,why,previous:last?.id||null};
 }
 async function commitRates(items){
  if(!items.length||!await confirmBox((items.length===1?[dir(items[0].party),items[0].origin+' → '+items[0].dest,items[0].model,items[0].starts,money(items[0].price)].join(' · ')+' / ':'')+items.length+'개 구간의 공급단가를 확정합니다. 기존 마감과 수기 금액은 유지합니다.',{title:'단가 이력 추가',ok:'확정'}))return;
  await rpc('rates',{items});changed=true;await fetchIndex();tab='이력';render();
 }
 function compare({a}){
  const r=a[0],party=index.links[r.code],old=previous(party,r.o,r.d,r.rep?.name||r.model);
  const list=all.filter(x=>keyFor(x)===keyFor(r)).sort((a,b)=>b.last.localeCompare(a.last));
  panel.innerHTML=button('back','목록으로')+'<h3>'+label([r.name,r.o+' → '+r.d,r.rep?.name||r.model,r.q+'대'].join(' · '))+'</h3><p>전체 매출월 이력 · 단건 대당 공급가 기준입니다. 묶음·세액 차이는 직접 확인하세요.</p><div data-list></div>'+
   (party&&r.o&&r.d&&r.model&&r.q===1?'<h3>'+label(dir(party))+' · '+(old?'직전 단가 '+money(old.price)+' ('+old.starts+')':'최초 확정')+'</h3><form class="nt-strip">'+box('배차판 출발지','origin',r.o)+box('배차판 도착지','dest',r.d)+box('대표 차종','model',r.rep?.name||r.model)+box('적용 시작일','starts',todayStr(),'date')+box('대당 공급가 (원)','price','','number')+box('변경 근거','why')+'<button class="btn btn-primary">단가 확정</button></form><p>상품차량 기준표상 같은 대표 차종에 적용합니다. 미등록 차종은 정확한 표기만 허용합니다. 세액은 10%입니다. 운송일과 구간·차종이 일치하는 미마감 1대 건에 사용합니다. 기존 금액이 우선합니다.</p>':'<p>묶음은 배차 정산 입력에서 건별로 검토하세요. 1대 건은 거래처 연결과 구간·차종을 확인하세요.</p>');
  back();
  table(['매출월','하차일 범위','원본 차종','건당 대수','건당 공급가','건당 부가세','건수','후보'],list.map(x=>({cells:[x.month,x.first+' ~ '+x.last,x.model,x.q,x.a,x.v,x.n,...(candidate(x)&&party?[]:[issues(x).join(' · ')||'연결 필요'])],action:candidate(x)&&party?'선택':'',x})),{선택:({x})=>{$('[name=price]').value=x.a}});
  const f=panel.querySelector('form');
  if(f)f.onsubmit=e=>{e.preventDefault();run(async()=>{
   const v=Object.fromEntries(new FormData(f)),item=priceItem(r.code,v.origin.trim(),v.dest.trim(),v.model.trim(),v.price,v.starts,v.why.trim());
   if(route(party,r.o,r.d,r.rep?.name||r.model)!==route(party,item.origin,item.dest,item.model)&&!await confirmBox([item.origin+' → '+item.dest,item.model,money(item.price),item.starts].join(' · '),{title:'배차판 적용 조건 변경 확인',ok:'변경 확인'}))return;
   if(!list.some(x=>candidate(x)&&x.a===item.price)&&!await confirmBox(money(item.price)+'은 과거 단건 이력에 없습니다. 계약서를 확인하셨습니까?',{title:'단가 오기입 확인',ok:'계약 확인'}))return;
   await commitRates([item]);
  })};
 }

 function fileForm(rate){
  const headers=rate?rateHeaders:partyHeaders;
  panel.innerHTML=button('back','목록으로')+' <h3>'+(rate?'구간 단가':'거래처 정보')+' 업로드</h3><p>첫 행의 열 이름을 그대로 사용하세요. 한 파일에 최대 300행입니다. '+(rate?'적용일은 YYYY-MM-DD로 입력하세요. 이전 단가와 다른 신규 금액은 계약서와 대조하세요.':'번호는 하이픈 없이 입력하세요. 빈칸은 유지합니다. 신규 업체는 회사로 등록합니다. 거래처코드는 이력 매칭에 사용합니다.')+'</p><input type="file" accept=".xlsx" aria-label="엑셀 양식">'+button('check','일괄 검증',true)+'<div data-list></div><div data-go></div>';
  back();const file=panel.querySelector('input');
  file.onchange=()=>{$('[data-list]').replaceChildren();$('[data-go]').replaceChildren()};
  $('[data-action=check]').onclick=()=>run(async()=>{
   file.onchange();
   const raw=await inputSheet(file.files[0],headers),unique=new Set(),todo=[],errors=[];
   const rows=raw.map((v,i)=>{
    try{
     if(rate){
      const [code,o,d,m,price,start,note]=v,item=priceItem(code,o,d,m,(/^\d{1,3}(,\d{3})+$/.test(price)?price.replace(/,/g,''):price),start,note),k=route(item.party,o,d,m);
      if(unique.has(k))throw Error('동일 구간 중복');
      unique.add(k);todo.push(item);
      const old=previous(item.party,o,d,m);
      const matches=all.some(t=>t.code===code&&t.o===o&&t.d===d&&t.model===m&&candidate(t)&&t.a===item.price);
      return {cells:[i+2,matches?'이력 일치':'계약 확인 필요',dir(item.party),o,d,m,old?.price??'신규',item.price,start,note]};
     }
     const [name,rawNo,representative,address,contact,phone,email,code]=v,number=rawNo.replace(/[- ]/g,'');
     if(!canRegisterParty(name)||number&&!/^\d{10}$/.test(number)||email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))throw Error('상호·사업자번호·이메일 확인');
     const matches=people.filter(x=>(number&&x.number===number)||partyKey(x.name)===partyKey(name));
     if(matches.length>1)throw Error('복수 거래처 일치');
     const p=matches[0],s=sources.find(x=>x.code===code);
     if(p&&(partyKey(p.name)!==partyKey(name)||number&&p.number&&number!==p.number))throw Error('기존 상호·번호 충돌');
     if(!p&&!number)throw Error('신규 사업자번호 필요');
     if(code&&(!s||s.nums.length>1||index.links[code]&&index.links[code]!==p?.id||s.nums[0]&&s.nums[0]!== (number||p?.number)))throw Error('이력 코드·사업자번호 불일치');
     for(const k of ['n'+partyKey(name),number?'b'+number:'',code?'c'+code:''].filter(Boolean)){if(unique.has(k))throw Error('파일 내 중복');unique.add(k)}
     const value={name:p?.name||name,number:number||p?.number||'',entity:p?.entity||'company',sources:p?.sources||[],owner:p?.owner||''};
     for(const [k,val] of Object.entries({representative,address,contact,phone,email}))value[k]=val||p?.[k]||'';
     const diff=['number','representative','address','contact','phone','email'].filter(k=>value[k]!==norm(p?.[k]));
     if(!p||diff.length||code&&!index.links[code])todo.push({value,p,code,line:i+2,diff});
     return {cells:[i+2,!p?'신규':diff.length?'정보 변경':code&&!index.links[code]?'연결':'동일',value.name,value.number,code,...['representative','address','contact','phone','email'].map(k=>value[k])]};
    }catch(e){errors.push(i+2);return {cells:[i+2,e.message,...v]}}
   });
   table(rate?['행','판정','매출처','출발지','도착지','차종','기존 단가','변경 단가','적용일','근거']:['행','판정','거래처','번호','코드','대표자','주소','담당자','연락처','이메일'],rows);
   tell('총 '+rows.length+'행 · 변경 '+todo.length+'행 · 오류 '+errors.length+'행'+(errors.length?' · 오류 행 '+errors.slice(0,10).join(', '):''),!!errors.length);
   if(errors.length||!todo.length)return;
   $('[data-go]').innerHTML=button('save','검토한 '+todo.length+'건 저장',true);
   $('[data-action=save]').onclick=()=>run(async()=>{
    if(rate)return commitRates(todo);
    if(!await confirmBox('거래처 '+todo.length+'건을 순서대로 반영합니다. 기존 배차판 연결은 유지합니다. 실패 시 해당 행에서 멈춥니다.',{title:'거래처 저장',ok:'등록·연결'}))return;
    $('[data-go]').replaceChildren();
    for(const {value,p,code,line,diff} of todo){
     if(!alive())return;
     try{
      const id=!p||diff.length?await workspaceRpc('mm_billing_party_save',{p_kind:'sale',p_id:p?.id||null,p_version:p?.version||null,p_value:value}):p.id;
      changed=true;
      if(code&&!index.links[code])await rpc('link',{party:id,code});
     }catch(e){await fetchIndex();throw Error(line+'행에서 중단했습니다. 앞선 저장 및 연결 여부를 다시 확인하세요. '+e.message)}
    }
    await fetchIndex();tab='거래처';render();tell('등록·매칭 처리 완료');
   });
  });
 }
 function upload(){
  panel.innerHTML='<h3>월별 마감 이력 추가</h3><p>NTMS 운송통계 원본 XLS를 선택하세요. 기간이 나뉘면 두 파일을 함께 선택하세요. 매출월이 같은 자료는 한 번에 모두 올려야 합니다. 등록한 월은 덮어쓸 수 없습니다.</p><div class="nt-strip"><input type="file" multiple accept=".xls" aria-label="NTMS 운송통계 원본">'+button('read','원본 검증',true)+'</div><div data-list></div><h3>정산용 양식</h3><p>거래처코드는 거래처 등록·매칭 목록에서 확인하세요. 단가와 적용일은 계약 조건으로 입력하세요.</p><div class="nt-strip">'+button('sample','구간 단가 양식')+button('rates','단가 엑셀 검토')+button('parties','거래처 등록 양식')+button('business','거래처 엑셀 검토')+'</div>';
  const pick=panel.querySelector('input');pick.onchange=()=>{$('[data-list]').replaceChildren()};
  $('[data-action=sample]').onclick=()=>run(()=>download('매출 구간 단가',rateHeaders,[]));
  $('[data-action=parties]').onclick=()=>run(()=>download('거래처 등록',partyHeaders,[]));
  $('[data-action=rates]').onclick=()=>run(async()=>{await load();if(alive())fileForm(true)});
  $('[data-action=business]').onclick=()=>run(async()=>{await load();if(alive())fileForm(false)});
  $('[data-action=read]').onclick=()=>run(async()=>{
   pick.onchange();tell('파일 구조와 합계행 대조 중…');
   const result=await new Promise((ok,fail)=>{
    worker=new Worker(new URL('./nt-worker.js',import.meta.url));
    const limit=setTimeout(()=>{worker.terminate();fail(Error('검증 시간 초과'))},90000);
    worker.onmessage=e=>{clearTimeout(limit);worker.terminate();ok(e.data)};
    worker.onerror=()=>{clearTimeout(limit);worker.terminate();fail(Error('원본 분석을 시작하지 못했습니다.'))};
    worker.postMessage([...pick.files]);
   });
   if(result.error)throw Error(result.error);
   tell('합계 대조 완료 · 제외 '+JSON.stringify(result.excluded)+' · 과거 등록월 및 미래월 제외');
   const rows=result.months.map(([ym,g])=>{
    const allowed=ym>='2026-12'&&ym<=todayStr().slice(0,7)&&!index.months.some(x=>x.ym===ym);
    return {ym,g,cells:[ym,sum(g,x=>x[9]),sum(g,x=>x[9]*x[6]),sum(g,x=>x[9]*x[7]),sum(g,x=>x[9]*x[8]),...(allowed?[]:['등록 불가'])],action:allowed?'월 등록':''};
   });
   table(['매출월','건수','대수','공급가','부가세','등록'],rows,{'월 등록':async({ym,g})=>{
    if(!await confirmBox(ym+' 전체 매출 자료가 맞습니까? 월별 집계만 저장하며 이후 중복 등록은 차단합니다.',{title:'월 마감 이력',ok:'저장'}))return;
    await rpc('upload',{ym,groups:g});changed=true;loaded=false;await fetchIndex();tab='매출';await show();
   }});
  });
 }
 async function show(){if(tab!=='자료')await load();if(!alive())return;render();if(ctx.match){const x=ctx.match;ctx.match=null;const v=x.rows[0];const src=all.find(r=>r.code===v.code&&r.month===v.month&&r.row===v.row&&r.file===v.file&&r.q===v.q&&txt(r.model)===txt(v.model)&&index.links[r.code]===ctx.target);if(src){compare({a:[src]});return}tell('대조 자료가 바뀌었습니다. 다시 조회하세요.',true)}}
 run(async()=>{await fetchIndex();await show()});
}

async function showRatePreview(parent){
 const nonce=workspaceSession()?.nonce;
 if(!can()||!nonce)return;
 let guard,timer;
 const {el,close}=openModal({size:'wide nt-desk',title:'매출 단가 미리보기',sub:'계산안 전용 · 기존 단가와 마감 금액은 변경되지 않습니다.',
  body:'<section class="nt-preview"><p role="status">정산 권한과 배차 변경 여부를 확인하고 있습니다.</p></section>',
  onClose:()=>{clearInterval(guard);clearInterval(timer)}});
 const frame=el.querySelector('.nt-preview');
 const valid=()=>el.isConnected&&parent.isConnected&&can()&&workspaceSession()?.nonce===nonce;
 function shut(){frame.replaceChildren();clearInterval(timer);clearInterval(guard);if(el.isConnected)close()}
 guard=setInterval(()=>{if(!valid())shut()},800);
 timer=setInterval(()=>rpc('access').then(x=>{if(!x?.allowed)shut()}).catch(shut),60000);
 try{
 const data=await workspaceRpc('mm_nt_price_preview',{},{timeoutMs:23000});
 if(!valid())return shut();
 if(data?.changed){frame.textContent='상품차 중량표 또는 운송 장비 정보가 변경됐습니다. 단가 계산안을 다시 대조하세요.';return}
 if(!Array.isArray(data?.rows)||!data.total)throw Error();
 const all=data.rows.map(([day,row,party,model,id])=>({day,row,party,model,z:data.rules[id]}));
 const chosen=new Map(),trucks=new Map();
 for(const {z} of all)if(z[13])trucks.set(z[13],(trucks.get(z[13])||0)+1);
 const read=x=>{const a=x.z,k=chosen.get(a[13]);return k?a[k]:a[0]};
 const asMoney=v=>Number.isFinite(v)?money(v):'—';
 const warning=data.total-all.length;
 frame.innerHTML='<strong>이력 우선 계산안 (참고용) · '+label(data.asof)+' 기준</strong><p>현재 입력액은 ‘계약 단가 · 차이만 보기’에서 확인하세요. 이 이전 계산안에서는 동일 조건 2건 이상에서 90% 이상 반복된 단가를 우선합니다. 벤츠는 상품차 2,500kg부터 중량차, 테슬라는 장비별로 구분합니다. 계약과 다른 금액은 확인필요로 표시합니다.</p>'+
 '<p>산출 당시 기준입니다. 조회 전 변경·제외된 '+nf(warning)+'건과 이후 추가된 배차는 집계하지 않습니다. 정산 전 매출처와 실운송을 확인하세요.</p>'+
 '<div class="ntp-tools"><label>거래처<select class="input" data-party>'+opt('','전체 거래처')+[...new Set(all.map(a=>a.party).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko')).map(p=>opt(p,p)).join('')+'</select></label>'+
 '<label>검토 구분<select class="input" data-filter>'+['전체','계약 차이','확인필요','장비 선택 전','기타 보류','과거 90%','계약표','장비 선택 후'].map(k=>opt(k,k)).join('')+'</select></label>'+
 '<label>운송일<select class="input" data-day>'+opt('','전체 일자')+[...new Set(all.map(a=>a.day))].sort().reverse().map(d=>opt(d,d)).join('')+'</select></label>'+
 '<label>차종·지역·장비·사유<input class="input" type="search" data-search placeholder="검색어"></label></div>'+
 '<details><summary>장비별 일괄 확인 · '+nf(trucks.size)+'대</summary><p>같은 그룹 전체 운송분에 적용해 봅니다. 끝번호가 같아도 그룹을 구분하세요. 화면을 닫으면 선택은 초기화됩니다.</p><div class="ntp-tools">'+
 [...trucks].sort().map(([k,n])=>'<label>'+label(k)+' ('+nf(n)+'건)<select class="input" data-truck="'+label(k)+'">'+opt('','미선택')+opt('11','카캐리어')+opt('12','셀프로더')+'</select></label>').join('')+'</div></details>'+
 '<p data-count role="status"></p><div class="ntp-grid"><table><thead><tr>'+['운송일 / 행','거래처 · 차종','비교 지역','조건 · 중량','계산안','계약표','표시 · 근거','최빈 / 표본','계약 출처','장비 후보'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody></tbody></table></div>'+
 '<div class="ntp-tools"><button type="button" class="btn" data-prev>이전</button><span data-page></span><button type="button" class="btn" data-next>다음</button></div>';
 const q=s=>frame.querySelector(s);
 let page=0;
 function draw(){
 if(!valid())return shut();
 const t=q('[data-search]').value.trim().toLowerCase().split(/\s+/),filter=q('[data-filter]').value,party=q('[data-party]').value,day=q('[data-day]').value;
 const rows=all.filter(x=>{
  const a=x.z,sel=chosen.has(a[13]);
  if((day&&day!==x.day)||(party&&party!==x.party))return false;
  if(filter!=='전체'&&!({'계약 차이':a[3]==='계약 차이','확인필요':a[2]==='확인필요'||sel,'장비 선택 전':!sel&&!!a[11],'기타 보류':!a[0]&&!a[11],'과거 90%':a[1]==='과거 90%','계약표':a[1]==='계약표','장비 선택 후':sel})[filter])return false;
  const text=[x.model,x.party,x.day,...a].join(' ').toLowerCase();return t.every(k=>text.includes(k));
 });
 const pages=Math.max(1,Math.ceil(rows.length/60));page=Math.max(0,Math.min(page,pages-1));
 q('[data-count]').textContent='조회 '+nf(rows.length)+'건 · 산출 '+nf(rows.filter(read).length)+'건 · 공급가 '+money(sum(rows,x=>read(x)||0))+' (장비 선택분 포함)';
 q('[data-page]').textContent=(page+1)+' / '+pages;q('[data-prev]').disabled=!page;q('[data-next]').disabled=page===pages-1;
 q('tbody').innerHTML=rows.slice(page*60,page*60+60).map(x=>{
  const a=x.z,k=chosen.get(a[13]),price=read(x),ratio=k?a[k===11?18:19]||'계약표':a[9]?a[8]+' / '+a[9]:'—';
  return '<tr><td>'+label(x.day)+'<br>'+label(x.row)+'행</td><td>'+label(x.party)+'<br>'+label(x.model)+'</td><td>'+label(a[14]||'원장 확인')+'</td><td>'+label(k?k===11?'카캐리어':'셀프로더':a[4])+'<br>'+label(a[5]?a[5]+' kg':a[13])+'</td><td><b>'+asMoney(price)+'</b></td><td>'+asMoney(a[6])+'</td><td class="'+(a[3]==='계약 차이'?'ntp-conflict':price?'':'ntp-hold')+'">'+label(k?'확인필요 · 장비 선택':a[2]+' · '+a[3])+'<br>'+label(k?'선택 미리보기':a[1])+'</td><td>'+label(ratio)+'</td><td>'+label(a[10]||'—')+'</td><td>'+(a[11]?'카캐리어 '+asMoney(a[11])+'<br>셀프로더 '+asMoney(a[12]):'—')+'</td></tr>'
 }).join('')||'<tr><td colspan="10">해당 조건의 배차가 없습니다.</td></tr>';
 }
 frame.onchange=e=>{const t=e.target;if(t.dataset.truck){if(t.value)chosen.set(t.dataset.truck,+t.value);else chosen.delete(t.dataset.truck)}page=0;draw()};
 q('[data-search]').oninput=()=>{page=0;draw()};q('[data-next]').onclick=()=>{page++;draw()};q('[data-prev]').onclick=()=>{page--;draw()};draw();
 }catch{if(!valid())return shut();frame.textContent='계산안을 불러오지 못했습니다. 접근 권한을 확인한 뒤 창을 닫고 다시 조회하세요.'}
}

async function showActualNT(parent){
 const nonce=workspaceSession()?.nonce;
 if(!can()||!nonce)return;
 let guard,auth,ticket=0,page=0;
 const {el,close}=openModal({size:'wide nt-desk',title:'NTMS 건별 매출 단가',sub:'매출월별 원본 · 운송일은 하차일 기준입니다. 이미 청구한 금액은 다시 마감하지 않습니다.',
 body:'<div class="nt-preview"><form class="ntp-tools"><label>매출월<select class="input" name="m">'+Array.from({length:11},(_,i)=>{const m='2026-'+String(11-i).padStart(2,'0');return opt(m,m)}).join('')+'</select></label><label>대조 결과<select class="input" name="state">'+opt('','전체')+opt('linked','입력 당시 일치')+opt('rest','미연결')+opt('review','별도 확인')+'</select></label><label>차대번호·Commission·거래처·구간<input class="input" type="search" maxlength="70" name="find"></label><button class="btn btn-primary">조회</button></form><p role="status"></p><div class="ntp-grid"></div><div class="ntp-tools"><button type="button" class="btn" data-back>이전</button><span data-num></span><button type="button" class="btn" data-more>다음</button></div></div>',
 onClose:()=>{clearInterval(guard);clearInterval(auth);ticket++}});
 const area=el.querySelector('.nt-preview'),q=k=>area.querySelector(k),form=q('form');
 const live=()=>el.isConnected&&parent.isConnected&&can()&&workspaceSession()?.nonce===nonce;
 function shut(){clearInterval(guard);clearInterval(auth);area.replaceChildren();if(el.isConnected)close()}
 guard=setInterval(()=>{if(!live())shut()},800);auth=setInterval(()=>rpc('access').then(r=>{if(!r?.allowed)shut()}).catch(shut),60000);
 async function run(){
 const t=++ticket;
 if(!live())return shut();
 q('[data-back]').disabled=q('[data-more]').disabled=true;q('[role=status]').textContent='매출 내역을 조회하고 있습니다.';q('.ntp-grid').replaceChildren();q('[data-num]').textContent='';
 try{
 const a=await workspaceRpc('mm_nt_trips',{p_view:'list',p_filter:{month:form.elements.m.value,find:form.elements.find.value,state:form.elements.state.value,page}},{timeoutMs:21000});
 if(t!==ticket||!live())return;
 const pages=Math.max(1,Math.ceil(a.total/80));
 q('[role=status]').textContent='조회 '+nf(a.total)+'건 · 입력 당시 일치 '+nf(a.linked)+'건 · 공급가 '+money(a.amount)+' · 원본은 상·하반기 구분과 NO로 표시합니다.';
 const titles=['하차일 / 매출일','차대번호 등','청구처','구간','차종','대수','대당 단가','공급가','부가세','대조 결과','원본'];
 q('.ntp-grid').innerHTML='<table><thead><tr>'+titles.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+a.rows.map(([bill,day,vin,p,o,d,m,n,amount,vat,flag,issue,f,i,ok])=>'<tr><td>'+label(day)+'<br>'+label(bill)+'</td><td>'+label(vin||'원본 확인')+'</td><td>'+label(p)+'</td><td>'+label(o)+' → '+label(d)+'</td><td>'+label(m)+'</td><td>'+nf(n)+'</td><td><b>'+(n>0&&amount%n===0?money(amount/n):'묶음 확인')+'</b></td><td>'+money(amount)+'</td><td>'+money(vat)+'</td><td class="'+(ok?'':'ntp-hold')+'">'+label((ok?'일치 · ':'')+flag+(issue?' · '+issue:''))+'</td><td>'+(f===1?'상반기':'하반기')+' #'+nf(i-1)+'</td></tr>').join('')+'</tbody></table>';
 if(!a.total)q('.ntp-grid').textContent='해당 매출월과 조건에 맞는 내역이 없습니다.';
 q('[data-back]').disabled=!page;q('[data-more]').disabled=page>=pages-1;
 q('[data-num]').textContent=(page+1)+' / '+pages;
 }catch{if(t===ticket&&live())q('[role=status]').textContent='원본 단가 조회에 실패했습니다. 정산 권한과 연결을 확인한 뒤 다시 조회하세요.'}
 }
 form.onsubmit=e=>{e.preventDefault();page=0;run()};
 for(const a of form.querySelectorAll('select'))a.onchange=()=>{page=0;run()};
 q('[data-back]').onclick=()=>{page--;run()};q('[data-more]').onclick=()=>{page++;run()};run();
}
async function actualNTPrices(orders,calculated){
 const rows=orders.filter(o=>calculated.has(o.id)&&o.date>='2026-01-01'&&o.date<='2026-11-30');
 if(!rows.length)return {};
 const result={};
 for(let start=0;start<rows.length;start+=16000){
  const part=rows.slice(start,start+16000),days=part.map(r=>r.date).sort();
  const found=await workspaceRpc('mm_nt_trips',{p_view:'prices',p_filter:{from:days[0],to:days[days.length-1],orders:part.map(r=>r.id)}},{timeoutMs:20000});
  if(!can())throw Error('정산 권한을 다시 확인하세요.');
  Object.assign(result,found);
 }
 return result;
}

// Read-only reconciliation. Price visibility is checked by the server on every page.
function openCross(parent,initial){
 const nonce=workspaceSession()?.nonce;
 if(!can()||!nonce)return;
 const names={report:'검증 결과',board:'배차·운송이력 기준',nt:'NTMS 기준'};
 const status={linked:'연결 확인',candidate:'대조 후보',changed:'연결 변경 확인',many:'중복 확인',single:'반대편 없음',invalid:'번호 확인'};
 const months=Array.from({length:11},(_,i)=>'2026-'+String(i+1).padStart(2,'0'));
 let mode=initial,page=0,token=0,watch,guard;
 const {el,close}=openModal({size:'wide nt-desk nt-cross',title:'운송이력 검증 · 상호 대조',
 sub:'정산 전용 조회 화면입니다. 배차, 단가, 마감 금액은 변경되지 않습니다.',
 body:'<div class="nt-preview"><nav aria-label="대조 기준">'+Object.entries(names).map(([k,t])=>'<button type="button" class="btn" data-view="'+k+'">'+t+'</button>').join('')+'</nav>'+
 '<div data-summary></div><p data-hint></p><form class="ntp-tools"><label>운송월<select class="input" name="m"></select></label><label data-state>처리 구분<select class="input" name="st"></select></label><label data-why>확인 사유<select class="input" name="why">'+opt('','전체')+'</select></label><label class="nx-search"><span>검색</span><input class="input" name="find" type="search" maxlength="400"></label><button class="btn btn-primary">조회</button><button class="btn" type="button" data-reset>초기화</button></form>'+
 '<div class="nx-foot"><strong role="status" aria-live="polite"></strong><button class="btn" data-prev>이전</button><span data-pg></span><button class="btn" data-next>다음</button></div><div class="ntp-grid"></div></div>',
 onClose(){clearInterval(watch);clearInterval(guard);token++}});
 const q=s=>el.querySelector(s),form=q('form'),{m,st,why,find}=form.elements,grid=q('.ntp-grid'),msg=q('[role=status]');
 const live=()=>parent.isConnected&&el.isConnected&&nonce===workspaceSession()?.nonce&&can();
 function shut(){clearInterval(watch);clearInterval(guard);token++;if(el.isConnected){q('.nt-preview').replaceChildren();close()}}
 watch=setInterval(()=>{if(!live())shut()},750);
 guard=setInterval(()=>rpc('access').then(v=>{if(!v?.allowed)shut()}).catch(shut),60000);
 const choice=(v,t)=>'<button type="button" class="btn nx-pick" data-key="'+label(v)+'">'+label(t)+'</button>';
 const table=(titles,rows)=>'<table><thead><tr>'+titles.map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table>';
 function selectTab(next,needle='',month=''){
  const prevM=m.value;mode=next;page=0;
  const report=mode==='report';
  for(const b of el.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(mode===b.dataset.view));
  m.innerHTML=(report?opt('','상반기 전체'):'')+months.slice(0,report?6:11).map(v=>opt(v,v)).join('');
  m.value=month||(report?(prevM<='2026-06'?prevM:''):prevM||'2026-06');
  q('[data-state]').firstChild.nodeValue=report?'처리 구분':'대조 상태';
  st.innerHTML=opt('','전체')+(report?['기존','추가','추가 보류'].map(k=>opt(k,k)).join(''):opt('open','확인 대상 전체')+Object.entries(status).map(([k,t])=>opt(k,t)).join(''));
  q('[data-why]').hidden=!report;why.value='';find.value=needle;
  q('.nx-search span').textContent=report?'번호 끝자리 · 탭 · 행':'VIN · Commission · 거래처 · 구간';
  find.placeholder='여러 값은 쉼표로 구분 (최대 20개)';
  q('[data-hint]').textContent=report?'상반기 검증 당시 자료입니다. 아래 목록은 단가를 새로 연결하지 않은 원본 행 중 취소·연기·지원·미출고를 제외합니다. 끝 6자리로 찾은 차량은 원본에서 확인하세요.':'운송일과 NTMS 하차일 기준입니다. 같은 날짜·식별번호의 배차가 있으면 참고 이력보다 우선합니다. 대조 후보는 단가 미확정이며, 식별번호를 누르면 반대쪽 목록에서 다시 찾습니다.';
  q('[data-summary]').replaceChildren();run();
 }
 function summary(data){
  const byMonth=new Map(data.verified.map(x=>[x[0],x]));
  const list=data.stats.filter(x=>!m.value||x[0]===m.value);
  const vals=[['원본 행',sum(list,x=>x[1])],['기존 확인',sum(list,x=>x[2])],['신규 이력',sum(list,x=>x[3])],['추가 보류',sum(list,x=>x[4])],['추가 단가 연결',sum(list,x=>byMonth.get(x[0])?.[1]||0)]];
  q('[data-summary]').innerHTML='<div class="nx-metrics">'+vals.map(([k,v])=>'<div>'+k+'<b>'+nf(v)+'</b></div>').join('')+'</div><small>운송월 기준 · 추가 단가 연결은 기존과 신규 이력에 연결한 건을 합한 수치입니다. 아래 검색 조건은 확인 목록에만 적용됩니다.</small>';
  const last=why.value;why.innerHTML=opt('','전체')+data.reasons.map(a=>opt(a,a)).join('');why.value=last;
  grid.innerHTML=table(['운송일','원본 탭','엑셀 행','번호 끝자리','운송이력','확인 사유','상호 대조'],data.rows.map(([day,tab,row,tail,kind,reason])=>'<tr><td>'+label(day)+'</td><td>'+label(tab)+'</td><td>'+nf(row)+'</td><td>'+label(tail||'미기재')+'</td><td>'+label(kind)+'</td><td class="ntp-hold">'+label(reason)+'</td><td data-month="'+label(day.slice(0,7))+'">'+(tail?choice(tail,'차량 찾기'):'—')+'</td></tr>').join(''));
 }
 function compare(data){
  const flip=mode==='nt';
  const cell=(a,b)=>'<td><strong>'+label(a||'—')+'</strong><small>'+label(b||'')+'</small></td>';
  const routeText=(a,b)=>(a||'—')+' → '+(b||'—');
  const cols=flip?['NTMS 원본','배차·운송이력']:['배차·운송이력','NTMS 원본'];
  grid.innerHTML=table(['운송일 · 식별번호',...cols,'공급단가 · 공급가','대조 결과'],data.rows.map(r=>{
   const left=r.store?cell(r.customer,routeText(r.o,r.d)):'<td>—</td>';
   const right=r.file_no?cell(r.party,routeText(r.origin,r.dest)):'<td>—</td>';
   const details=(html,a,b)=>html.replace('</td>','<small>'+label(a)+'</small><small>'+label(b)+'</small></td>');
   const x=r.store?details(left,(r.car||'차종 미기재')+' · '+(r.units||'—')+'대',(r.store==='dispatch'?'배차판':'운송이력')+' · '+(r.tab||'탭 미기재')+' '+(r.rn||'—')+'행'):left;
   const y=r.file_no?details(right,(r.model||'차종 미기재')+' · '+r.qty+'대','매출 '+r.billed+' · '+(r.file_no===1?'상':'하')+'반기 #'+nf(r.line_no-1)):right;
   const price=r.file_no?cell(r.qty>0&&r.net%r.qty===0?money(r.net/r.qty):'묶음 확인','공급가 '+money(r.net)):'<td>—</td>';
   const same=(a,b)=>String(a??'').toUpperCase().replace(/\s+/g,'')===String(b??'').toUpperCase().replace(/\s+/g,'');
   const diff=r.store&&r.file_no?[[r.customer,r.party,'거래처'],[r.o,r.origin,'출발지'],[r.d,r.dest,'도착지'],[r.car,r.model,'차종'],[r.units,r.qty,'대수']].filter(([a,b])=>!same(a,b)).map(v=>v[2]):[];
   const vin=(flip?r.ident:r.vin)||r.vk;
   return '<tr><td>'+label(r.dy)+'<br>'+(vin?choice(r.vk||vin,vin):'미기재')+'</td>'+(flip?y+x:x+y)+price+'<td class="'+(r.status==='linked'?'nx-ok':'ntp-hold')+'"><strong>'+label(status[r.status])+'</strong><small>'+label([r.flag,r.issue].filter(Boolean).join(' · '))+'</small>'+(diff.length?'<small class="nx-diff">표기 차이 · '+diff.join(', ')+'</small>':'')+'</td></tr>';
  }).join(''));
 }
 async function run(){
  if(!live())return shut();
  const n=++token;grid.replaceChildren();grid.scrollTop=grid.scrollLeft=0;q('[data-prev]').disabled=q('[data-next]').disabled=true;q('[data-pg]').textContent='';
  if(mode==='report')q('[data-summary]').replaceChildren();
  if(find.value.split(/[,，;；|\t\n\r]+/).filter(v=>v.trim()).length>20){msg.textContent='검색어는 한 번에 20개까지 입력하세요.';return}
  msg.textContent='조회 중…';
  try{
   const data=await workspaceRpc('mm_nt_cross',{p:{view:mode,month:m.value,state:st.value,reason:why.value||'',q:find.value.trim(),page}},{timeoutMs:18500});
   if(n!==token||!live())return;
   if(mode==='report')summary(data);else compare(data);
   const pages=Math.max(1,Math.ceil(data.total/50));
   msg.textContent=mode==='report'?'확인 목록 '+nf(data.total)+'행':'조회 '+nf(data.total)+'건 · 연결 '+nf(data.linked)+'건 · 연결 공급가 '+money(data.amount);
   if(!data.total)grid.textContent='조건에 맞는 내역이 없습니다. 운송월이나 검색어를 확인하세요.';
   q('[data-pg]').textContent=(page+1)+' / '+pages;q('[data-prev]').disabled=!page;q('[data-next]').disabled=page+1>=pages;
  }catch{if(n===token&&live()){grid.replaceChildren();q('[data-summary]').replaceChildren();msg.textContent='조회하지 못했습니다. 정산 권한과 연결을 확인한 뒤 다시 조회하세요.'}}
 }
 el.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>selectTab(b.dataset.view,mode==='report'?'':find.value));
 form.onsubmit=e=>{e.preventDefault();page=0;run()};
 for(const f of [m,st,why])f.onchange=()=>{page=0;run()};
 q('[data-reset]').onclick=()=>{st.value=why.value=find.value='';page=0;run()};
 q('[data-prev]').onclick=()=>{page--;run()};q('[data-next]').onclick=()=>{page++;run()};
 grid.onclick=e=>{const btn=e.target.closest('[data-key]');if(btn)selectTab(mode==='board'?'nt':'board',btn.dataset.key,btn.parentElement.dataset.month||m.value)};
 selectTab(initial);
}

function openContracts(parent){
 const nonce=workspaceSession()?.nonce;
 if(!can()||!nonce)return;
 const {el,close}=openModal({size:'wide nt-desk nt-cross',title:'12월 계약 단가 대조',sub:'12월 1~21일 운송분 · 공급가 기준 · 마감은 별도 확정',
 body:'<div class="nt-preview"><strong data-count></strong><p>계약 단가를 먼저 입력했습니다. 차이는 계약 단가에서 NTMS 최빈 단가를 뺀 금액입니다. 일부 상이는 최빈 단가와 일치하지만 과거에 다른 금액도 있었던 건입니다.</p>'+
 '<form class="ntp-tools"><label>대조 결과<select class="input" name="mode">'+['차이','일부 상이','최빈값 미확정','이력 없음','일치','전체'].map(s=>'<option>'+s+'</option>').join('')+'</select></label>'+
 '<label class="nx-search">거래처 · 구간 · VIN · 차종<input class="input" name="search" type="search" maxlength="120"></label><button class="btn btn-primary">조회</button></form>'+
 '<div class="nx-foot"><strong role="status"></strong><button class="btn" data-prev>이전</button><span data-pg></span><button class="btn" data-next>다음</button></div><div class="ntp-grid"></div></div>',foot:'<button class="btn" data-close>닫기</button>'});
 let page=0,token=0;
 const q=s=>el.querySelector(s),form=q('form'),alive=()=>parent.isConnected&&el.isConnected&&can()&&nonce===workspaceSession()?.nonce;
 const shut=()=>{clearInterval(watch);clearInterval(guard);token++;if(el.isConnected){q('.nt-preview').replaceChildren();close()}};
 const watch=setInterval(()=>{if(!alive())shut()},750);
 const guard=setInterval(()=>rpc('access').then(v=>{if(!v?.allowed)shut()}).catch(shut),60000);
 async function run(){
  const seq=++token,grid=q('.ntp-grid'),msg=q('[role=status]');
  grid.replaceChildren();q('[data-count]').textContent='';q('[data-pg]').textContent='';q('[data-prev]').disabled=q('[data-next]').disabled=true;
  msg.textContent='계약표와 운송 이력을 대조하는 중…';
  try{
   const data=await workspaceRpc('mm_nt_dec_contract',{p_filter:form.elements.mode.value,p_find:form.elements.search.value,p_page:page});
   if(!alive()||seq!==token)return;
   if(data.changed){msg.textContent='상품차 또는 운송 장비 기준이 바뀌어 재대조가 필요합니다.';return;}
   const {counts,total,stored,found,rows}=data;
   q('[data-count]').textContent='현재 적용 대상 '+nf(total)+'건 · '+Object.entries(counts).map(([k,n])=>k+' '+nf(n)+'건').join(' · ')+(stored>total?' · 마감·변경 등 제외 '+nf(stored-total)+'건':'');
   msg.textContent=found?'조회 '+nf(found)+'건':'해당하는 운송이 없습니다.';
   q('[data-pg]').textContent=(page+1)+' / '+Math.max(1,Math.ceil(found/80));q('[data-prev]').disabled=!page;q('[data-next]').disabled=(page+1)*80>=found;
   if(!rows.length)return;
   grid.innerHTML='<table><thead><tr><th>운송일 / VIN</th><th>거래처 / 차종</th><th>운송 구간</th><th>분류 / 계약표</th><th>계약 입력</th><th>NTMS 최빈</th><th>차이</th><th>동일 / 전체 이력</th><th>판정</th></tr></thead><tbody>'+rows.map(([day,vin,client,model,o,d,amt,mark,hist,n,total,ref,mode,why])=>{
    const gap=hist==null?'—':(amt>hist?'+':'')+money(amt-hist);
    const title=mark==='차이'&&why!=='계약 차이'?'차이 · 표본 주의':mark;
    return '<tr><td>'+esc(day)+'<br>'+esc(vin)+'</td><td>'+esc(client)+'<br>'+esc(model)+'</td><td>'+esc(o)+' → '+esc(d)+'</td><td>'+esc(mode)+'<br>'+esc(ref)+'</td><td><b>'+money(amt)+'</b></td><td>'+(hist==null?'—':money(hist))+'</td><td><strong>'+gap+'</strong></td><td>'+nf(n)+' / '+nf(total)+'</td><td>'+esc(title)+'</td></tr>';
   }).join('')+'</tbody></table>';
  }catch{if(seq===token&&alive())msg.textContent='대조 결과를 불러오지 못했습니다. 권한 확인 후 다시 조회하세요.'}
 }
 form.onsubmit=e=>{e.preventDefault();page=0;run()};form.elements.mode.onchange=()=>form.requestSubmit();
 q('[data-prev]').onclick=()=>{page--;run()};q('[data-next]').onclick=()=>{page++;run()};run();
}
