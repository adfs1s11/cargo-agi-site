// UI visibility is convenience only. Database/Edge permissions are authoritative.
export const operationsRole=r=>r==='dispatch'||r==='safety';
export const operationPages=Object.freeze('dashboard mail-flags dispatch-reference delivery-schedule board formation partner-orders lotte-board port-import monthly-history load-efficiency commercial-trucks commercial-volvo kgm-import kgm-resources kgm kgm-notify port-export forwarding forwarding-orders forwarding-containers drivers schedule evaluation equipment fleet products destination-regions customer-share notice-monitor driver-notices dispatch-advice agent-app-admin driver-app-admin mobile safety vehicle-safety driver-safety safety-training incidents assign engine m/safety m/dispatch m/agent'.split(' '));
const pages={
 kgm_closing:['kgm'],
 field_inspector:['m/agent'],
 forwarding:['forwarding','forwarding-orders','forwarding-containers','forwarding-settlement','forwarding-advances'],
 finance:['sale-parties','purchase-parties','dashboard','settlement','sale-rates','purchase-rates'],
 executive_dashboard:['executive'],
 executive:['executive','dashboard','destination-regions'],
 dispatch:['dashboard'],
 safety:['dashboard'],
 settlement:['sale-parties','mail-flags','purchase-parties','port-import','port-export','port-closing','sale-closing','purchase-closing','dashboard','destination-regions','board','settlement','sale-rates','purchase-rates','drivers','products'],
};
export const knownRole=role=>role==='admin'||Object.hasOwn(pages,role);
let forwardingMode=null;
export function setForwardingMode(mode){forwardingMode=['admin','operations','settlement','read'].includes(mode)?mode:null;}
function roleAllowsPage(role,page){if(!knownRole(role))return false;if(operationsRole(role)&&pages.forwarding.includes(page))return operationPages.includes(page);if(role==='kgm_closing')return page==='kgm';if(role==='field_inspector')return page==='m/agent';if(role==='executive_dashboard')return page==='executive';if(page==='work-menu')return role!=='forwarding'||!!forwardingMode;if(page==='fleet')return ['admin','dispatch','safety','settlement'].includes(role)||role==='forwarding'&&!!forwardingMode;if(page==='kgm-notify')return ['admin','dispatch'].includes(role);if(['kgm','kgm-import','kgm-resources'].includes(page))return role==='admin'||role==='dispatch'||(role==='settlement'&&page!=='kgm-import');if(pages.forwarding.includes(page))return role==='admin'||(!!forwardingMode&&(forwardingMode!=='read'||!['forwarding-orders','forwarding-containers'].includes(page)));  return role==='admin'||!!pages[role]?.includes(page);}
// Additional menus have their own server-checked projections, never a second staff role.
const available=new Set('dashboard mail-flags dispatch-reference board formation partner-orders lotte-board port-import monthly-history load-efficiency commercial-trucks commercial-volvo kgm-import kgm-resources kgm kgm-notify port-export forwarding forwarding-orders forwarding-containers forwarding-advances forwarding-settlement drivers schedule evaluation equipment fleet products destination-regions customer-share driver-notices dispatch-advice agent-app-admin driver-app-admin mobile safety vehicle-safety driver-safety incidents sale-parties purchase-parties sale-rates purchase-rates actual-review sale-closing purchase-closing port-closing settlement'.split(' '));
let grants=new Set(),individual=false,editBoard=false;
export const additionalMenu=id=>grants.has(id);
export const canEditBoard=role=>canOpenPage(role,'board')&&(role==='admin'||(role===menuOwner&&individual?editBoard:operationsRole(role)));
export function delegatedView(role,id,params){
 if(id==='board')return (role===menuOwner&&additionalMenu(id)&&['forwarding','executive'].includes(role))||params.get('view')==='edit-orders'&&canEditBoard(role)&&role!=='admin';
 return id!=='mobile'&&role===menuOwner&&additionalMenu(id);
}
let financeOwner=false,menuOwner=null, blockedMenus=new Set();
export function setStaffMenuProfile(profile){
 menuOwner=profile?.role||null;
 individual=typeof profile?.boardEdit==='boolean';
 editBoard=profile?.boardEdit===true&&menuOwner!=='executive';
 grants=new Set(individual&&['dispatch','safety','settlement','finance','forwarding','executive'].includes(menuOwner)&&Array.isArray(profile.extraMenus)?profile.extraMenus.filter(id=>available.has(id)&&!(operationsRole(menuOwner)&&operationPages.includes(id))):[]);
 financeOwner=profile?.role==='admin'&&profile.financeOwner===true;
 blockedMenus=new Set(Array.isArray(profile?.blockedMenus)?profile.blockedMenus:[]);
}
function restricted(role,page){
 if(role!==menuOwner||!blockedMenus.size||['admin','field_inspector','executive_dashboard'].includes(role)||page==='work-menu')return false;
 const main=['assign','engine'].includes(page)?'formation':page?.startsWith('m/')?'mobile':page;
 return blockedMenus.has(main)||(!individual&&main==='mail-flags'&&blockedMenus.has(role==='settlement'?'sale-closing':'dispatch-reference'));
}
export function canOpenPage(role,page){
 if(operationsRole(role)){
  if(restricted(role,page))return false;
  if(role===menuOwner&&grants.has(page))return true;
  if(page==='delivery-schedule'||page==='lotte-board')return !restricted(role,'board');
  if(page==='agent-app-admin')return !restricted(role,'mobile');
  return operationPages.includes(page)||page==='work-menu';
 }
 if(page==='delivery-schedule')return ['admin','dispatch'].includes(role)&&!restricted(role,page)&&canOpenPage(role,'board');
 if(role===menuOwner&&individual){
  if(restricted(role,page))return false;
  if(grants.has(page))return true;
  if(page==='division-results')return role==='executive'||role==='admin'&&financeOwner;
  if(['lotte-board','agent-app-admin'].includes(page))return ['admin','dispatch'].includes(role);
  if(page==='actual-review')return ['admin','dispatch','settlement'].includes(role);
 }
 if(page==='division-results')return canOpenPage(role,'profit')&&!restricted(role,page);
 if(page==='profit')return (role==='executive'||role==='admin'&&financeOwner)&&!restricted(role,page);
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
 return canOpenPage(role,home)?home:'work-menu';
}
export function cacheScope(profile,nonce){
 if(!profile?.id||!knownRole(profile.role)||!profile.accessRevision||!nonce)throw Error('계정별 저장소 식별 정보가 없습니다.');
 return 'mmtc-supabase-'+encodeURIComponent([profile.id,profile.role,profile.accessRevision,nonce].join('|'));
}
