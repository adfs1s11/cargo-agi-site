import {unzipSync,zipSync,strFromU8,strToU8} from '../../../../vendor/fflate.js';
import {units} from './profit-form.js';
import {sheet,months} from './profit-model.js';
const map=[[37,8],[3,4,2],[14,31,36],[32,35],[18,22,23],[24]];
export async function report(ext,book,y,mode,u,q,title,iljin=-1){
 const res=await fetch(ext==='xlsx'?new URL('../../../../templates/profit.xlsx',import.meta.url):new URL('../../../../templates/profit.pptx',import.meta.url));
 if(!res.ok)throw Error('출력 양식을 불러올 수 없습니다.');
 const files=unzipSync(new Uint8Array(await res.arrayBuffer()));
 function update(path,fn){files[path]=strToU8(fn(strFromU8(files[path])));}
 if(ext==='xlsx'){
  update('xl/workbook.xml',xml=>xml.replace('activeTab="0"','activeTab="'+u+'"'));
  units.forEach((name,id)=>{
  const cols=[sheet(book,y,mode,id),...months.map(m=>sheet(book,y,mode,id,[m]))];
  update('xl/worksheets/sheet'+(id+1)+'.xml',xml=>xml.replace('TITLE_HERE',title.replace(units[u],name).replaceAll('&','&amp;')).replace(/(<c r="([B-N])(\d+)"[^>]*>)<v>987654321<\/v>/g,(_,tag,col,r)=>{
   const val=cols[col.charCodeAt(0)-66][r];
   return tag+(val==null?'':'<v>'+val+'</v>');
  }));
  });
 }else{
  const end=q?3*q:12,start=q?end-2:1,period=months.slice(start-1,end),cum=months.slice(0,end);
  const what=mode==='forecast'?'예상':'실적';
  const headers=['',y+' 계획(A)\n'+start+'~'+end+'월',y+' '+what+'(B)\n'+start+'~'+end+'월','증감\nB-A',y+' 계획(C)\n1~'+end+'월',y+' '+what+'(D)\n1~'+end+'월','누계 증감\nD-C',(y-1)+' 실적(E)\n1~'+end+'월','전년 대비\nD-E'];
  map.forEach((ids,i)=>{
   const tables=ids.map(id=>{
    if(i===4&&id===23)id=iljin;
    const read=(m,p,yr=y)=>sheet(book,yr,m,id,p);
    const a=read('plan',period),b=read(mode,period),c=read('plan',cum),d=read(mode,cum),e=read('actual',cum,y-1);
    return [headers,...[5,16,34,36,64].map(r=>{
     const diff=(x,z)=>x[r]==null||z[r]==null?null:x[r]-z[r];
     return [null,a[r],b[r],diff(b,a),c[r],d[r],diff(d,c),e[r],diff(d,e)].map((v,j)=>{
      const rate=[null,a,b,null,c,d,null,e][j]?.[65];
      return v==null?'—':Math.round(v/1e6).toLocaleString('ko-KR')+(r===64&&rate!=null?'\n('+(100*rate).toFixed(1)+'%)':'');
     });
    })];
   });
   update('ppt/slides/slide'+(i+1)+'.xml',xml=>xml.replaceAll('TITLE_HERE','■ M&amp;M통운㈜  '+y+'년 '+(q?q+'분기':'연간')+' '+what+'회의 - 운송사업부').replace(/KEY_(\d)_(\d)_(\d)/g,(_,j,r,c)=>tables[j][r][c].replace('\n','</a:t></a:r><a:br/><a:r><a:rPr lang="ko-KR" sz="1050"/><a:t>')));
  });
 }
 return zipSync(files);
}
