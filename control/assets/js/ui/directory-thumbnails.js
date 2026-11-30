import {directoryPhotoUrl} from '../core/directory-photo.js';

// Request private image links only for the part of the organization chart on screen.
export function directoryThumbnails(root){
 const pending=new Set(),links=new Map();let active=0,closed=false;
 function pump(){
  while(!closed&&active<4&&pending.size){
   const image=pending.values().next().value;pending.delete(image);
   if(!image.isConnected)continue;
   const path=image.dataset.directoryThumb;
   let entry=links.get(path);
   if(!entry||entry.expires<Date.now()){
    entry={promise:Promise.resolve().then(()=>directoryPhotoUrl(path)),expires:Date.now()+60000};
    links.set(path,entry);
   }
   active++;
   entry.promise.then(url=>{if(image.isConnected&&!closed)image.src=url;}).catch(()=>{
    if(links.get(path)===entry)links.delete(path);
    image.hidden=true;
   }).finally(()=>{active--;pump();});
  }
 }
 const observer=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
   if(isIntersecting&&!target.hasAttribute('src'))pending.add(target);
   else pending.delete(target);
  }
  pump();
 },{root:root.closest('.modal-body')});
 return {
  refresh(){observer.disconnect();pending.clear();for(const img of root.querySelectorAll('[data-directory-thumb]'))observer.observe(img);},
  close(){closed=true;observer.disconnect();pending.clear();links.clear();}
 };
}
