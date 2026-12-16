import {icon} from './touch-controls.js';
const pages=[
 ['orders','내 배차·운행','truck'],['daily','일일 셀프점검','shield'],['port','항작업','scan'],['gwangmyeong','테슬라 출고장','scan'],
 ['notices','공지함','bell'],['tasks','내 할 일·결과','list'],['review','내 평가·사고','plan'],
 ['safety','장비 현황 조사','scan'],['reports','고장 신고','tool'],['photos','사진','camera'],
 ['credentials','내 서류·만료','list'],['registration','등록증 OCR','scan'],['freight','내 정산','money']
];
export function driverMenu(data,demo,page){
 const visible=pages.filter(([id])=>{
   if(!data)return id==='photos';
   if(id==='port'||id==='gwangmyeong')return !demo;
   if(id==='orders')return data.features?.[id]===true;
   return !['registration','credentials'].includes(id)||!demo;
 });
 const primary=visible.filter(([id])=>['orders','notices','gwangmyeong'].includes(id));
 if(!primary.length)primary.push(visible[0]);
 const more=visible.filter(entry=>!primary.includes(entry));
 const tile=([id,label,glyph])=>'<button type="button" class="menu-tile" data-page="'+id+'" '+(id==='gwangmyeong'?'hidden ':'')+''+(id==='notices'?'id="notice-nav"':id==='tasks'?'id="task-nav"':'')+' aria-current="'+((id===page||id==='notices'&&page==='plans')?'page':'false')+'"><span class="menu-icon">'+icon(glyph)+'</span><span class="menu-label">'+label+'</span></button>';
 return '<nav class="driver-menu" aria-label="기사 메뉴"><div class="quick-menu">'+primary.map(tile).join('')+(more.length?'<button type="button" class="menu-tile menu-switch" aria-expanded="false" aria-controls="more-pages"><span class="menu-icon">'+icon('menu')+'</span>전체 메뉴</button>':'')+'</div>'+(more.length?'<div class="more-menu" id="more-pages" hidden>'+more.map(tile).join('')+'</div>':'')+'</nav>';
}
export function bindMenu(root){
 const toggle=root.querySelector('.menu-switch'),panel=root.querySelector('#more-pages');
 if(!toggle)return;
 toggle.onclick=()=>{panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden));};
}
