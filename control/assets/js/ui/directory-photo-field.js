import {directoryPhotoEnabled,directoryPhotoUrl,prepareDirectoryPhoto,uploadDirectoryPhoto} from '../core/directory-photo.js';

export function directoryPhotoField(label){
 if(!directoryPhotoEnabled())return '';
 return '<section class="field full" data-directory-photo><label>'+label+' (선택)<input class="input" type="file" accept="image/jpeg,image/png,image/webp"></label><small>JPG · PNG · WebP, 최대 16MB. 저장하면 조직도에 반영됩니다.</small><img alt="'+label+' 미리보기" hidden style="max-width:100%;width:160px;height:120px;object-fit:contain"><small role="status"></small><button class="btn btn-sm btn-ghost" data-reset-photo type="button" hidden>사진 선택 취소</button></section>';
}
export function bindDirectoryPhoto(el,record){
 const field=el.querySelector('[data-directory-photo]');if(!field)return async()=>null;
 const input=field.querySelector('input'),img=field.querySelector('img'),status=field.querySelector('[role=status]'),reset=field.querySelector('button');
 let pending,receipt,version=0;
 async function original(token){
  img.hidden=true;img.removeAttribute('src');status.textContent='';
  if(!record?.directoryCard?.photoPath)return;
  try{const url=await directoryPhotoUrl(record.directoryCard.photoPath);if(token===version){img.src=url;img.hidden=false;}}
  catch{if(token===version)status.textContent='기존 사진 미리보기를 불러오지 못했습니다.';}
 }
 original(version);
 input.onchange=()=>{
  const token=++version,file=input.files[0];receipt=null;reset.hidden=!file;
  if(!file){pending=null;original(token);return;}
  img.hidden=true;status.textContent='사진 확인 중…';
  pending=(async()=>{
   try{
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>16*1024*1024||!file.size)throw Error('16MB 이하 JPG·PNG·WebP 사진을 선택하세요.');
    const blob=await prepareDirectoryPhoto(file);
    const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
    const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
    const preview=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
    if(token===version){img.src=preview;img.hidden=false;status.textContent='저장할 사진';}
    return {blob,hash};
   }catch(error){const message=error.message||'사진을 읽지 못했습니다.';if(token===version)status.textContent=message;return {error:message};}
  })();
 };
 reset.onclick=()=>{input.value='';input.onchange();};
 return async()=>{
  if(!pending)return null;
  input.disabled=reset.disabled=true;
  try{
   const {blob,hash,error}=await pending;if(error)throw Error(error);
   if(!receipt){status.textContent='비공개 사진 저장 중…';receipt={photoHash:hash,photoPath:await uploadDirectoryPhoto(blob,hash)};}
   status.textContent='사진 준비 완료';return receipt;
  }finally{input.disabled=reset.disabled=false;}
 };
}
