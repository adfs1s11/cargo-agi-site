import {directoryOrder} from '../../core/directory-sort.js';
import {matchMany} from '../../core/multi-search.js';
import {workspaceProfile,workspaceRpc,issuePartnerAccount} from '../../core/supabase-session.js';

import {driverIdentity,validDriverName} from '../../core/driver-master.js';

function button(label,action,primary=false){
  const b=document.createElement('button');
  b.type='button';b.className=primary?'btn btn-primary':'btn';b.textContent=label;b.onclick=action;
  return b;
}
function cell(row,text){
  const td=row.insertCell();td.textContent=text;return td;
}
function mobile(input){
  const number=input.value.replace(/[\s-]/g,'');
  if(!/^010\d{8}$/.test(number))throw Error('휴대폰 번호를 010으로 시작하는 11자리로 입력하세요.');
  return number;
}

const plateKey=value=>String(value||'').toUpperCase().replace(/[\s.·-]/g,'');
import {isHanka,partnerLabel} from '../../core/dispatch-metrics.js';
const companyKey=value=>isHanka(value)?'한국카캐리어':value.toUpperCase().replace(/\s/g,'');

function companyFleet(group){
  const drivers=group.drivers.filter(d=>validDriverName(d.name));
  const registered=new Map(),listed=new Map();
  for(const v of group.vehicles){
    const key=plateKey(v.plateNo);
    if(key)registered.set(key,(registered.get(key)||0)+1);
  }
  for(const d of drivers){
    const key=plateKey(d.vehicleNo);
    if(!key)continue;
    if(!listed.has(key))listed.set(key,[]);
    listed.get(key).push(d);
  }
  const vehicles=group.vehicles.map(v=>{
    const key=plateKey(v.plateNo);
    const linked=drivers.find(d=>d.id===v.driverId);
    return {...v,driver:linked?.name||v.driverName||listed.get(key)?.map(d=>d.name).join(', '),
      source:registered.get(key)>1?'번호 중복 확인':linked?.vehicleNo&&plateKey(linked.vehicleNo)!==key?'연결 확인':'차량 원장'};
  });
  for(const [key,rows] of listed){
    if(!registered.has(key))vehicles.push({plateNo:rows[0].vehicleNo,driver:rows.map(d=>d.name).join(', '),source:'기사 명부만'});
  }
  return {drivers:directoryOrder(drivers,d=>d.name,d=>d.vehicleNo),vehicles:directoryOrder(vehicles,v=>v.plateNo)};
}

function detailTable(area,company,rows,mode){
  const isDriver=mode==='drivers';
  const title=document.createElement('h3');
  title.textContent=company+' · '+(isDriver?'소속 기사 '+rows.length+'명':'차량 '+rows.length+'대');
  const search=document.createElement('input');
  search.type='search';search.className='input';search.placeholder='기사명 · 차량번호 검색';
  search.setAttribute('aria-label',search.placeholder);
  const head=document.createElement('div');head.className='row-between';head.append(title,search);
  const scroll=document.createElement('div');scroll.className='partner-fleet-scroll';
  const table=document.createElement('table');table.className='data';
  const header=table.createTHead().insertRow();
  const labels=isDriver?['기사명','연락처','차량번호','유형','상태']:['차량번호','기사명','차종','적재','상태','검사 만료','보험 만료','등록 기준'];
  for(const label of labels){
    const th=document.createElement('th');th.textContent=label;header.append(th);
  }
  const body=table.createTBody(),empty=document.createElement('p');
  function draw(){
    body.replaceChildren();
    const filter=search.value.trim();
    for(const r of rows){
      const name=isDriver?r.name:r.driver,plate=isDriver?r.vehicleNo:r.plateNo;
      if(filter&&!matchMany([name,plate].map(value=>plateKey(value)).join(' '), filter))continue;
      const tr=body.insertRow();
      const primary=cell(tr,'');
      const value=isDriver?name:plate;
      if(value){
        const link=document.createElement('a');link.className='link';
        link.href='#/'+(isDriver?'drivers':'equipment')+'?q='+encodeURIComponent(value);
        link.textContent=isDriver?driverIdentity(name,company).name:plate;
        if(!isDriver&&r.source==='기사 명부만')link.href='#/drivers?q='+encodeURIComponent(plate);
        primary.append(link);
      }else primary.textContent='미입력';
      if(isDriver){
        cell(tr,r.phone||'미입력');cell(tr,plate||'미입력');cell(tr,r.type||'—');
        cell(tr,r.status==='active'?'활동':'비활동');
      }else{
        cell(tr,name||'미배정');cell(tr,r.structure||r.type||r.model||'—');
        cell(tr,Number(r.capacity)>0?r.capacity+'대':'—');
        cell(tr,({active:'가동',maintenance:'정비',idle:'휴차',pending:'확인 필요'})[r.status]||'—');
        cell(tr,r.inspectionExpiry||'—');cell(tr,r.insuranceExpiry||'—');
        cell(tr,r.source);
      }
    }
    empty.hidden=body.rows.length>0;
    empty.textContent=rows.length?'검색 결과가 없습니다.':'이 업체명으로 등록된 자료가 없습니다.';
  }
  search.oninput=draw;scroll.append(table,empty);area.append(head,scroll);
  if(!isDriver){
    const note=document.createElement('p');note.className='small muted';
    note.textContent='기사 명부만 표시된 번호는 이 업체의 차량 원장에서 찾을 수 없습니다. 같은 번호는 한 번만 추가합니다.';
    area.append(note);
  }
  draw();
}

export default async function render(view){
  if(workspaceProfile()?.role!=='admin'){view.textContent='직원 관리자 계정으로 로그인하세요.';return;}
  view.innerHTML=`<section class="card card-pad partner-admin"><div class="row-between"><h2>협력사 계정 관리</h2>
    <a class="btn" href="./partner/" target="_blank" rel="noopener">협력사 로그인 화면 ↗</a></div>
    <div class="row"><button class="btn btn-primary" data-add-company disabled>협력사 추가</button>
    <button class="btn" data-new disabled>담당자 등록</button>
    <button class="btn" data-refresh>새로고침</button><a class="btn" href="#/partner-orders">협력사 오더</a></div>
    <form data-company hidden><div class="row">
    <label>협력사명 <input class="input" name="partner" maxlength="60" list="affiliations" required autocomplete="off" placeholder="기존 소속 선택 또는 직접 입력"></label>
    <datalist id="affiliations"></datalist>
    <button class="btn btn-primary">협력사 저장</button><button class="btn" type="button" data-close-company>취소</button>
    </div><p class="small muted">기사·차량에 등록한 소속명과 동일하게 입력하세요. 저장하면 오더 전달과 담당자 등록에서 선택할 수 있습니다.</p></form>
    <form data-create hidden><h3>새 담당자 등록</h3><div class="row">
    <label>협력사 <select class="select" name="company" required></select></label>
    <label>설정·복구 이메일 <input class="input" type="email" name="email" maxlength="254" required autocomplete="off"></label>
    <label>로그인·문자 인증 휴대폰 <input class="input" type="tel" name="phone" required></label>
    <button class="btn btn-primary">등록 링크 발급</button><button type="button" class="btn" data-cancel>취소</button></div></form>
    <p role="status" data-status></p><div data-link></div>
    <div class="scroll-x"><table class="data"><thead><tr><th>협력사</th><th>기사 · 차량 조회</th><th>설정·복구 이메일</th><th>로그인·문자 인증 휴대폰</th><th>상태</th><th>계정 관리</th></tr></thead><tbody></tbody></table></div>
    <p>담당자는 처음 받은 등록 링크에서 비밀번호를 설정합니다. 등록된 휴대폰 번호와 비밀번호를 입력한 후 문자 인증을 진행합니다.</p>
    </section>`;
  const find=s=>view.querySelector(s),body=find('tbody'),create=find('[data-create]'),status=find('[data-status]'),linkBox=find('[data-link]'),add=find('[data-new]'),refresh=find('[data-refresh]');
  const companyForm=find('[data-company]'),newCompany=find('[data-add-company]');
  let editing=null,busy=false,companies=[],accounts=[],fleet=new Map(),expanded=null;
  function hideCompany(){companyForm.reset();companyForm.hidden=true;}
  function closeFleet(){
    if(!expanded)return;
    expanded.trigger.setAttribute('aria-expanded','false');
    expanded.row.remove();expanded=null;
  }
  function toggleFleet(parent,trigger,name,mode){
    if(busy)return;
    const collapse=expanded?.trigger===trigger;
    closeFleet();
    if(collapse)return;
    const row=body.insertRow(parent.sectionRowIndex+1),area=row.insertCell();
    area.colSpan=6;area.className='partner-detail';
    detailTable(area,name,fleet.get(name)[mode],mode);
    trigger.setAttribute('aria-expanded','true');
    expanded={row,trigger};
  }
  function companyRow(name){
    const tr=body.insertRow();cell(tr,partnerLabel(name)).className='t-title';
    const actions=cell(tr,''),group=fleet.get(name);
    if(!group){actions.textContent='새로고침 필요';return tr;}
    for(const [mode,label] of [['drivers','기사 '+group.drivers.length+'명'],['vehicles','차량 '+group.vehicles.length+'대']]){
      const trigger=button(label,()=>toggleFleet(tr,trigger,name,mode));
      trigger.className='btn btn-sm partner-count';trigger.setAttribute('aria-expanded','false');
      trigger.setAttribute('aria-label',name+' '+label);actions.append(trigger);
    }
    return tr;
  }
  function closeEditor(){editing?.remove();editing=null;}
  function hideCreate(){create.reset();create.hidden=true;}
  async function reload(){
    const [names,rows,info]=await Promise.all([workspaceRpc('mm_partner_companies'),workspaceRpc('mm_partner_directory'),
      workspaceRpc('mm_partner_admin_fleet',{}, {timeoutMs:12000}).catch(()=>null)]);
    if(!body.isConnected)return;
    companies=directoryOrder(names);accounts=directoryOrder(rows,a=>a.email);
    fleet=new Map((info?.companies||[]).map(group=>[group.name,companyFleet(group)]));
    find('#affiliations').replaceChildren(...directoryOrder(info?.suggestions||[]).map(n=>new Option(n,n)));
    if(!info)status.textContent+=' 기사·차량 조회가 지연됩니다. 새로고침해 주세요.';
    create.elements.company.replaceChildren(new Option('업체 선택',''),...companies.map(n=>new Option(partnerLabel(n),n)));
    paint();
  }
  async function run(task){
    if(busy)return;busy=true;
    find('section').setAttribute('aria-busy','true');newCompany.disabled=refresh.disabled=add.disabled=true;
    try{await task();}catch(e){status.textContent=e.message||'요청을 처리하지 못했습니다.';}
    finally{busy=false;newCompany.disabled=refresh.disabled=false;add.disabled=!companies.length;view.querySelector('section')?.removeAttribute('aria-busy');}
  }
  function paint(){
    closeEditor();closeFleet();body.replaceChildren();
    for(const name of companies){
      const rows=accounts.filter(a=>a.partner===name);
      if(!rows.length){
        const tr=companyRow(name);cell(tr,'—');cell(tr,'—');cell(tr,'미등록');
        cell(tr,'').append(button('아이디 등록',()=>openCreate(name)));continue;
      }
      for(const a of rows){
        const tr=companyRow(name);cell(tr,a.email);
        cell(tr,a.phone?'010-••••-'+a.phone.slice(-4):'번호 등록 필요');
        cell(tr,!a.active?'중지':a.pending?'첫 비밀번호 설정 대기':!a.phone?'문자 인증 대기':'사용 중');
        const actions=cell(tr,'');
        actions.append(button(a.phone?'휴대폰 수정':'휴대폰 등록',()=>edit(tr,a,'phone'),!a.phone));
        if(a.active&&!a.pending)actions.append(button('비밀번호 변경',()=>edit(tr,a,'password')));
        if(a.active&&a.pending)actions.append(button('등록 링크 재발급',()=>openCreate(name,a)));
        for(const task of a.active?['중지']:['재개','삭제']){
          actions.append(button(task,()=>run(async()=>{
            if(!confirm(name+' · '+a.email+' 계정을 '+task+'할까요?'))return;
            if(task==='삭제')await workspaceRpc('mm_partner_admin_delete',{p_id:a.id,p_company:name,p_email:a.email});
            else await workspaceRpc('mm_partner_account',{p_partner:name,p_email:a.email,p_remove:task==='중지'});
            linkBox.replaceChildren();status.textContent=task+'했습니다.';await reload();
          })));
        }
      }
    }
  }
  function openCreate(name='',account=null){
    if(busy)return;closeEditor();hideCompany();hideCreate();linkBox.replaceChildren();create.hidden=false;
    create.elements.company.value=name;create.elements.email.value=account?.email||'';
    create.elements.phone.value=account?.phone||'';create.elements.email.focus();
  }
  function edit(row,a,type){
    if(busy)return;hideCompany();hideCreate();closeEditor();linkBox.replaceChildren();status.textContent='';
    editing=body.insertRow(row.sectionRowIndex+1);const area=editing.insertCell();area.colSpan=6;
    const form=document.createElement('form');form.className='row';area.append(form);
    const phone=type==='phone';
    form.innerHTML=phone?`<label>인증 휴대폰 <input class="input" type="tel" name="value" required></label>`:
      `<label>새 비밀번호 <input class="input" type="password" autocomplete="new-password" name="value" minlength="12" maxlength="72" required></label>
       <label>새 비밀번호 확인 <input class="input" type="password" autocomplete="new-password" name="repeat" required></label>`;
    const save=document.createElement('button');save.className='btn btn-primary';save.textContent='저장';
    form.append(save,button('취소',()=>{if(!busy)closeEditor();}));
    const input=form.elements.namedItem('value');if(phone)input.value=a.phone||'';input.focus();
    form.onsubmit=e=>{e.preventDefault();run(async()=>{
      if(phone)await workspaceRpc('mm_partner_mobile',{p_id:a.id,p_company:a.partner,p_email:a.email,p_phone:mobile(input),p_previous:a.phone});
      else{
        if(input.value!==form.elements.repeat.value)throw Error('두 비밀번호가 일치하지 않습니다.');
        await issuePartnerAccount({action:'changePassword',id:a.id,partner:a.partner,email:a.email,newPassword:input.value});
      }
      form.reset();closeEditor();status.textContent=a.partner+' · '+(phone?'인증 휴대폰을 저장했습니다.':'비밀번호를 변경했습니다. 다음 로그인부터 적용됩니다.');await reload();
    });};
  }
  newCompany.onclick=()=>{
    hideCreate();closeEditor();closeFleet();linkBox.replaceChildren();status.textContent='';
    companyForm.hidden=false;companyForm.elements.partner.focus();
  };
  find('[data-close-company]').onclick=()=>{if(!busy)hideCompany();};
  companyForm.onsubmit=e=>{e.preventDefault();run(async()=>{
    const name=companyForm.elements.partner.value.trim();
    if(!name)throw Error('협력사명을 입력하세요.');
    if(companies.some(n=>companyKey(n)===companyKey(name)))throw Error('이미 등록된 협력사입니다.');
    const suggested=Array.from(find('#affiliations').options).filter(o=>companyKey(o.value)===companyKey(name));
    if(suggested.length&&!suggested.some(o=>o.value.toUpperCase()===name.toUpperCase()))
      throw Error('기존 소속명과 띄어쓰기를 맞춰 주세요. '+suggested.map(o=>o.value).join(' · '));
    const saved=await workspaceRpc('mm_partner_create_company',{p_name:name});
    hideCompany();status.textContent=saved+' 추가 완료';
    await reload();
    Array.from(body.rows).find(row=>row.cells[0].textContent===saved)?.scrollIntoView({block:'nearest'});
  });};
  add.onclick=()=>openCreate();find('[data-cancel]').onclick=()=>{if(!busy)hideCreate();};
  create.onsubmit=e=>{e.preventDefault();run(async()=>{
    const {company,email,phone}=create.elements;
    const result=await issuePartnerAccount({partner:company.value,email:email.value.trim(),phone:mobile(phone)});
    if(!result?.setupLink)throw Error('등록 링크를 확인하지 못했습니다.');
    hideCreate();linkBox.replaceChildren();status.textContent='발급했습니다. 아래 일회용 링크를 해당 담당자에게 개별 전달하세요.';
    const link=document.createElement('input');link.className='input';link.readOnly=true;link.value=result.setupLink;link.setAttribute('aria-label','일회용 등록 링크');link.onclick=()=>link.select();
    linkBox.append(link,button('링크 닫기',()=>linkBox.replaceChildren()));await reload();
  });};
  refresh.onclick=()=>run(async()=>{status.textContent='';linkBox.replaceChildren();await reload();});
  await run(reload);
}
