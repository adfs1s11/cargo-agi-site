// Whole-store write snapshots and read-only day views have separate lifecycles.
export const STARTUP_STORES=['settings','drivers','assignments'];
export const NORMAL_STORES=['settings','drivers','equipment','products','incidents','assignments','imports','dispatch','safety','historyImports','rates','settlements','closings','settlementImports','photos','meta'];
export function routeStores(id){
 if(id==='actual-review'||id==='agent-app-admin')return [];
 if(id==='lotte-board')return [];
 if(['sale-parties','purchase-parties','ops-dashboard','notice-monitor','mail-flags','partner-orders','partner-accounts','staff-accounts','truck-accounts'].includes(id))return [];
 if(['port-import','port-export','port-closing'].includes(id))return [];
 if(id==='executive'||id==='dispatch-advice')return [];
 if(id==='sale-closing')return STARTUP_STORES;
 if(id==='purchase-closing')return [...STARTUP_STORES,'equipment'];
 if(['settings','commercial-trucks','commercial-volvo','admin'].includes(id))return STARTUP_STORES;
 if(id==='driver-safety')return [...STARTUP_STORES,'equipment'];
 if(id==='crew-check'||id==='customer-share')return STARTUP_STORES;
 if(id==='load-efficiency')return [...STARTUP_STORES,'equipment'];
 if(id==='driver-notices')return [...STARTUP_STORES,'products'];
 if(id==='formation')return ['settings','drivers','equipment','assignments','products','closings','settlements','meta'];
 if(id==='safety')return ['settings','drivers','equipment','safety'];
 if(['vehicle-safety','m/safety'].includes(id))return ['settings','drivers','equipment','safety','meta','products'];
 if(id==='safety-training')return ['settings','drivers','meta'];
 if(id==='engine')return ['settings','drivers','equipment','incidents','assignments','dispatch','products','historyImports'];
 if(id==='monthly-history')return STARTUP_STORES;
 if(id==='evaluation')return ['settings','drivers','equipment','incidents','assignments','products','meta'];
 if(id==='assign')return ['settings','drivers','equipment','incidents','assignments','dispatch','products','historyImports','closings','settlements','meta'];
 if(id==='products')return ['settings','products'];
 if(id==='drivers')return ['settings','drivers','equipment','incidents','assignments'];
 if(id==='sale-rates'||id==='purchase-rates')return ['settings','rates','products'];
 if(id==='incidents')return ['settings','incidents'];
 if(id==='equipment')return ['settings','drivers','equipment','incidents'];
 if(id==='driver-app-admin')return ['settings','drivers','equipment','assignments'];
 if(id==='mobile'||id==='fleet'||id==='dashboard'||id==='dispatch-reference'||id==='destination-regions'||id.startsWith('forwarding')||id.startsWith('kgm'))return STARTUP_STORES;
 // Until a legacy editor has an audited dependency list, load its complete stores.
 return ['engine','assign','evaluation'].includes(id)?[...NORMAL_STORES,'transportHistory']:NORMAL_STORES;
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
