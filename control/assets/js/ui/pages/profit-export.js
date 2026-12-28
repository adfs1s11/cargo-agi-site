import {comparePeriod,populated} from './annual-plan.js';
import {unzipSync,zipSync,strFromU8,strToU8} from '../../../../vendor/fflate.js';
import {units} from './profit-form.js';
import {sheet,months} from './profit-model.js';
const map=[[37,8],[3,4,2],[14,31,36],[32,35],[18,22,23],[24]];
export async function report(ext,book,y,mode,u,q,title,iljin=-1,estimated=[]){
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
  const journal=[...(mode==='actual'&&book[y]?.journal?[y]:[]),...(book[y-1]?.journal?[y-1]:[])];
  const statements=[...(mode==='actual'&&book[y]?.statement?[y]:[]),...(book[y-1]?.statement?[y-1]:[])];
  const note=(statements.length?' · '+statements.sort().join('·')+' 손익표':'')+(journal.length?' · '+journal.sort().join('·')+' 전표 기준(배부 전)':'')+(estimated.length?' · '+estimated.join('·')+'월 추정(직전 2개월 평균)':'');
  const span=ms=>ms.length===1?ms[0]+'월':ms.at(-1)-ms[0]+1===ms.length?ms[0]+'~'+ms.at(-1)+'월':ms.length+'개월';
  map.forEach((ids,i)=>{
   const tables=ids.map(id=>{
    const special=i===4&&id===23,planId=special&&book[y]?.plan?.[[40,1,6]]!=null?40:special?iljin:id;
    if(special)id=iljin;
    const quarter=comparePeriod(book,y,id,period,mode,planId),year=comparePeriod(book,y,id,cum,mode,planId);
    const ms=quarter.included.length?quarter.included:period,ys=year.included.length?year.included:cum;
    const a=quarter.fullPlan?quarter.plan:{},b=quarter.actual,c=year.fullPlan?year.plan:{},d=year.actual;
    const e=ys.every(m=>populated(sheet(book,y-1,'actual',id,[m])))?sheet(book,y-1,'actual',id,ys):{};
    const label=ms=>ms.some(m=>estimated.includes(m))?'전망':what;
    const headers=['',y+' 계획(A)\n'+span(ms),y+' '+label(quarter.included)+'(B)\n'+span(ms),'증감\nB-A',y+' 계획(C)\n'+span(ys),y+' '+label(year.included)+'(D)\n'+span(ys),'누계 증감\nD-C',(y-1)+' 실적(E)\n'+span(ys),'전년 대비\nD-E'];
    return [headers,...[5,16,34,36,64].map(r=>{
     const diff=(x,z)=>x[r]==null||z[r]==null?null:x[r]-z[r];
     return [null,a[r],b[r],diff(b,a),c[r],d[r],diff(d,c),e[r],diff(d,e)].map((v,j)=>{
      const rate=[null,a,b,null,c,d,null,e][j]?.[65];
      return v==null?'—':(Math.round(v/1e6)||0).toLocaleString('ko-KR')+(r===64&&rate!=null?'\n('+(100*rate).toFixed(1)+'%)':'');
     });
    })];
   });
   update('ppt/slides/slide'+(i+1)+'.xml',xml=>xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g,shape=>shape.includes('단위')&&shape.includes('백만')?
    shape.replace(/<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/,(_,x,y,w,h)=>'<a:off x="'+(+x-330000)+'" y="'+y+'"/><a:ext cx="'+(+w+330000)+'" cy="'+h+'"/>')
    .replace(/<a:bodyPr wrap="square"/,'<a:bodyPr wrap="none"'):shape.includes('TITLE_HERE')?
    shape.replace(/<a:off x="-?\d+" y="-?\d+"\/><a:ext cx="\d+" cy="\d+"\/>/,'<a:off x="25400" y="0"/><a:ext cx="6900000" cy="416000"/>')
     .replace(/sz="1800"/g,note.length>25?'sz="1100"':note.length?'sz="1350"':'sz="1600"')
     .replace('TITLE_HERE','■ M&amp;M통운㈜ 운송사업부　'+y+'년 '+(q?q+'분기':'연간')+' '+what+'회의'+note):shape).replace(/KEY_(\d)_(\d)_(\d)/g,(_,j,r,c)=>tables[j][r][c].replace('\n','</a:t></a:r><a:br/><a:r><a:rPr lang="ko-KR" sz="1050"/><a:t>')));
  });
 }
 return zipSync(files);
}
