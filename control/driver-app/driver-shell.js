import {driverMenu,bindMenu,pageTitle} from './touch-menu.js?v=20261211-gm-load';
import {noticeList} from './notice-model.js';


export function renderDriverShell(root,data,demo,page,esc,readOnly=false){
 root.innerHTML=`${demo?'<p class="notice">체험 화면 · 아래 자료는 가상 예시이며 제출·확인은 서버에 저장되지 않습니다.</p>':''}<p class="driver-identity"><strong>${esc(data?.name||'기사 앱')}</strong><span class="mm-current">› ${esc(pageTitle(page))}</span>${readOnly?'<span class="tag">읽기 전용</span>':''}</p>${driverMenu(data,demo,page)}<div id="week-attention" role="status"></div><div id="notice-attention"></div><div id="delivery-attention"></div><div id="credential-attention"></div><div id="content" data-screen="${esc(page)}"></div><p id="message" role="alert" class="error"></p><button id="exit" class="secondary">${data?'로그아웃':'처음으로'}</button>`;
 bindMenu(root);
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
