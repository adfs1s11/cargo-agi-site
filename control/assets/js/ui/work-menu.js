import {matchMany} from '../core/multi-search.js';
import {esc,icon} from '../core/utils.js';
import {visibleMenuGroups,parseHash,taskHash} from './shell.js';
import {quickLinks,intent} from './menu-intent.js';
import {state} from '../core/data.js';
import {validDate} from '../core/schedule.js';

const shortcuts=quickLinks.map(i=>[i.id,i.title,i.hash.split('?')[1],i.permission,i.kind,i.label]);
const searchable = value => value.normalize('NFKC').replace(/\s+/g,'').toLocaleLowerCase('ko');
export function renderWorkMenu(view) {
  const all=visibleMenuGroups();
  const groups=all.map(g=>{
   const tasks=g.tasks.map(t=>({...t,items:t.items.filter(i=>i.kind!=='h')})).filter(t=>t.items.length);
   return {...g,tasks,items:tasks.flatMap(t=>t.items)};
  }).filter(g=>g.items.length);
  const help=all.flatMap(g=>g.items).filter(i=>i.kind==='h');
  if(help.length)groups.push({workspace:'guide',group:'업무 안내',tasks:[{label:'접속 방법',items:help}],items:help});
  let area='';
  const day = parseHash().params.get('date') || state.workdate;
  view.innerHTML = `<section class="wm-home"><label class="wm-search">업무명 또는 이전 메뉴명으로 검색
    <input class="input" type="search" placeholder="미출고, 긴급 문자, 검수, 매입 마감 등" autocomplete="off"></label>
    <div class="wm-filter" role="group" aria-label="대분류 선택">
      <button type="button" data-dept="">전체</button>
      ${groups.map(g=>`<button type="button" data-dept="${esc(g.workspace)}">${esc(g.group)}</button>`).join('')}
      <button type="button" data-clear>초기화</button>
    </div>
    <p role="status" data-wm-count></p>
    <details class="wm-shortcuts"><summary>조회 조건·화면 안의 탭 바로가기</summary><div></div></details>
    <div class="wm-grid" data-wm-groups></div></section>`;
  const input = view.querySelector('input'), quick = view.querySelector('.wm-shortcuts');
  function draw() {
    const q = input.value.trim();
    let count = 0;
    const selected=groups.filter(g=>!area||area===g.workspace);
    const allowed=new Set(selected.flatMap(g=>g.items.map(i=>i.id)));
    view.querySelectorAll('[data-dept]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.dept===area)));
    const current=parseHash();
    // Split groups by relevance while preserving the original task order within a rank.
    const key=searchable(q);
    const rank=item=>{const label=searchable(item.label);return label===key?0:label.startsWith(key)?1:2;};
    const sections = (key?[0,1,2]:[1]).flatMap(level=>selected.map(group => {
      const blocks = group.tasks.map(task => {
        const oldNames={'drivers':'기사 관리·평가','evaluation':'기사 관리·평가','fleet':'가용 차량·스케줄','schedule':'가용 차량·스케줄','customer-share':'고객 안내·도착 권역','destination-regions':'고객 안내·도착 권역','vehicle-safety':'차량 점검·안전계획서','safety':'차량 점검·안전계획서'};
        const items = task.items.filter(item =>
          rank(item)===level&&matchMany(searchable([group.group,task.label,item.label,item.description,item.keywords,oldNames[item.id]].join(' ')), q));
        count += items.length;
        if (!items.length) return '';
        const title = `<h4>${esc(task.label)}</h4>`;
        return `<div class="wm-task">${title}${items.map(item =>
          `<a data-link href="${esc(taskHash(item,current))}">${icon(item.icon)}<span><b>${esc(item.label)} ${intent(item.kind)}</b><small>${esc(item.description)}</small></span></a>`
        ).join('')}</div>`;
      }).join('');
      return blocks ? `<section class="wm-dept" data-area="${esc(group.workspace)}"><h3>${esc(group.group)}</h3>${blocks}</section>` : '';
    }));
    view.querySelector('[data-wm-groups]').innerHTML = sections.join('');
    const matches = shortcuts.filter(([id,label,,extra,,alias]) =>
      allowed.has(id) && (!extra || allowed.has(extra)) && matchMany(searchable(label+" "+alias), q));
    quick.hidden = !matches.length;
    quick.open=Boolean(q&&matches.length&&!count);
    quick.querySelector('div').innerHTML = matches.map(([id,label,query,,kind]) => {
      const params = new URLSearchParams(query);
      if (validDate(day) && ['board','formation'].includes(id)) params.set('date',day);
      return `<a data-link href="#/${id}?${esc(params.toString())}">${esc(label)} ${intent(kind)}</a>`;
    }).join('');
    view.querySelector('[data-wm-count]').textContent = count || matches.length
      ? `메뉴 ${count}개 · 바로가기 ${matches.length}개` : '일치하는 메뉴가 없습니다. 대분류를 전체로 바꾸거나 검색어를 줄여 보세요.';
  }
  view.querySelector('.wm-filter').addEventListener('click',e=>{
    const btn=e.target.closest('button');
    if(!btn)return;
    area=btn.dataset.dept||'';
    if(btn.hasAttribute('data-clear')){input.value='';input.focus();}
    draw();
  });
  input.addEventListener('input',draw);
  draw();
}
