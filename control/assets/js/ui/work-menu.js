import {matchMany} from '../core/multi-search.js';
import {esc,icon} from '../core/utils.js';
import {visibleMenuGroups,parseHash} from './shell.js';
import {state} from '../core/data.js';
import {validDate} from '../core/schedule.js';

const shortcuts = [
  ['board','자료 확인 대기','assign=review'], ['board','미배차','assign=unassigned'],
  ['board','날짜 변경·이연','change=dateChanged'], ['board','배정 해제','change=assignmentCleared'],
  ['board','운송 취소','change=cancelled'], ['board','편성 묶음','view=groups'],
  ['board','가용 기사·장비','view=available','formation'],
  ['formation','동선으로 편성','tab=packing'], ['formation','초안 검토·확정','tab=review'],
  ['vehicle-safety','안전작업계획서 작성','plans=1'],
];
const searchable = value => value.normalize('NFKC').replace(/\s+/g,'').toLocaleLowerCase('ko');
export function renderWorkMenu(view) {
  const groups = visibleMenuGroups().filter(group => group.items.length);
  const allowed = new Set(groups.flatMap(group => group.items.map(item => item.id)));
  const day = parseHash().params.get('date') || state.workdate;
  view.innerHTML = `<section class="wm-home"><label class="wm-search">메뉴 검색
    <input class="input" type="search" placeholder="예: 가배차, 구청 점검, 매입 마감" autocomplete="off"></label>
    <p role="status" data-wm-count></p><div class="wm-grid" data-wm-groups></div>
    <details class="wm-shortcuts"><summary>자주 쓰는 조회 조건</summary><div></div></details></section>`;
  const input = view.querySelector('input'), quick = view.querySelector('.wm-shortcuts');
  function draw() {
    const q = input.value.trim();
    let count = 0;
    const sections = groups.map(group => {
      const blocks = group.tasks.map(task => {
        const oldNames={'drivers':'기사 관리·평가','evaluation':'기사 관리·평가','fleet':'가용 차량·스케줄','schedule':'가용 차량·스케줄','customer-share':'고객 안내·도착 권역','destination-regions':'고객 안내·도착 권역','vehicle-safety':'차량 점검·안전계획서','safety':'차량 점검·안전계획서'};
        const items = task.items.filter(item =>
          matchMany(searchable([group.group,task.label,item.label,item.description,oldNames[item.id]].join(' ')), q));
        count += items.length;
        if (!items.length) return '';
        const title = task.items.length > 1 ? `<h4>${esc(task.label)}</h4>` : '';
        return `<div class="wm-task">${title}${items.map(item =>
          `<a data-link href="${esc(item.hash)}">${icon(item.icon)}<span><b>${esc(item.label)}</b><small>${esc(item.description)}</small></span></a>`
        ).join('')}</div>`;
      }).join('');
      return blocks ? `<section class="wm-dept" data-area="${esc(group.workspace)}"><h3>${esc(group.group)}</h3>${blocks}</section>` : '';
    });
    view.querySelector('[data-wm-groups]').innerHTML = sections.join('');
    const matches = shortcuts.filter(([id,label,,extra]) =>
      allowed.has(id) && (!extra || allowed.has(extra)) && matchMany(searchable(label), q));
    quick.hidden = !matches.length;
    if (q || !input.value) quick.open = Boolean(q && matches.length);
    quick.querySelector('div').innerHTML = matches.map(([id,label,query]) => {
      const params = new URLSearchParams(query);
      if (validDate(day) && ['board','formation'].includes(id)) params.set('date',day);
      return `<a data-link href="#/${id}?${esc(params.toString())}">${esc(label)}</a>`;
    }).join('');
    view.querySelector('[data-wm-count]').textContent = !q ? '' : count || matches.length
      ? `메뉴 ${count}개 · 바로가기 ${matches.length}개` : '일치하는 메뉴가 없습니다. 다른 업무명으로 검색하세요.';
  }
  input.addEventListener('input',draw);
  draw();
}
