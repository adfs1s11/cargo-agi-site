/* global XLSX */
importScripts('../../../../vendor/xlsx.full.min.js');
self.onmessage=async({data:files})=>{
 try{
  const {createImport}=await import('./division-model.js');
  const job=createImport();
  for(const [i,file] of files.entries()){
   self.postMessage({status:(i+1)+' / '+files.length+' · '+file.name+' 분석 중'});
   const bytes=await file.arrayBuffer();
   const wb=XLSX.read(bytes,{type:'array',cellFormula:false,cellHTML:false,cellText:false,cellStyles:false});
   job.add(XLSX,wb,file.name);
  }
  self.postMessage({result:job.finish()});
 }catch(e){self.postMessage({error:e.message||'입력 파일을 확인하세요.'});}
};
