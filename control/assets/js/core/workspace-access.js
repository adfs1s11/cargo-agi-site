// UI visibility is convenience only. Database/Edge permissions are authoritative.
const pages={
 kgm_closing:['kgm'],
 field_inspector:['m/agent'],
 forwarding:['forwarding','forwarding-orders','forwarding-containers','forwarding-settlement','forwarding-advances'],
 finance:['sale-parties','purchase-parties','dashboard','settlement','sale-rates','purchase-rates'],
 executive_dashboard:['executive'],
 executive:['executive','dashboard','destination-regions'],
 dispatch:['safety','vehicle-safety','incidents','partner-orders','mail-flags','dispatch-advice','port-import','port-export','dispatch-reference','monthly-history','load-efficiency','dashboard','destination-regions','driver-notices','driver-app-admin','board','schedule','formation','assign','engine','drivers','equipment','products','evaluation','customer-share','commercial-trucks','commercial-volvo','mobile','m/dispatch','m/agent'],
 safety:['equipment','destination-regions','driver-notices','driver-app-admin','vehicle-safety','driver-safety','drivers','safety','incidents','mobile','m/safety'],
 settlement:['sale-parties','mail-flags','purchase-parties','port-import','port-export','port-closing','sale-closing','purchase-closing','dashboard','destination-regions','board','settlement','sale-rates','purchase-rates','drivers','products'],
};
export const knownRole=role=>role==='admin'||Object.hasOwn(pages,role);
let forwardingMode=null;
export function setForwardingMode(mode){forwardingMode=['admin','operations','settlement','read'].includes(mode)?mode:null;}
function roleAllowsPage(role,page){if(!knownRole(role))return false;if(role==='kgm_closing')return page==='kgm';if(role==='field_inspector')return page==='m/agent';if(role==='executive_dashboard')return page==='executive';if(page==='work-menu')return role!=='forwarding'||!!forwardingMode;if(page==='fleet')return ['admin','dispatch','safety','settlement'].includes(role)||role==='forwarding'&&!!forwardingMode;if(page==='kgm-notify')return ['admin','dispatch'].includes(role);if(['kgm','kgm-import','kgm-resources'].includes(page))return role==='admin'||role==='dispatch'||(role==='settlement'&&page!=='kgm-import');if(pages.forwarding.includes(page))return role==='admin'||(!!forwardingMode&&(forwardingMode!=='read'||!['forwarding-orders','forwarding-containers'].includes(page)));  return role==='admin'||!!pages[role]?.includes(page);}
// Restrictions can only subtract from the current staff role.
let menuOwner=null, blockedMenus=new Set();
export function setStaffMenuProfile(profile){
 menuOwner=profile?.role||null;
 blockedMenus=new Set(Array.isArray(profile?.blockedMenus)?profile.blockedMenus:[]);
}
function restricted(role,page){
 if(role!==menuOwner||!blockedMenus.size||['admin','field_inspector','executive_dashboard'].includes(role)||page==='work-menu')return false;
 const main=['assign','engine'].includes(page)?'formation':page?.startsWith('m/')?'mobile':page;
 return blockedMenus.has(main)||(main==='mail-flags'&&blockedMenus.has(role==='settlement'?'sale-closing':'dispatch-reference'));
}
export function canOpenPage(role,page){
 if(page==='division-results')return canOpenPage(role,'profit')&&!restricted(role,page);
 if(page==='profit')return ['admin','settlement'].includes(role)&&!restricted(role,page)&&['settlement','sale-closing','purchase-closing','sale-rates','purchase-rates'].every(id=>canOpenPage(role,id));
 if(page==='actual-review')return !restricted(role,page)&&(
   ['admin','dispatch'].includes(role)&&canOpenPage(role,'board')||
   role==='settlement'&&(canOpenPage(role,'sale-closing')||canOpenPage(role,'purchase-closing')));
 if(page==='agent-app-admin')return ['admin','dispatch'].includes(role)&&!restricted(role,'mobile')&&!restricted(role,page);
 if(page==='lotte-board')return ['admin','dispatch'].includes(role)&&!restricted(role,'board')&&!restricted(role,page);
 return roleAllowsPage(role,page)&&!restricted(role,page);
}
export function firstPage(role){
 if(canOpenPage(role,'dashboard'))return 'dashboard';
 if(restricted(role,'dashboard'))return 'work-menu';
 const home=pages[role]?.[0]||'dashboard';
 return restricted(role,home)?'work-menu':home;
}
export function cacheScope(profile,nonce){
 if(!profile?.id||!knownRole(profile.role)||!profile.accessRevision||!nonce)throw Error('계정별 저장소 식별 정보가 없습니다.');
 return 'mmtc-supabase-'+encodeURIComponent([profile.id,profile.role,profile.accessRevision,nonce].join('|'));
}
