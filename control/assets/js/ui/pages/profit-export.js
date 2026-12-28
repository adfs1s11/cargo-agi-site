import {meetingDeck} from './meeting-report.js';
import {unzipSync,zipSync,strFromU8,strToU8} from '../../../../vendor/fflate.js';
import {units} from './profit-form.js';
import {sheet,months} from './profit-model.js';
export async function report(ext,book,y,mode,u,q,title,iljin=-1,estimated=[],preview=null){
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
  const deck=preview||meetingDeck(book,y,mode,q,iljin,estimated);
  if(deck.pages.length===1){
   // Use the template's one-table page. Remove other slide and notes parts from the package.
   files['ppt/slides/slide1.xml']=files['ppt/slides/slide6.xml'];
   for(let n=2;n<=6;n++){
    for(const [dir,key] of [['slides','slide'],['notesSlides','notesSlide']]){
     delete files['ppt/'+dir+'/'+key+n+'.xml'];
     delete files['ppt/'+dir+'/_rels/'+key+n+'.xml.rels'];
    }
   }
   update('[Content_Types].xml',xml=>xml.replace(/<Override\b[^>]*PartName="\/ppt\/(?:slides\/slide|notesSlides\/notesSlide)[2-6]\.xml"[^>]*\/>/g,''));
   update('ppt/_rels/presentation.xml.rels',xml=>xml.replace(/<Relationship\b[^>]*Target="slides\/slide[2-6]\.xml"[^>]*\/>/g,''));
   update('ppt/presentation.xml',xml=>xml.replace(/<p:sldIdLst>(<p:sldId [^>]*\/>)[\s\S]*?<\/p:sldIdLst>/,'<p:sldIdLst>$1</p:sldIdLst>'));
  }
  deck.pages.forEach((tables,i)=>update('ppt/slides/slide'+(i+1)+'.xml',xml=>populatePage(xml,deck,tables,i)));
 }
 return zipSync(files);
}

const encode=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function paragraph(text,size,bold=false,align='ctr'){
 const font='<a:rPr lang="ko-KR" sz="'+size+'" b="'+Number(bold)+'"><a:solidFill><a:srgbClr val="151515"/></a:solidFill><a:latin typeface="Arial"/><a:ea typeface="맑은 고딕"/></a:rPr>';
 return '<a:p><a:pPr marL="0" indent="0" algn="'+align+'"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/></a:pPr>'+
  text.split('\n').map(s=>'<a:r>'+font+'<a:t>'+encode(s)+'</a:t></a:r>').join('<a:br/>')+'</a:p>';
}
function box(shape,body){
 return shape.replace(/<p:txBody>[\s\S]*?<\/p:txBody>/,'<p:txBody><a:bodyPr wrap="none" anchor="ctr" lIns="0" rIns="0" tIns="0" bIns="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>'+body+'</p:txBody>');
}
function populatePage(xml,deck,tables,index){
 const ordered=index===2?[tables[0],tables[2],tables[1]]:tables;
 let band=0,count=0;
 const page=xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g,shape=>{
  if(shape.includes('TITLE_HERE')){
   const title=shape.replace(/<a:off x="-?\d+" y="-?\d+"\/><a:ext cx="\d+" cy="\d+"\/>/,'<a:off x="47500" y="0"/><a:ext cx="6900000" cy="414000"/>');
   return box(title,paragraph(deck.title,deck.note?1450:1600,true,'l')+(deck.note?paragraph(deck.note,890,false,'l'):''));
  }
  if(shape.includes('DDDDDD')){
   const item=ordered[band++];
   const bandShape=item.quarter?shape.replace(/<a:ext cx="(\d+)" cy="(\d+)"\/>/,(_,w,h)=>'<a:ext cx="'+w+'" cy="'+(+h+171450)+'"/>'):shape;
   return box(bandShape,paragraph(item.name,1200,true)+(item.quarter?paragraph(item.quarter,900):'')+paragraph(item.line,900));
  }
  if(shape.includes('단위')&&shape.includes('백만')){
   const unit=shape.replace(/<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/,(_,x,y)=>'<a:off x="5640000" y="'+(+y-158000)+'"/><a:ext cx="1240000" cy="198000"/>');
   return box(unit,paragraph('단위  백만원',900,false,'r'));
  }
  return shape;
 }).replace(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g,table=>{
  const {cells,quarter}=ordered[count++];
  if(quarter){
   const height=[...table.matchAll(/<a:tr h="(\d+)"/g)].reduce((sum,row)=>sum+Number(row[1]),0);
   table=table.replace(/<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="\d+"\/>/,(_,x,y,w)=>'<a:off x="'+x+'" y="'+(+y+171450)+'"/><a:ext cx="'+w+'" cy="'+height+'"/>');
  }
  let n=0;
  const result=table.replace(/<a:tc>[\s\S]*?<\/a:tc>/g,cell=>{
   const r=Math.floor(n/9),c=n++%9,value=cells[r][c];
   const size=!r?940:!c?1000:value.length>13?960:1050;
   return cell.replace(/<a:txBody>[\s\S]*?<\/a:txBody>/,'<a:txBody><a:bodyPr wrap="none"/><a:lstStyle/>'+paragraph(value,size,r===5,r&&c?'r':'ctr')+'</a:txBody>')
    .replace(/<a:tcPr([^>]*)>/,(_,args)=>'<a:tcPr'+args.replace(/ mar[LRBT]="\d+"/g,'')+' marL="24000" marR="32000" marT="0" marB="0">');
  });
  if(n!==54)throw Error('회의자료 표의 행과 열을 확인하세요.');
  return result;
 });
 if(count!==ordered.length||band!==count||page.includes('KEY_')||page.includes('TITLE_HERE'))throw Error('회의자료 부서와 양식이 일치하지 않습니다.');
 return page;
}
