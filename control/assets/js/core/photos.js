/* 사진 압축·보관 — IndexedDB 용량 관리 */
import * as db from './db.js';
import { state } from './data.js';
import { uid } from './utils.js';
import {supabaseMode,uploadEvidenceFile,readEvidenceFile} from './supabase-session.js';

export async function compressPhotoBlob(file, { maxWidth = 1600, quality = 0.72, maxBytes = 420000 } = {}) {
  if (!file?.type?.startsWith('image/')) throw new Error('이미지 파일만 첨부할 수 있습니다.');
  const url=URL.createObjectURL(file), img=new Image(), canvas=document.createElement('canvas');
  try {
    img.src=url;
    await img.decode().catch(()=>{throw Error('이미지를 열 수 없습니다.');});
    let scale=Math.min(1,Math.min(maxWidth,4096)/Math.max(img.naturalWidth,img.naturalHeight));
    let q=quality;
    for(let attempt=0;attempt<6;attempt++){
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',q));
      if(!blob)throw Error('사진을 변환하지 못했습니다.');
      if(blob.size<=maxBytes)return {blob,width:canvas.width,height:canvas.height};
      scale*=0.82;q=Math.max(0.45,q-0.08);
    }
    throw Error('압축 후에도 사진이 큽니다. 해상도를 줄여 다시 첨부하세요.');
  } finally {
    URL.revokeObjectURL(url);canvas.width=canvas.height=0;
  }
}

export async function compressImage(file, options) {
  const {blob,width,height}=await compressPhotoBlob(file,options);
  return {dataUrl:await imageDataUrl(blob),width,height,bytes:blob.size};
}
function imageDataUrl(blob) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function savePhoto(incidentId, file) {
  const cfg = state.settings.photo || {};
  if(supabaseMode()){
    const {blob}=await compressPhotoBlob(file,{maxWidth:cfg.maxWidth||1600,quality:cfg.quality||0.72});
    return {id:await uploadEvidenceFile('incident',blob),bytes:blob.size};
  }
  const est = await db.estimateStorage();
  if (est && est.ratio > (cfg.blockAt || 0.88)) {
    throw new Error(`저장 공간이 부족합니다(${Math.round(est.ratio * 100)}%). 사진 정리 후 다시 시도하세요.`);
  }
  const img = await compressImage(file, { maxWidth: cfg.maxWidth || 1600, quality: cfg.quality || 0.72 });
  const row = {
    id: uid('pho'),
    incidentId,
    dataUrl: img.dataUrl,
    bytes: img.bytes,
    originalName: file.name,
    createdAt: new Date().toISOString(),
  };
  await db.put('photos', row);
  return { id: row.id, dataUrl: row.dataUrl, bytes: row.bytes };
}

export async function getPhoto(id) {
  if(typeof id==='string'&&id.startsWith('ev1:')){
    const path=id.slice(4);
    const blob=await readEvidenceFile(path);
    return {id,role:path.split('/')[1],dataUrl:await imageDataUrl(blob),bytes:blob.size};
  }
  return db.get('photos', id);
}

export async function photosFor(ids = []) {
  const out = [];
  for (const id of ids) {
    try{
      const p=await getPhoto(id);
      out.push(p||{id,unavailable:true});
    }catch{out.push({id,unavailable:true});}
  }
  return out;
}

export async function photoUsage() {
  const database=await db.openDb();
  return new Promise((resolve,reject)=>{
    const tx=database.transaction('photos','readonly');
    let count=0,bytes=0;
    const request=tx.objectStore('photos').openCursor();
    request.onsuccess=()=>{
      const c=request.result;if(!c)return;
      count++;bytes+=Number(c.value.bytes)||0;c.continue();
    };
    tx.oncomplete=()=>resolve({count,bytes});
    tx.onabort=()=>reject(tx.error||Error('사진 용량 조회가 중단됐습니다.'));
    tx.onerror=()=>reject(tx.error);
  });
}

// This tool only handles legacy incident attachments. Never remove vault files,
// safety records, files of unknown ownership or live evidence by age alone.
async function cleanupCandidates(cutoff) {
  const referenced = new Set(), owners = new Set();
  for (const record of [...state.incidents, ...state.safety]) {
    owners.add(record.id);
    for (const photo of record.photos || []) referenced.add(typeof photo === 'object' ? photo?.id : photo);
  }
  const database = await db.openDb();
  return new Promise((resolve,reject) => {
    const tx = database.transaction('photos','readonly'), rows = [];
    const cursor = tx.objectStore('photos').openCursor();
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return;
      const p = c.value;
      if (typeof p.id==='string' && !p.id.startsWith('ev1:') && p.incidentId &&
          (!p.ownerType || p.ownerType==='incident') && !p.ownerId &&
          !owners.has(p.incidentId) && !referenced.has(p.id) &&
          typeof p.createdAt==='string' && Date.parse(p.createdAt)<cutoff) {
        rows.push({id:p.id,incidentId:p.incidentId,createdAt:p.createdAt,bytes:Number(p.bytes)||0});
      }
      c.continue();
    };
    tx.oncomplete = () => resolve(rows);
    tx.onabort = () => reject(tx.error || Error('사진 참조 확인이 중단됐습니다.'));
    tx.onerror = () => reject(tx.error);
  });
}

export async function cleanupPhotos({keepDays=180,confirm}={}) {
  if (!Number.isSafeInteger(keepDays) || keepDays<180 || typeof confirm!=='function') throw Error('사진 정리 조건과 확인이 필요합니다.');
  const cutoff = Date.now() - keepDays*86400000;
  const candidates = await cleanupCandidates(cutoff);
  if (!candidates.length) return {removed:0,bytes:0};
  const bytes = candidates.reduce((n,p)=>n+p.bytes,0);
  if (!await confirm({count:candidates.length,bytes})) return {cancelled:true,removed:0,bytes:0};
  const checked = await cleanupCandidates(cutoff);
  if (JSON.stringify(checked)!==JSON.stringify(candidates)) throw Error('사진이나 연결 정보가 변경됐습니다. 다시 확인하세요.');
  await db.bulkDel('photos', checked.map(p=>p.id));
  return {removed:checked.length,bytes};
}

export async function deletePhoto(id) {
  await db.del('photos', id);
}
