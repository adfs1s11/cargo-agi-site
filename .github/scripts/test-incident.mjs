import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright-core';

const root=path.resolve(process.argv[2]);
const assets=path.join(root,'control/assets/js');
const template=(await readFile(path.join(root,'control/templates/incident-v1.pptx'))).toString('base64');
const parts=(await readdir(assets)).filter(name=>/^part-\w+\.js$/.test(name));
let bundled=false;
for(const name of parts){
  if((await readFile(path.join(assets,name),'utf8')).includes(template)){bundled=true;break;}
}
assert.ok(bundled,'Missing approved incident template in staff bundle');

// Exercise the published compatibility modules through the real list/detail controls.
// No account, remote services, production photos or stored browser profile are used.
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage({acceptDownloads:true,serviceWorkers:'block'});
  page.setDefaultTimeout(10000);
  const errors=[],downloads=[],unexpected=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('download',d=>downloads.push(d));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin==='http://localhost'&&url.pathname==='/control/')
      return route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><main></main><div id="modal-root"></div><div id="toast-root"></div>'});
    if(url.origin==='http://localhost'&&/^\/control\/(?:assets\/js|vendor)\/[\w./-]+\.js$/.test(url.pathname))
      return route.fulfill({path:path.join(root,url.pathname),contentType:'application/javascript'});
    unexpected.push(url.pathname);
    return route.abort();
  });
  await page.goto('http://localhost/control/#/incidents');
  await page.evaluate(async()=>{
    const {default:render}=await import('./assets/js/ui/pages/incidents.js');
    const {state}=await import('./assets/js/core/data.js');
    const db=await import('./assets/js/core/db.js');
    const dataUrl=document.createElement('canvas').toDataURL('image/jpeg');
    window.addPhoto=id=>db.put('photos',{id,dataUrl,incidentId:'test'});
    await window.addPhoto('ok');
    document.addEventListener('click',e=>{
      if(window.blockAuto&&!e.isTrusted&&e.target.download)e.preventDefault();
    },true);
    window.showCase=(count,block,missing)=>{
      window.blockAuto=block;
      const photos=Array(count).fill('ok');
      if(missing)photos[1]='missing';
      state.incidents=[{id:'test',type:'사고',status:count?'open':'history',date:'2026-01-01',
        driverName:'SAMPLE',description:'TEST-REPORT '+(count>3?'긴 경위 설명 '.repeat(500):'sample'),photos}];
      render(document.querySelector('main'));
    };
  });
  const dialog=page.locator('#modal-root .modal');
  for(const [count,manual,missing] of [[0,false,false],[1,true,false],[5,false,true]]){
    await page.evaluate(args=>window.showCase(...args),[count,manual,missing]);
    if(manual)await page.locator('.row-detail').click();
    const before=downloads.length;
    await page.locator(manual?'#inc-report':'[data-pptx]').click();
    if(missing){
      await dialog.getByText('다시 시도',{exact:true}).waitFor();
      assert.match(await dialog.innerText(),/2번째 사진/);
      assert.equal(downloads.length,before,'Never save an incomplete report');
      await page.evaluate(()=>window.addPhoto('missing'));
      await dialog.getByText('다시 시도',{exact:true}).click();
    }
    const link=dialog.locator('a[download]');
    await link.waitFor();
    if(manual){
      assert.equal(downloads.length,before);
      await link.click();
    }
    const file=downloads[before]||await page.waitForEvent('download',{timeout:10000});
    assert.match(file.suggestedFilename(),/사고보고서.*\.pptx$/);
    const bytes=await readFile(await file.path());
    const result=await page.evaluate(async data=>{
      const {unzipSync,strFromU8}=await import('./vendor/fflate.js');
      const zip=unzipSync(Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
      let slides=0,images=0,text='';
      for(const [name,buf] of Object.entries(zip)){
        if(/^ppt\/media\/photo\d+\.jpeg$/.test(name))images++;
        if(!/\.(xml|rels)$/.test(name))continue;
        const doc=new DOMParser().parseFromString(strFromU8(buf),'application/xml');
        if(doc.querySelector('parsererror'))throw Error('Invalid PPTX part '+name);
        if(/^ppt\/slides\/slide\d+\.xml$/.test(name)){slides++;text+=doc.documentElement.textContent;}
      }
      return {slides,images,filled:text.includes('TEST-REPORT')&&text.includes('SAMPLE')};
    },bytes.toString('base64'));
    assert.equal(result.images,count);
    assert.ok(result.filled&&result.slides>=(count>3?4:2),JSON.stringify(result));
    assert.equal(downloads.length,before+1);
    await dialog.locator('.modal-foot [data-close]').click();
    if(manual)await page.locator('.drawer [data-close]').first().click();
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  for(const scenario of ['saved','unrelated','same-vin'])await verifyConflict(browser,scenario);
  console.log('Safety staff: saved report, revision retry, duplicate prevention and marked draft verified.');
  console.log('Incident PPTX verified: history, detail, manual save, attachment failure/retry, overflow and 0/1/5 photos.');
}finally{
  await browser.close();
}

// In this isolated test tab the API and initial snapshot are fixtures. Keep the real
// IndexedDB queue, merge checks, report button, file generation and download code.
async function verifyConflict(browser,scenario){
  const page=await browser.newPage({acceptDownloads:true,serviceWorkers:'block'});
  page.setDefaultTimeout(10000);
  const downloads=[],errors=[];
  page.on('download',d=>downloads.push(d));
  page.on('pageerror',e=>errors.push(e.message));

  const source=async name=>readFile(new URL('../../control/assets/js/core/'+name,import.meta.url),'utf8');
  const auth=await source('supabase-session.js')+`
    config={};session={nonce:'test',deadline:Date.now()+60000};
    profile={id:'sample',role:'safety',accessRevision:'sample',stores:['incidents']};
    setStaffMenuProfile(profile);
    workspaceWrite=async command=>{
      window.attempts.push([command.revision,command.changes[0].key]);
      if(command.revision===1)throw Object.assign(Error('conflict'),{status:409});
      return {revision:3,records:1};
    };
  `;
  const cloud=await source('supabase-cloud.js')+`
    window.seed=async (row,scenario)=>{
      await db.put('incidents',row);
      const profile=workspaceProfile(),already=scenario==='saved';
      const initial={profile,baseImportId:'test',revision:1,counts:{incidents:Number(already)},writeEnabled:true};
      snapshot={manifest:initial,loadedStores:['incidents'],records:{incidents:already?[row]:[]},versions:{incidents:{}}};
      dirty=true;
      const duplicate=scenario==='same-vin';
      const head={...initial,revision:2,counts:{incidents:Number(duplicate)}};
      api.head=api.manifest=async()=>head;
      api.changes=async()=>({role:'safety',revision:2,next:null,rows:duplicate?[
        {store:'incidents',key:'inc_other',value:{...row,id:'inc_other'},revision:2}]:[]});
      window.checkQueue=async()=>!!await db.getSetting('_supabaseOutgoing');
      window.attempts=[];
    };
  `;
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='http://localhost')return route.abort();
    if(url.pathname==='/control/')return route.fulfill({contentType:'text/html',
      body:'<meta charset="utf-8"><main id="app"></main><div id="modal-root"></div><div id="toast-root"></div>'});
    if(!url.pathname.endsWith('.js'))return route.abort();
    const body=url.pathname.endsWith('/supabase-session.js')?auth:url.pathname.endsWith('/supabase-cloud.js')?cloud:null;
    return route.fulfill({contentType:'application/javascript',...(body?{body}:{path:path.join(root,url.pathname)})});
  });
  await page.goto('http://localhost/control/#/incidents');
  await page.evaluate(async scenario=>{
    const {default:render}=await import('./assets/js/ui/pages/incidents.js');
    const {state}=await import('./assets/js/core/data.js');
    const row={id:'inc_sample',date:'2026-01-01',vehicleNo:'TEST',vin:'SAMPLE',type:'사고',status:'open',
      driverName:'SAMPLE',description:'TEST-REPORT',photos:[]};
    await window.seed(row,scenario);
    state.incidents=[row];render(document.querySelector('main'));
  },scenario);
  await page.locator('[data-pptx]').click();
  const draft=scenario==='same-vin';
  if(draft){
    await page.getByText('미저장 임시본 만들기',{exact:true}).click();
    await page.locator('a[download]').waitFor();
    assert.equal(downloads.length,0);
    await page.locator('a[download]').click();
  }
  const dl=downloads[0]||await page.waitForEvent('download',{timeout:10000});
  const bytes=await readFile(await dl.path());
  assert.equal(dl.suggestedFilename().includes('임시본'),draft);
  assert.equal(bytes.includes(Buffer.from('서버 저장 미확인')),draft);
  const [queue,attempts]=await page.evaluate(async()=>[await window.checkQueue(),window.attempts]);
  assert.deepEqual(attempts,scenario==='saved'?[]:draft?[[1,'inc_sample']]:[[1,'inc_sample'],[2,'inc_sample']]);
  assert.equal(queue,draft);
  assert.deepEqual(errors,[]);
  await page.close();
}
