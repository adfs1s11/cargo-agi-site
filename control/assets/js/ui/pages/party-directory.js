import {directoryOrder} from '../../core/directory-sort.js';
import {partySteps,takeRequested} from '../party-steps.js';
import {workspaceProfile,workspaceRpc} from '../../core/supabase-session.js';
import {esc,openModal,confirmBox,toast} from '../../core/utils.js';
import {matchMany} from '../../core/multi-search.js';
import {partyKey,canRegisterParty,orderCustomer} from '../../core/billing-names.js';
import {driverIdentity,validDriverName} from '../../core/driver-master.js';

const businessNumber=s=>String(s||'').replace(/^(\d{3})(\d{2})(\d{5})$/,'$1-$2-$3');
const entityLabel=p=>p.entity==='sole'?'개인사업자':'회사';
const missing=p=>!p.number||!p.contact||!p.email;
const searchable=(label,details='')=>[label,details].filter(Boolean).join(' · ');

function directory(data,sale){
 const parties=directoryOrder(data.parties,p=>p.name,p=>p.number);
 const key=sale?partyKey:id=>id;
 const assigned=new Map();
 for(const p of parties){
  for(const source of sale?[p.name,...p.sources]:p.sources)assigned.set(key(source),p);
 }
 const choices=new Map();
 for(const r of data.choices){
  if(sale){
   if(!canRegisterParty(r))continue;
   const k=key(r);
   if(!choices.has(k))choices.set(k,{id:r,label:orderCustomer(r),variants:[]});
   choices.get(k).variants.push(r);
  }else{
   if(!validDriverName(r.driver))continue;
   const d=driverIdentity(r.driver,r.company);
   choices.set(r.id,{id:r.id,label:d.name,detail:searchable(d.company||'소속 미입력',r.plate||'차량 미등록'),individual:r.individual});
  }
 }
 for(const p of parties)for(const s of p.sources){
  if(!choices.has(key(s)))choices.set(key(s),{id:s,label:sale?s:'명부 확인 필요',retired:true});
 }
 const list=directoryOrder([...choices].map(([k,x])=>({...x,k,party:assigned.get(k),detail:x.detail||(x.retired?'기존 연결':x.variants?.filter(v=>v!==x.label).join(' · ')||'')})),x=>x.label,x=>x.detail);
 const unlinked=list.filter(x=>!x.party&&!x.retired&&!x.individual);
 const connections=p=>list.filter(x=>x.party===p);
 return {parties,key,list,unlinked,connections,assigned};
}

export default async function renderDirectory(view){
 const sale=location.hash.split('?')[0]==='#/sale-parties';
 const kind=sale?'sale':'company', side=sale?'매출':'매입', label=side+' 거래처';
 const source=sale?'배차 거래처':'기사', unit=sale?'곳':'명';
 const canClose=['admin','settlement'].includes(workspaceProfile()?.role);
 const closing=sale?'#/sale-closing':'#/purchase-closing';
 const root=document.createElement('section');
 root.className='party-dir';
 view.replaceChildren(root);
 const params=new URLSearchParams(location.hash.split('?')[1]);
 const linking=params.get('tab')==='link',base=sale?'#/sale-parties':'#/purchase-parties';
 const requested=takeRequested();
 let catalog,editable,busy=false,mode=linking?'available':'all';
 root.innerHTML=partySteps(sale?'sale':'purchase',linking?1:0,canClose)+`
  <div class="pd-bar"><div><h3>${linking?source+' 연결':label+' 등록'}</h3>
  <p class="pd-desc">${linking?(sale?'배차판에서 사용한 명칭을 실제 청구할 거래처와 연결하세요.':'기사명·소속·차량번호를 확인하고 운송료를 지급할 거래처와 연결하세요.'):'상호, 사업자등록번호와 정산 담당자를 등록한 뒤 거래처 연결로 이동하세요.'}</p></div>
  <div class="pd-actions"><button class="btn" data-refresh>새로고침</button>
  ${linking?`<a href="${base}" class="btn">거래처 등록으로</a>`:''}<button type="button" class="btn btn-primary" data-add disabled ${linking?'hidden':''}>＋ ${label} 등록</button></div></div>
  <p data-notice role="status"></p><section data-content hidden><div class="pd-metrics"></div>
  <div class="card card-pad"><div class="pd-bar">
   <h3 data-title></h3><input class="input" type="search" data-query aria-label="거래처 복수 검색" placeholder="${linking?(sale?'배차판 명칭 · 청구처 검색':'기사명 · 차량번호 · 소속 검색'):'상호 · 사업자번호 · 담당자 검색'}"></div>
   <div data-results></div></div>
  <p class="pd-desc">${sale?'같은 상호의 공백과 법인 표기 차이는 함께 조회합니다. 미청구·회송 표기는 신규 연결 대상에서 제외합니다.':'개인사업자는 대표 본인과 소속 기사를 구분할 수 있습니다. 기사 명부의 소속과 승무 차량은 변경되지 않습니다.'} 변경은 미마감 자료에 적용되며 확정 내역은 유지됩니다.</p></section>`;
 const q=s=>root.querySelector(s);
 if(sale&&!linking)void import('../sales/nt-sales.js').then(x=>x.bindSalesTools(root,true)).catch(()=>{});
 function draw(){
  const {parties,unlinked,connections,list}=catalog,query=q('[data-query]').value;
  const linked=parties.filter(p=>connections(p).length).length;
  const filters=linking?[
   ['available','미연결 '+source,unlinked.length+unit],['linked','연결된 '+source,list.filter(x=>x.party).length+unit],['all','거래처별 관리',parties.length+'곳']
  ]:[
   ['all','등록 '+label,parties.length+'곳'],['incomplete','사업자·담당자 보완',parties.filter(missing).length+'곳'],['empty','연결 없는 거래처',(parties.length-linked)+'곳']
  ];
  q('.pd-metrics').innerHTML=filters.map(([id,text,count])=>`<button type="button" data-mode="${id}" aria-pressed="${id===mode}">${text}<b>${count}</b></button>`).join('');
  const bySource=linking&&mode!=='all';
  const rows=bySource?(mode==='available'?unlinked:list.filter(x=>x.party)).filter(x=>matchMany([x.label,x.detail,x.party?.name,...(x.variants||[])].join(' '),query)):parties.filter(p=>
   (mode!=='empty'||!connections(p).length)&&(mode!=='incomplete'||missing(p))&&
   matchMany([p.name,p.number,businessNumber(p.number),p.representative,p.address,p.contact,p.phone,p.email,entityLabel(p),...connections(p).flatMap(x=>[x.label,x.detail])].join(' '),query));
  q('[data-title]').textContent=filters.find(x=>x[0]===mode)[1]+' · '+rows.length+(bySource?unit:'곳');
  const head=bySource?[source,sale?'원본의 다른 표기':'명부 소속 · 차량',label,'연결 관리']:linking?['정산 상호','연결 현황',source+' 목록','관리']:['상호 · 구분','사업자등록번호 · 대표자','담당자 · 연락처','이메일','다음 단계'];
  const table=rows.map(row=>{
   if(bySource){
    const party=row.party;
    return `<tr><td><b>${esc(row.label)}</b></td><td>${esc(row.detail||'—')}</td>
     <td><span class="pd-chip ${party?'':'pd-warn'}">${esc(party?.name||(row.individual?'개별 정산':'미연결'))}</span></td>
     <td>${party?`<button class="btn" data-edit="${parties.indexOf(party)}">연결 수정</button>`:row.individual?'개인 마감 대상':!parties.length?`<a class="btn" href="${base}">거래처 등록</a>`:editable?`<button class="btn btn-primary" data-connect="${unlinked.indexOf(row)}">거래처 선택</button>`:'조회 전용'}</td></tr>`;
   }
   const members=connections(row),n=parties.indexOf(row);
   const title=`<td><button class="pd-name" data-edit="${n}">${esc(row.name)}</button><small>${entityLabel(row)}</small></td>`;
   const count=members.length?members.length+unit+' 연결':'미연결';
   if(linking)return `<tr>${title}<td><span class="pd-chip ${members.length?'':'pd-warn'}">${count}</span></td>
   <td>${esc(members.slice(0,4).map(x=>x.label+(row.owner===x.id?' (대표)':'')).join(', ')||'—')}${members.length>4?' 외 '+(members.length-4)+unit:''}</td>
   <td><div class="pd-actions"><button class="btn btn-primary" data-edit="${n}">${source} 선택</button>${canClose?`<a class="btn" href="${closing}?party=${encodeURIComponent(row.id)}">마감 조회</a>`:''}</div></td></tr>`;
   return `<tr>${title}<td>${esc(businessNumber(row.number)||'번호 미입력')}<small>${esc(row.representative||'')}</small></td>
    <td>${esc(row.contact||'담당자 미입력')}<small>${esc(row.phone||'')}</small></td><td>${esc(row.email||'미입력')}</td>
    <td><div class="pd-actions"><button type="button" class="btn" data-edit="${n}">${editable?'수정':'상세'}</button>
    <a class="btn pd-go" href="${base}?tab=link&amp;party=${encodeURIComponent(row.id)}">${members.length?count+' · 관리':source+' 연결'}</a></div></td></tr>`;
  }).join('');
  q('[data-results]').innerHTML=rows.length?`<div class="pd-scroll"><table><thead><tr>${head.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${table}</tbody></table></div>`:`<p class="pd-empty">${query?'검색 조건에 맞는 항목이 없습니다.':!parties.length?'먼저 '+label+'를 등록하세요.':mode==='available'?'미연결 대상이 없습니다.':'해당 항목이 없습니다.'}</p>`;
 }

 async function refresh(){
  if(busy)return;
  busy=true;q('[data-add]').disabled=q('[data-refresh]').disabled=true;
  q('[data-notice]').textContent='거래처와 연결 내역을 불러오고 있습니다…';q('[data-content]').hidden=true;
  try{
   const data=await workspaceRpc('mm_billing_directory',{p_kind:kind},{timeoutMs:15000});
   if(!root.isConnected)return;
   catalog=directory(data,sale);editable=data.editable;
   draw();q('[data-content]').hidden=false;q('[data-add]').disabled=!editable;q('[data-notice]').textContent='';
  }catch(e){q('[data-notice]').textContent='거래처 조회 실패 · '+e.message+' · 새로고침을 눌러주세요.';}
  finally{busy=false;q('[data-refresh]').disabled=false;}
 }
 q('[data-query]').oninput=draw;
 q('[data-refresh]').onclick=refresh;
 q('[data-add]').onclick=()=>{if(!linking)edit();};
 q('.pd-metrics').onclick=e=>{const b=e.target.closest('[data-mode]');if(b){mode=b.dataset.mode;q('[data-query]').value='';draw();}};
 q('[data-results]').onclick=e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  if(b.hasAttribute('data-edit'))return edit(catalog.parties[+b.dataset.edit]);
  if(!b.hasAttribute('data-connect'))return;
  const sourceItem=catalog.unlinked[+b.dataset.connect];
  openModal({title:'정산할 '+label+' 선택',sub:searchable(sourceItem.label,sourceItem.detail),
   body:`<select class="select" aria-label="등록할 거래처"><option value="">등록된 거래처를 선택하세요</option>${catalog.parties.map((p,i)=>`<option value="${i}">${esc(p.name)} · ${esc(businessNumber(p.number)||'번호 미입력')}</option>`).join('')}</select>`,
   foot:'<button class="btn" data-close>취소</button><button class="btn btn-primary" disabled data-next>연결 내용 확인</button>',
   onMount(el,close){el.querySelector('select').onchange=e=>{el.querySelector('[data-next]').disabled=!e.target.value;};el.querySelector('[data-next]').onclick=()=>{const i=el.querySelector('select').value;if(i==='')return;close();edit(catalog.parties[+i],sourceItem);};}});
 };

 function edit(p={sources:[]},initial){
  const {assigned,key,list}=catalog;
  const selected=new Set(p.sources);
  if(initial)selected.add(initial.id);
  let owner=p.owner||'',showSelected=false,saving=false;
  const field=(name,title,len,type='text',options='')=>`<label>${title}<input class="input" type="${type}" name="${name}" maxlength="${len}" value="${esc(p[name]||(name==='name'&&sale?initial?.label:'')||'')}" ${options}></label>`;
  const body=`<form id="pd-form" class="pd-editor" autocomplete="off">
   <fieldset ${editable?'':'disabled'}>
   <div ${linking?'hidden':''}><h4>사업자 정보</h4><div class="pd-fields">
   ${field('name','상호 (필수)',160,'text','required')}
   <label>사업자 구분<select class="select" name="entity"><option value="company">회사</option><option value="sole" ${p.entity==='sole'?'selected':''}>개인사업자</option></select></label>
   ${field('number','사업자등록번호',12,'text','inputmode="numeric" placeholder="000-00-00000"')}
   ${field('representative','대표자',100)}${field('address','사업장 주소',300)}
   </div><h4>정산 담당자</h4><div class="pd-fields pd-contact">
   ${field('contact','담당자명',100)}${field('phone','연락처',60,'tel')}${field('email','이메일',254,'email')}</div>
   </div><div ${linking?'':'hidden'}><h4>${source} 연결 <span data-count></span></h4>
   <p>${sale?'상호와 일치하는 배차 거래처는 자동 연결됩니다. 함께 청구할 다른 표기도 선택하세요.':'소속과 차량번호를 확인한 뒤 선택하세요. 여러 기사를 한 사업자로 정산할 수 있습니다.'}</p>
   <label data-owner hidden>대표 본인으로 운전하는 기사<select name="owner" class="select"></select></label>
   <div class="pd-bar"><input type="search" class="input" data-filter aria-label="연결 대상 검색" placeholder="${sale?'배차 거래처명 검색':'기사명 · 소속 · 차량번호 검색'}"><button type="button" class="btn" aria-pressed="false" data-selected>선택만 보기</button></div>
   <div class="pd-choices" data-list></div></div></fieldset>
   <p class="pd-error" role="alert"></p></form>`;
  openModal({title:linking?p.name+' · '+source+' 연결':label+(p.id?' 수정':' 등록'),sub:linking?'미마감 내역에만 반영합니다.':'사업자번호가 없는 항목은 보완 대상으로 표시됩니다.',size:'wide',body,
   foot:`<button class="btn" data-close>닫기</button>${editable?'<button type="submit" form="pd-form" class="btn btn-primary" data-save>저장</button>':''}`,
   canDismiss:()=>!saving,
   onMount(el,close){
    const form=el.querySelector('form'),get=s=>form.querySelector(s),f=form.elements;
    const box=get('[data-list]'),status=get('.pd-error'),toggle=get('[data-selected]');
    const belongs=x=>!x.party||x.party===p;
    const auto=x=>sale&&belongs(x)&&x.k===key(f.namedItem('name').value);
    const checked=x=>auto(x)||selected.has(x.id)||x.variants?.some(v=>selected.has(v))||
     (sale&&p.sources.some(v=>key(v)===x.k&&selected.has(v)));
    function choices(){
     if(!linking)return;
     const query=get('[data-filter]').value,active=list.filter(checked);
     get('[data-count]').textContent=active.length+unit;
     const sole=!sale&&f.entity.value==='sole';
     get('[data-owner]').hidden=!sole;
     if(linking&&(!sole||!active.some(x=>x.id===owner)))owner='';
     f.owner.innerHTML='<option value="">대표 미지정 · 모두 소속 기사</option>'+active.map(x=>`<option value="${esc(x.id)}">${esc(searchable(x.label,x.detail))}</option>`).join('');
     f.owner.value=owner;
     const shown=list.map((x,i)=>({x,i})).filter(({x})=>(!showSelected||checked(x))&&matchMany(searchable(x.label,x.detail),query));
     box.innerHTML=shown.map(({x,i})=>{
      const locked=!belongs(x)||auto(x)||x.individual&&!checked(x);
      const note=!belongs(x)?x.party.name+' 연결됨':auto(x)?'상호 일치':x.individual?'개별 정산':x.id===owner?'대표 본인':checked(x)?(sale?'연결':sole?'소속 기사':'회사 소속'):'';
      return `<label class="${checked(x)?'pd-chosen':''}"><input type="checkbox" value="${i}" ${locked?'disabled':''} ${checked(x)?'checked':''}>
       <span><b>${esc(x.label)}</b> ${esc(x.detail)}</span><small>${esc(note)}</small></label>`;
     }).join('')||'<p>해당하는 대상이 없습니다.</p>';
    }
    box.onchange=e=>{
     const anchor=e.target,x=list[+anchor.value];
     if(anchor.checked)selected.add(x.id);else for(const v of selected)if(key(v)===x.k)selected.delete(v);
     const top=box.scrollTop;
     choices();box.scrollTop=top;box.querySelector('input[value="'+anchor.value+'"]')?.focus({preventScroll:true});
    };
    get('[data-filter]').oninput=choices;
    get('[data-filter]').onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
    f.entity.onchange=choices;f.owner.onchange=()=>{owner=f.owner.value;choices();};
    if(sale)f.namedItem('name').oninput=choices;
    f.number.onblur=()=>{f.number.value=businessNumber(f.number.value.replace(/[\s-]/g,''));};
    toggle.onclick=()=>{showSelected=!showSelected;toggle.textContent=showSelected?'전체 보기':'선택만 보기';toggle.setAttribute('aria-pressed',String(showSelected));choices();};
    choices();
    form.onsubmit=async event=>{
     event.preventDefault();if(saving||!editable)return;
     const value=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
     value.number=value.number.replace(/[\s-]/g,'');
     value.owner=value.entity==='sole'?owner:'';
     if(!linking&&p.owner&&value.owner!==p.owner){status.textContent='거래처 연결에서 먼저 대표 본인 지정을 해제하세요.';return;}
     value.sources=[...selected];
     if(linking){for(const k of ['name','entity','number','representative','address','contact','phone','email'])value[k]=p[k]||'';}
     if(!canRegisterParty(value.name)){status.textContent='정산에 사용할 실제 상호를 입력하세요.';return;}
     if(value.number&&!/^\d{10}$/.test(value.number)){status.textContent='사업자등록번호를 숫자 10자리로 입력하세요.';return;}
     const names=[value.name,...value.sources];
     if(sale&&names.some(v=>assigned.has(key(v))&&assigned.get(key(v))!==p)){status.textContent='이미 다른 매출처에 연결된 이름입니다.';return;}
     const removed=list.filter(x=>x.party===p&&!checked(x));
     const added=list.filter(x=>x.party!==p&&checked(x));
     const changes=[p.owner&&p.owner!==value.owner?'대표 기사 변경':'',removed.length?'해제 '+removed.length+unit:'',added.length?'연결 '+added.length+unit:'',p.id&&p.number&&p.number!==value.number?'사업자번호 변경':''].filter(Boolean);
     const button=el.querySelector('[data-save]');
     saving=true;button.disabled=true;get('fieldset').disabled=true;
     try{
      if(changes.length&&!(await confirmBox(value.name+' · '+changes.join(' / ')+[...removed,...added].slice(0,5).map(x=>' · '+searchable(x.label,x.detail)).join('')+'. 미마감 운송의 정산 대상에 반영됩니다. 확정 마감과 기사 명부는 유지됩니다.',{title:source+' 연결 확인',ok:'확인 후 저장',danger:!!removed.length})))return;
      if(!el.isConnected||!root.isConnected)return;
      status.textContent='저장 중…';
      await workspaceRpc('mm_billing_party_save',{p_kind:kind,p_id:p.id||null,p_version:p.version||null,p_value:value},{timeoutMs:18000});
      close();if(!root.isConnected)return;
      toast(label+' 저장 완료','success');mode='all';q('[data-query]').value=value.name;await refresh();
     }catch(e){status.textContent=e.code==='read_timeout'?'응답이 지연됐습니다. 다시 저장하기 전에 목록을 새로고침해 결과를 확인하세요.':e.message;}
     finally{saving=false;button.disabled=false;get('fieldset').disabled=false;}
    };
   }
  });
 }
 await refresh();
 if(!catalog||!root.isConnected||!linking)return;
 const preset=catalog.parties.find(p=>p.id===params.get('party'));
 if(preset){mode='all';q('[data-query]').value=preset.name;draw();edit(preset);}
 else if(sale&&requested){q('[data-query]').value=orderCustomer(requested);draw();}
}
