// Whole-store write snapshots and read-only day views have separate lifecycles.
export const STARTUP_STORES=['settings','drivers','assignments'];
export const NORMAL_STORES=['settings','drivers','equipment','products','incidents','assignments','imports','dispatch','safety','historyImports','rates','settlements','closings','settlementImports','photos','meta'];
// Full writable snapshots are explicit. Date-bounded dispatch reads stay outside this map.
const routeRequirements = new Map();
register('delivery-schedule',[]);
function register(ids,stores){
 const list=Object.freeze([...stores]);
 for(const id of ids.split(' ')){
  if(routeRequirements.has(id))throw Error('Duplicate menu '+id);
  routeRequirements.set(id,list);
 }
}
register('division-results work-menu actual-review agent-app-admin lotte-board sale-parties purchase-parties ops-dashboard notice-monitor mail-flags partner-orders partner-accounts staff-accounts truck-accounts port-import port-export port-closing executive dispatch-advice',[]);
register('sale-closing settings commercial-trucks commercial-volvo admin crew-check customer-share monthly-history mobile fleet dashboard dispatch-reference destination-regions forwarding forwarding-orders forwarding-containers forwarding-settlement forwarding-advances kgm kgm-notify kgm-import kgm-resources',STARTUP_STORES);
register('schedule purchase-closing driver-safety load-efficiency',[...STARTUP_STORES,'equipment']);
register('driver-notices',[...STARTUP_STORES,'products']);
register('formation',['settings','drivers','equipment','assignments','products','closings','settlements','meta']);
register('safety',['settings','drivers','equipment','safety']);
register('vehicle-safety m/safety',['settings','drivers','equipment','safety','meta','products']);
register('safety-training',['settings','drivers','meta']);
const engineStores=['settings','drivers','equipment','incidents','assignments','dispatch','products','historyImports'];
register('engine',engineStores);
register('assign',[...engineStores,'closings','settlements','meta']);
register('evaluation',['settings','drivers','equipment','incidents','assignments','products','meta']);
register('products',['settings','products']);
register('drivers',['settings','drivers','equipment','incidents','assignments']);
register('sale-rates purchase-rates',['settings','rates','products']);
register('incidents',['settings','incidents']);
register('equipment',['settings','drivers','equipment','incidents']);
register('driver-app-admin',['settings','drivers','equipment','assignments']);
// Preserve legacy read/write requirements until each editor is audited.
register('board settlement profit m/driver m/agent m/customer',NORMAL_STORES);
export function routeStores(id){
 const stores=routeRequirements.get(id);
 if(!stores&&['localhost','127.0.0.1','[::1]'].includes(globalThis.location?.hostname))
  console.warn('메뉴별 저장소 등록 필요',id);
 return stores||STARTUP_STORES;
}
export function storesReady(snapshot,stores){
 return !!snapshot&&stores.every(s=>!snapshot.manifest.profile.stores.includes(s)||snapshot.loadedStores.includes(s));
}
export function mergeStoreSnapshots(current,incoming){
 const a=current.manifest,b=incoming.manifest;
 if(a.baseImportId!==b.baseImportId||a.revision!==b.revision||a.profile.id!==b.profile.id||a.profile.role!==b.profile.role||a.profile.accessRevision!==b.profile.accessRevision)throw Error('조회 중 자료가 변경되었습니다. 다시 조회하세요.');
 // Never accept an empty placeholder for a previously loaded store.
 const records={...current.records},versions={...current.versions};
 for(const store of incoming.loadedStores){records[store]=incoming.records[store];versions[store]=incoming.versions[store];}
 return {manifest:b,records,versions,loadedStores:[...new Set([...current.loadedStores,...incoming.loadedStores])]};
}
export async function readDashboardDay(api,manifest,date,progress=()=>{}){
 if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||!manifest.profile.stores.includes('dispatch'))throw Error('배차 조회 범위·권한을 확인하세요.');
 const rows=[],seen=new Set();let after='',pages=0;
 do{
  const page=await api.page({p_store:'dispatch',p_access_revision:manifest.profile.accessRevision,p_revision:manifest.revision,p_after:after,p_limit:2000,p_from:date,p_to:date});
  if(page.revision!==manifest.revision||page.role!==manifest.profile.role||!Array.isArray(page.rows)||page.rows.length>2000||++pages>1000)throw Error('배차 조회 기준이 변경됐습니다. 다시 조회하세요.');
  for(const r of page.rows){if(!r.key||seen.has(r.key)||r.value?.id!==r.key||r.value.date!==date)throw Error('배차 조회 자료 검증 실패');seen.add(r.key);rows.push(r.value);}
  if(page.next!==null&&(typeof page.next!=='string'||!page.rows.length||page.next!==page.rows.at(-1).key||page.next===after))throw Error('배차 조회 페이지 검증 실패');
  after=page.next;progress(rows.length,after===null);
 }while(after!==null);
 const head=await api.head();
 if(head.revision!==manifest.revision||head.baseImportId!==manifest.baseImportId||head.profile.id!==manifest.profile.id||head.profile.role!==manifest.profile.role||head.profile.accessRevision!==manifest.profile.accessRevision)throw Error('조회 중 원장이 변경됐습니다. 다시 조회하세요.');
 // These rows are only for rendering. They must not enter the writable cache.
 return rows;
}
