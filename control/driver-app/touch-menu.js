import {icon} from './touch-controls.js';
const pages=[
 ['orders','내 배차·운행','truck'],['daily','안전점검','shield'],['port','항작업','scan'],['gwangmyeong','테슬라 출고장','scan'],
 ['notices','공지함','bell'],['tips','정보 게시판','plan'],['tasks','내 할 일·결과','list'],['review','내 평가·사고','plan'],
 ['credits','운행 리워드','money'],['learning','교육·자격 증빙','shield'],
 ['safety','장비 현황 조사','scan'],['reports','고장 신고','tool'],['photos','워터마크 사진','camera'],
 ['vehiclePhotos','차량·안전 사진','camera'],['credentials','서류 촬영·갱신','list'],['registration','등록증 OCR','scan'],['freight','내 정산','money']
];
export const pageTitle=id=>id==='plans'?'안전작업계획서':pages.find(p=>p[0]===id)?.[1]||'기사 앱';
export function driverMenu(data,demo,page){
 const visible=pages.filter(([id])=>{
   if(!data)return id==='photos';
   if(id==='port'||id==='gwangmyeong')return !demo;
   if(id==='orders')return data.features?.[id]===true;
   return !['registration','credentials'].includes(id)||!demo;
 });
 const primary=visible.filter(([id])=>['orders','daily','notices'].includes(id));
 const shortcuts=visible.filter(([id])=>['gwangmyeong','vehiclePhotos','credentials'].includes(id));
 if(!primary.length)primary.push(visible[0]);
 const more=visible.filter(entry=>!primary.includes(entry)&&!shortcuts.includes(entry));
 const tile=([id,label,glyph])=>'<button type="button" class="menu-tile" data-page="'+id+'" '+(id==='gwangmyeong'?'hidden ':'')+''+(id==='notices'?'id="notice-nav"':id==='tasks'?'id="task-nav"':'')+' aria-current="'+((id===page||id==='notices'&&page==='plans')?'page':'false')+'"><span class="menu-icon">'+icon(glyph)+'</span><span class="menu-label">'+label+'</span></button>';
 const groups=[['운행·차량',['port','safety','reports','photos']],['업무·서류',['tasks','tips','learning','registration']],['평가·정산',['review','credits','freight']]];
 const other=more.map(([id])=>id).filter(id=>!groups.some(([,ids])=>ids.includes(id)));
 if(other.length)groups.push(['기타',other]);
 const panel=groups.map(([title,ids])=>{
   const items=ids.map(id=>more.find(entry=>entry[0]===id)).filter(Boolean);
   return items.length?'<div class="driver-group"><strong>'+title+'</strong><div>'+items.map(tile).join('')+'</div></div>':'';
 }).join('');
 return '<nav class="driver-menu" aria-label="기사 메뉴"><div class="quick-menu">'+primary.map(tile).join('')+(more.length?'<button type="button" class="menu-tile menu-switch" aria-expanded="false" aria-controls="more-pages"><span class="menu-icon">'+icon('menu')+'</span>전체 메뉴</button>':'')+'</div>'+
 (shortcuts.length?'<div class="driver-shortcuts">'+shortcuts.map(tile).join('')+'</div>':'')+
 (more.length?'<div class="more-menu" id="more-pages" hidden>'+panel+'</div>':'')+'</nav>';
}
export function bindMenu(root){
 const daily=root.querySelector('[data-page=daily]');
 if(daily)daily.title='작업 전 일일 셀프점검';
 const toggle=root.querySelector('.menu-switch'),panel=root.querySelector('#more-pages');
 if(!toggle)return;
 toggle.onclick=()=>{panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden));};
}
