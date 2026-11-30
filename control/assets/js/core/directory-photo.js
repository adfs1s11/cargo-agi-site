import {uploadTrainingFile,trainingFileUrl,workspaceProfile} from './supabase-session.js';

const folder='79be20db-2bf4-4e19-a63b-ae6caa2a3fac';
export const directoryPhotoEnabled=()=>workspaceProfile()?.role==='admin';
export async function prepareDirectoryPhoto(file){
 const bitmap=await createImageBitmap(file).catch(()=>{throw Error('사진을 읽지 못했습니다. JPG·PNG·WebP 파일을 확인하세요.');});
 try{
  const scale=Math.min(1,480/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
  if(!blob)throw Error('사진을 변환하지 못했습니다.');return blob;
 }finally{bitmap.close();}
}
export function uploadDirectoryPhoto(blob,hash){
 if(!/^[0-9a-f]{64}$/.test(hash))throw Error('사진 파일을 다시 선택하세요.');
 const id=[hash.slice(0,8),hash.slice(8,12),hash.slice(12,16),hash.slice(16,20),hash.slice(20,32)].join('-');
 return uploadTrainingFile(folder,id,blob,'jpg');
}
export function directoryPhotoFields(previous,photo){
 if(!photo)return {};
 const parts=String(photo.photoPath||'').split('/');
 if(!directoryPhotoEnabled()||parts.length!==3||parts[1]!==folder||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jpg$/.test(parts[2])||!/^[0-9a-f]{64}$/.test(photo.photoHash))throw Error('사진의 저장 위치와 관리자 권한을 확인하세요.');
 const photoUpdatedOn=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 return {directoryCard:{...previous?.directoryCard,photoPath:photo.photoPath,photoHash:photo.photoHash,photoUpdatedOn}};
}
export async function directoryPhotoUrl(path){
 if(!directoryPhotoEnabled()||path?.split('/')[1]!==folder)throw Error('조직도 사진을 열 수 없습니다.');
 return trainingFileUrl(path);
}
