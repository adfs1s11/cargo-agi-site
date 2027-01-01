import {driverMenu,bindMenu,pageTitle} from './touch-menu.js?v=20261211-gm-load';
import {noticeList} from './notice-model.js';


export function renderDriverShell(root,data,demo,page,esc,readOnly=false){
 root.innerHTML=`${demo?'<p class="notice">체험 화면 · 아래 자료는 가상 예시이며 제출·확인은 서버에 저장되지 않습니다.</p>':''}<p class="driver-identity"><strong>${esc(data?.name||'기사 앱')}</strong><span class="mm-current">› ${esc(pageTitle(page))}</span>${readOnly?'<span class="tag">읽기 전용</span>':''}</p>${driverMenu(data,demo,page)}<div id="week-attention" role="status"></div><div id="notice-attention"></div><div id="delivery-attention"></div><div id="credential-attention"></div><div id="content" data-screen="${esc(page)}"></div><p id="message" role="alert" class="error"></p><button id="exit" class="secondary">${data?'로그아웃':'처음으로'}</button>`;
 bindMenu(root);
 if(data&&!readOnly){
  const dock=document.createElement('nav');dock.className='mm-dock';dock.setAttribute('aria-label','정차 후 빠른 메뉴');
  for(const [id,label] of [['orders','오늘 운송'],['photos','사진'],['notices','공지'],['profile','내 정보']]){
   const original=root.querySelector('[data-page="'+id+'"]');
   if(!original&&id!=='profile')continue;
   const b=document.createElement('button');b.type='button';b.textContent=label;
   if(original?.getAttribute('aria-current')==='page')b.setAttribute('aria-current','page');
   b.onclick=()=>{
    if(id!=='profile'){if(id==='orders')original.dataset.today='';try{original.click();}finally{original.removeAttribute('data-today');}return;}
    const dialog=document.createElement('dialog');dialog.className='mm-profile';
    const heading=document.createElement('h2');heading.textContent=(data.name||'기사')+' · 내 정보';dialog.append(heading);
    const text=document.createElement('p');text.textContent=(data.vehicles||[]).map(v=>v.plateNo).filter(Boolean).join(' · ')||'연결된 차량번호 없음';dialog.append(text);
    for(const [name,title] of [['credentials','서류 촬영·갱신'],['review','내 평가·사고'],['credits','운행 리워드'],['freight','내 정산'],['exit','로그아웃'],['','닫기']]){
     const target=name==='exit'?root.querySelector('#exit'):root.querySelector('[data-page="'+name+'"]');
     if(name&&!target)continue;
     const option=document.createElement('button');option.type='button';option.textContent=title;
     option.onclick=()=>{dialog.close();target?.click();};dialog.append(option);
    }
    dialog.onclose=()=>dialog.remove();root.append(dialog);dialog.showModal();
   };
   dock.append(b);
  }
  const safe=document.createElement('small');safe.className='mm-stopped';safe.textContent='안전한 곳에 정차한 뒤 조작하세요.';
  root.querySelector('.driver-identity').after(safe);root.append(dock);
 }
}
export function paintNoticeIndicator(root,data,page,esc,onOpen){
 const unread=noticeList(data?.notices||[],{unread:true});
 const nav=root.querySelector('#notice-nav'),banner=root.querySelector('#notice-attention');
 if(nav)nav.querySelector('.menu-label').textContent='공지함'+(unread.length?' '+unread.length:'');
 if(!banner)return;
 banner.replaceChildren();
 if(!unread.length||page==='notices')return;
 const required=unread.filter(n=>n.important).length;
 banner.innerHTML=`<button type="button" id="notice-open" class="${required?'urgent':''}"><span>${required?'필독 '+required:'미확인 '+unread.length}건</span><strong>${esc(unread[0].title)}</strong><b aria-hidden="true">›</b></button>`;
 banner.firstChild.onclick=onOpen;
}
