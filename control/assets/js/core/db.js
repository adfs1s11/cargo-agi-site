/* IndexedDB wrapper — M&M 통합 운송 관제 */
let DB_NAME = 'mm-transport-control';
const DB_VERSION = 4;

export const STORES = {
  transportHistory: {keyPath:'id',indexes:[['date','date']]},
  historyImports: {keyPath:'id',indexes:[]},
  rates: { keyPath: 'id', indexes: [['side', 'side']] },
  settlements: { keyPath: 'id', indexes: [['date', 'date']] },
  closings: { keyPath: 'id', indexes: [['month', 'month']] },
  settlementImports: { keyPath: 'id', indexes: [] },
  dispatch: { keyPath: 'id', indexes: [['date', 'date'], ['driver', 'driver'], ['vin', 'vin'], ['status', 'status'], ['sourceFile', 'sourceFile']] },
  drivers: { keyPath: 'id', indexes: [['name', 'name'], ['status', 'status']] },
  equipment: { keyPath: 'id', indexes: [['plateNo', 'plateNo'], ['driverId', 'driverId']] },
  products: { keyPath: 'id', indexes: [['brand', 'brand']] },
  incidents: { keyPath: 'id', indexes: [['date', 'date'], ['driverName', 'driverName'], ['status', 'status']] },
  assignments: { keyPath: 'id', indexes: [['date', 'date'], ['status', 'status']] },
  safety: { keyPath: 'id', indexes: [['plateNo', 'plateNo'], ['company', 'company'], ['operating', 'operating']] },
  imports: { keyPath: 'id', indexes: [['importedAt', 'importedAt']] },
  photos: { keyPath: 'id', indexes: [['incidentId', 'incidentId'], ['createdAt', 'createdAt']] },
  settings: { keyPath: 'key' },
  meta: { keyPath: 'key' },
};

const writeListeners=new Set(),quietTransactions=new WeakSet();
export const onWrite=fn=>{writeListeners.add(fn);return ()=>writeListeners.delete(fn);};
export function quietTransaction(database,names,mode){const transaction=database.transaction(names,mode);quietTransactions.add(transaction);return transaction;}
function observeDatabase(database) {
  return new Proxy(database, {
    get(target, key) {
      if (key !== 'transaction') {
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return (...args) => {
        const transaction = target.transaction(...args);
        if (transaction.mode === 'readwrite') {
          activeWrites++;
          transaction.addEventListener('abort', () => { activeWrites--; });
          transaction.addEventListener('complete', () => {
            activeWrites--;
            if (!quietTransactions.has(transaction)) {
              for (const listener of writeListeners) listener([...transaction.objectStoreNames]);
            }
          });
        }
        return transaction;
      };
    }
  });
}
let dbPromise = null;
let ownedDatabase = null;
let cacheClosed = false;
let activeWrites = 0;
export const workspaceWriting = () => activeWrites > 0;
const cacheMarker = 'mmtc.supabase.cache';
export function purgeWorkspaceCache(name = sessionStorage.getItem(cacheMarker) || DB_NAME) {
  if (!name?.startsWith('mmtc-supabase-')) return Promise.resolve();
  if (name === DB_NAME) {
    cacheClosed = true;
    ownedDatabase?.close();
    ownedDatabase = null;
    dbPromise = null;
  }
  return new Promise((resolve,reject) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => {
      if (sessionStorage.getItem(cacheMarker) === name) sessionStorage.removeItem(cacheMarker);
      resolve();
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => window.dispatchEvent(new Event('workspace-purge-blocked'));
  });
}
export async function selectWorkspaceCache(name){
 if(typeof name!=='string'||!name.startsWith('mmtc-supabase-'))throw Error('개인 작업 저장소 이름 오류');
 if(name===DB_NAME&&!cacheClosed)return;
 if(dbPromise)(await dbPromise).close();
 DB_NAME=name;dbPromise=null;ownedDatabase=null;cacheClosed=false;sessionStorage.setItem(cacheMarker,name);
}
export function openDb() {
  if (cacheClosed) return Promise.reject(Error('로그인이 종료되었습니다.'));
  if (dbPromise) return dbPromise;
  const openingName=DB_NAME;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, def] of Object.entries(STORES)) {
        let store;
        if (!db.objectStoreNames.contains(name)) store = db.createObjectStore(name, { keyPath: def.keyPath });
        else store = req.transaction.objectStore(name);
        for (const [idxName, path] of def.indexes || []) {
          if (!store.indexNames.contains(idxName)) store.createIndex(idxName, path, { unique: false });
        }
      }
    };
    req.onsuccess = () => { if (cacheClosed || DB_NAME !== openingName) { req.result.close(); reject(Error('작업 공간이 닫혔습니다.')); return; }
      ownedDatabase = req.result;
      req.result.onversionchange = event => {
        req.result.close();
        if (ownedDatabase === req.result) { dbPromise = null; ownedDatabase = null; if(event.newVersion===null)cacheClosed=true; }
      }; resolve(observeDatabase(req.result)); };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('다른 탭에서 DB를 사용 중입니다. 모든 탭을 닫고 다시 시도하세요.'));
  });
  return dbPromise;
}

const tx = async (store, mode = 'readonly') => {
  const db = await openDb();
  return db.transaction(store, mode).objectStore(store);
};
const wrap = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

// Metadata families end in ':'; ';' is its immediate UTF-16 successor.
export function metaFamilyRange(prefix) {
  if (!prefix.endsWith(':')) throw Error('Invalid metadata prefix');
  return IDBKeyRange.bound(prefix, prefix.slice(0,-1) + ';', false, true);
}

export function readStorePages(store,done,fail){
  const rows=[];
  function read(range){
    const request=store.getAll(range,250);
    request.onerror=()=>fail(request.error);
    request.onsuccess=()=>{
      const page=request.result;rows.push(...page);
      if(page.length<250){done(rows);return;}
      read(IDBKeyRange.lowerBound(page.at(-1)[store.keyPath],true));
    };
  }
  read();
}
export async function getAll(store, range) {
  const target=await tx(store);
  if(range)return wrap(target.getAll(range));
  return new Promise((resolve,reject)=>readStorePages(target,resolve,reject));
}
export async function get(store, key) {
  return wrap((await tx(store)).get(key));
}
export async function put(store, obj, {localOnly=false}={}) {
  const s=localOnly?quietTransaction(await openDb(),[store],'readwrite').objectStore(store):await tx(store,'readwrite');
  await new Promise((resolve,reject)=>{s.transaction.addEventListener('complete',resolve);s.transaction.addEventListener('abort',()=>reject(s.transaction.error||Error('저장 취소')));s.transaction.addEventListener('error',()=>reject(s.transaction.error));s.put(obj);});
  return obj;
}
export async function bulkPut(store, list) {
  if (!list?.length) return 0;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    const s = t.objectStore(store);
    for (const item of list) s.put(item);
    t.oncomplete = () => resolve(list.length);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('저장이 취소되었습니다.'));
  });
}
export async function del(store, key) {
  const s = await tx(store, 'readwrite');
  await new Promise((resolve,reject)=>{s.transaction.addEventListener('complete',resolve);s.transaction.addEventListener('abort',()=>reject(s.transaction.error||Error('삭제 취소')));s.delete(key);});
}
export async function bulkDel(store, keys) {
  if (!keys?.length) return 0;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    const s = t.objectStore(store);
    keys.forEach((k) => s.delete(k));
    t.oncomplete = () => resolve(keys.length);
    t.onerror = () => reject(t.error);
  });
}
export async function clearStore(store) {
  const s = await tx(store, 'readwrite');
  await new Promise((resolve,reject)=>{s.transaction.addEventListener('complete',resolve);s.transaction.addEventListener('abort',()=>reject(s.transaction.error||Error('초기화 취소')));s.clear();});
}
export async function count(store) {
  return wrap((await tx(store)).count());
}
export async function getSetting(key, fallback = null) {
  const row = await get('settings', key);
  return row ? row.value : fallback;
}
export async function setSetting(key, value) {
  return put('settings', { key, value }, {localOnly:key!=='settings'&&DB_NAME.startsWith('mmtc-supabase-')});
}
export async function estimateStorage() {
  if (!navigator.storage?.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usage, quota, ratio: quota ? usage / quota : 0 };
  } catch {
    return null;
  }
}

export async function exportAll() {
  const out = { app: 'mm-transport-control', version: 1, exportedAt: new Date().toISOString(), data: {} };
  for (const name of Object.keys(STORES)) {
    if(name!=='settings'){out.data[name]=await getAll(name);continue;}
    const [before,after]=await Promise.all([getAll(name,IDBKeyRange.upperBound('_supabaseStartupV1',true)),getAll(name,IDBKeyRange.lowerBound('_supabaseStartupV1;',false))]);
    out.data[name]=[...before,...after];
  }
  // Rebuildable startup cache is not business data or a recovery request.
  out.data.settings = out.data.settings.filter(row => row.key !== '_supabaseStartupV1');
  return out;
}

export async function importAll(payload, { merge = false } = {}) {
  if (!payload?.data) throw new Error('백업 파일 형식이 아닙니다.');
  if (!merge) for (const name of ['rates', 'settlements', 'closings', 'settlementImports']) {
    if (!Object.hasOwn(payload.data, name) && await count(name)) throw new Error('이전 형식의 백업에는 정산·마감 자료가 없습니다. 현재 자료를 포함한 전체 백업으로 복원해 주세요.');
  }
  const names=Object.keys(payload.data).filter(name=>Object.hasOwn(STORES,name));
  if(!names.length)throw Error('복원할 자료가 없습니다.');
  // Validate before opening a write transaction. A malformed list must never
  // clear a store, and duplicate keys must not silently overwrite earlier rows.
  for(const name of names){
    const rows=payload.data[name],key=STORES[name].keyPath,seen=new Set();
    if(!Array.isArray(rows))throw Error('백업 자료의 목록 형식을 확인하세요. ('+name+')');
    for(const row of rows){
      const id=row?.[key];
      if(!(typeof id==='string'&&id.trim()||Number.isFinite(id))||seen.has(id))
        throw Error('백업에 식별값이 없거나 중복된 항목이 있습니다. ('+name+')');
      seen.add(id);
    }
  }
  const database=await openDb();
  await new Promise((resolve,reject)=>{
    const transaction=database.transaction(names,'readwrite');
    transaction.oncomplete=resolve;
    transaction.onabort=()=>reject(transaction.error||Error('복원 취소'));
    transaction.onerror=()=>reject(transaction.error);
    try{
      for(const name of names){
        const target=transaction.objectStore(name);
        if(!merge)target.clear();
        for(const row of payload.data[name])target.put(row);
      }
    }catch(error){
      transaction.abort();
      reject(error);
    }
  });
}

export async function resetAll() {
  for (const name of Object.keys(STORES)) await clearStore(name);
}
