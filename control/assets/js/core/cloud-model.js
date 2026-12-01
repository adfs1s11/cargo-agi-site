import {STORES} from './db.js';
export const CLOUD_STORES=Object.keys(STORES);
export const canonical=v=>JSON.stringify(normalize(v));
function normalize(v){if(Array.isArray(v))return v.map(normalize);if(v&&typeof v==='object'){if(v instanceof Date)return v.toISOString();return Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,normalize(v[k])]));}return v;}
export const recordKey=(store,row)=>String(row[STORES[store].keyPath]);
export function cleanRecords(records){const out={};for(const store of CLOUD_STORES){out[store]=(records[store]||[]).filter(r=>(store!=='settings'||r.key==='settings')&&(store!=='meta'||!String(r.key).startsWith('_cloud'))).map(r=>{if(store!=='settings')return structuredClone(r);const value=structuredClone(r.value||{});delete value.google;return {...r,value};});}return out;}
// Most workspace records are independent clones of unchanged JSON data.
function sameData(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  const proto = Object.getPrototypeOf(left);
  if (proto !== Object.getPrototypeOf(right)) return false;
  if (Array.isArray(left)) {
    if (left.length !== right.length) return false;
  } else if (proto !== Object.prototype && proto !== null) return false;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every(key => Object.hasOwn(right,key) && sameData(left[key],right[key]));
}

export function delta(before, after, stores = CLOUD_STORES) {
  const changes = [];
  for (const store of stores) {
    const index = rows => new Map((rows || []).map(row => [recordKey(store,row),row]));
    const previous = index(before[store]), current = index(after[store]);
    for (const key of new Set([...previous.keys(), ...current.keys()])) {
      const left = previous.get(key) ?? null, right = current.get(key) ?? null;
      if (!sameData(left,right) && canonical(left) !== canonical(right)) {
        changes.push({store,key,before:left,after:right});
      }
    }
  }
  return changes;
}
export function overlayChanges(records,changes){const out={...records},maps=new Map();for(const c of changes){if(!maps.has(c.store))maps.set(c.store,new Map((records[c.store]||[]).map(r=>[recordKey(c.store,r),r])));const rows=maps.get(c.store);if(c.after===null)rows.delete(c.key);else rows.set(c.key,c.after);}for(const [store,rows] of maps)out[store]=[...rows.values()];return out;}
export async function digest(value){const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(value)));return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');}
