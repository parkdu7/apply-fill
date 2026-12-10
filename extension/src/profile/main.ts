// 프로필 편집 화면 (확장 안의 전체 탭 페이지). 사이드패널의 [프로필 편집 화면 열기]로 연다.
// fill-mcp의 profile.json을 native host를 거쳐 읽고 쓴다 (사이드패널의 프로필 탭과 같은 통로).
import type { PanelEvent, PanelMsg } from '../shared/panel';
import type { ToHost } from '../shared/protocol';
import { emptyPaths, getAt, isEmpty, isLong, isObj, isScalar, itemTitle, listKind, moveItem, newItem, pathLabel, setAt, type Json, type Obj, type Path } from './model';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type Child = Node | string | false | null | undefined;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | boolean | undefined> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of kids) if (c !== false && c !== null && c !== undefined) el.append(c);
  return el;
}

// ── 상태 ──
let data: Obj = {};
/** 마지막으로 불러오거나 저장한 내용 */
let savedText = '{}';
let loaded = false;
/** 접어 둔/펼쳐 둔 목록 항목 (다시 그려도 유지) */
const openItems = new Map<string, boolean>();
let port: chrome.runtime.Port | undefined;

const dirty = () => JSON.stringify(data) !== savedText;

function connect(): void {
  port = chrome.runtime.connect({ name: 'panel' });
  port.onMessage.addListener((e: PanelEvent) => onEvent(e));
  port.onDisconnect.addListener(() => setTimeout(connect, 500));
}
const toHost = (msg: ToHost) => port?.postMessage({ t: 'toHost', msg } satisfies PanelMsg);

function setMsg(text: string, cls: '' | 'ok' | 'err' | 'dirty' = ''): void {
  const m = $('msg');
  m.textContent = text;
  m.className = `small ${cls}`;
}

function banner(text: string, err = false): void {
  const b = $('banner');
  b.hidden = !text;
  b.textContent = text;
  b.className = `banner${err ? ' err' : ''}`;
}

let toastTimer: number | undefined;
function toast(text: string): void {
  let t = document.getElementById('toast');
  if (!t) document.body.append((t = h('div', { id: 'toast' })));
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t!.classList.remove('show'), 1800);
}

/** 값이 바뀔 때마다: 저장 버튼·빈 항목 수 갱신 */
function touched(): void {
  const d = dirty();
  $<HTMLButtonElement>('save').disabled = !d || !loaded;
  if (d) setMsg('저장 안 한 변경이 있어요', 'dirty');
  else if ($('msg').classList.contains('dirty')) setMsg('');
  updateCounts();
}

function updateCounts(): void {
  const all = emptyPaths(data);
  const chip = $<HTMLButtonElement>('next-empty');
  chip.hidden = !all.length;
  chip.textContent = `빈 항목 ${all.length}개 ▾`;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('#toc a')) {
    const key = a.dataset.key!;
    // 빈 키 = "그 밖의 항목" (맨 위 단계의 낱개 값들)
    const n = key ? emptyPaths(data[key], [key]).length : Object.entries(data).filter(([k, v]) => !k.startsWith('_') && isScalar(v) && isEmpty(v)).length;
    a.querySelector('.e')!.textContent = n ? `빈 ${n}` : '';
  }
  for (const s of document.querySelectorAll<HTMLElement>('[data-count]')) {
    const v = getAt(data, JSON.parse(s.dataset.count!) as Path);
    const n = emptyPaths(v, ['x']).length;
    s.textContent = n ? `빈 칸 ${n}` : '';
  }
}

// ── 입력 칸 ──
function autoGrow(t: HTMLTextAreaElement): void {
  t.style.height = 'auto';
  t.style.height = `${Math.min(t.scrollHeight + 2, 420)}px`;
}

/** 값 하나를 고치는 입력 요소. onChange는 화면의 "빈 칸" 표시를 바꿀 때 쓴다 */
function scalarInput(path: Path, key: string, value: string | number | boolean | null, onChange: (empty: boolean) => void): HTMLElement {
  if (typeof value === 'boolean') {
    const c = h('input', { type: 'checkbox' });
    c.checked = value;
    c.addEventListener('change', () => {
      setAt(data, path, c.checked);
      touched();
    });
    return c;
  }
  const text = value === null ? '' : String(value);
  const isNum = typeof value === 'number';
  const el = !isNum && isLong(key, text) ? h('textarea', { rows: '1', spellcheck: 'false' }) : h('input', { type: isNum ? 'number' : 'text', spellcheck: 'false' });
  el.value = text;
  el.addEventListener('input', () => {
    const v = el.value;
    setAt(data, path, isNum && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : v);
    onChange(v === '');
    if (el instanceof HTMLTextAreaElement) autoGrow(el);
    touched();
  });
  if (el instanceof HTMLTextAreaElement) queueMicrotask(() => autoGrow(el));
  return el;
}

function field(path: Path, key: string, value: string | number | boolean | null, removable: boolean): HTMLElement {
  const bool = typeof value === 'boolean';
  const wrap = h('div', { class: `field${bool ? ' bool' : ''}${isEmpty(value) ? ' empty' : ''}`, 'data-path': pathLabel(path), 'data-key': key });
  const input = scalarInput(path, key, value, (empty) => wrap.classList.toggle('empty', empty));
  if (input instanceof HTMLTextAreaElement) wrap.classList.add('wide');
  const lab = h('label', { class: 'lab' }, key);
  if (removable) {
    const del = h('button', { class: 'del', type: 'button', title: '이 칸 지우기' }, '✕');
    del.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (!confirm(`"${key}" 칸을 지울까요?`)) return;
      delete (getAt(data, path.slice(0, -1)) as Obj)[key];
      render();
    });
    lab.append(del);
  }
  if (bool) wrap.append(input, lab);
  else wrap.append(lab, input);
  lab.addEventListener('click', () => (input as HTMLElement).focus());
  return wrap;
}

/** 글자 목록: 한 줄에 하나 */
function stringList(path: Path, key: string, arr: Json[]): HTMLElement {
  const wrap = h('div', { class: 'field wide', 'data-path': pathLabel(path), 'data-key': key });
  const t = h('textarea', { rows: '2', spellcheck: 'false', placeholder: '한 줄에 하나씩' });
  t.value = arr.map((x) => String(x ?? '')).join('\n');
  t.addEventListener('input', () => {
    setAt(
      data,
      path,
      t.value
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    );
    autoGrow(t);
    touched();
  });
  queueMicrotask(() => autoGrow(t));
  wrap.append(h('label', { class: 'lab' }, `${key} (한 줄에 하나씩)`), t);
  return wrap;
}

function addFieldButton(path: Path): HTMLElement {
  const b = h('button', { class: 'mini add', type: 'button' }, '+ 칸 추가');
  b.addEventListener('click', () => {
    const name = prompt('새 칸 이름 (예: 졸업논문, 블로그 주소)')?.trim();
    if (!name) return;
    const obj = getAt(data, path) as Obj;
    if (name in obj) return void alert('이미 있는 이름이에요.');
    obj[name] = '';
    render();
    focusPath(pathLabel([...path, name]));
  });
  return h('div', { class: 'field wide' }, h('div', {}, b));
}

function objectGrid(path: Path, obj: Obj): HTMLElement {
  const grid = h('div', { class: 'grid' });
  for (const [k, v] of Object.entries(obj)) {
    const p = [...path, k];
    if (isScalar(v)) grid.append(field(p, k, v, true));
    else if (Array.isArray(v)) {
      if (listKind(v, k, false) === 'strings') grid.append(stringList(p, k, v));
      else grid.append(h('fieldset', { class: 'sub' }, h('legend', {}, k), list(p, k, v, false)));
    } else grid.append(h('fieldset', { class: 'sub' }, h('legend', {}, k), objectGrid(p, v)));
  }
  grid.append(addFieldButton(path));
  return grid;
}

function itemActions(path: Path, arr: Json[], i: number): HTMLElement {
  const act = (label: string, title: string, fn: () => void, danger = false) => {
    const b = h('button', { class: `mini${danger ? ' danger' : ''}`, type: 'button', title }, label);
    b.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      fn();
    });
    return b;
  };
  const key = (n: number) => pathLabel([...path, n]);
  /** 순서가 바뀌면 펼침 상태도 같이 옮긴다 */
  const swapOpen = (a: number, b: number) => {
    const [x, y] = [openItems.get(key(a)), openItems.get(key(b))];
    if (y === undefined) openItems.delete(key(a));
    else openItems.set(key(a), y);
    if (x === undefined) openItems.delete(key(b));
    else openItems.set(key(b), x);
  };
  const up = act('↑', '위로', () => {
    moveItem(arr, i, i - 1);
    swapOpen(i, i - 1);
    render();
  });
  const down = act('↓', '아래로', () => {
    moveItem(arr, i, i + 1);
    swapOpen(i, i + 1);
    render();
  });
  up.disabled = i === 0;
  down.disabled = i === arr.length - 1;
  return h(
    'span',
    { class: 'acts' },
    up,
    down,
    act('복제', '같은 내용으로 하나 더', () => {
      arr.splice(i + 1, 0, structuredClone(arr[i]));
      openItems.set(key(i + 1), true);
      render();
    }),
    act(
      '삭제',
      '이 항목 지우기',
      () => {
        if (!confirm(`"${itemTitle(arr[i]).title}" 항목을 지울까요?`)) return;
        arr.splice(i, 1);
        render();
      },
      true,
    ),
  );
}

function addItemButton(path: Path, key: string, arr: Json[]): HTMLElement {
  const b = h('button', { class: 'add', type: 'button' }, `+ ${key} 추가`);
  b.addEventListener('click', () => {
    let item = newItem(arr, key);
    if (item === undefined) {
      const names = prompt(`"${key}" 항목에 넣을 칸 이름을 쉼표로 적어 주세요 (예: 기관, 기간, 내용)`);
      const keys = (names ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!keys.length) return;
      item = Object.fromEntries(keys.map((k) => [k, '']));
    }
    arr.push(item);
    openItems.set(pathLabel([...path, arr.length - 1]), true);
    render();
    const first = isObj(item) ? Object.keys(item)[0] : undefined;
    focusPath(pathLabel(first ? [...path, arr.length - 1, first] : [...path, arr.length - 1]));
  });
  return h('div', { class: 'row' }, b);
}

/** 짧은 칸 몇 개짜리 항목이 많은 목록 (스킬): 표로 */
function table(path: Path, key: string, arr: Obj[]): HTMLElement {
  const cols = [...new Set(arr.flatMap((o) => Object.keys(o)))];
  const tb = h('tbody');
  arr.forEach((o, i) => {
    const tr = h('tr', { class: 'frow', 'data-path': pathLabel([...path, i]) });
    for (const c of cols) {
      const v = o[c];
      const td = h('td', { class: isEmpty(v) && c === cols[0] ? 'empty' : '' });
      td.append(scalarInput([...path, i, c], '', isScalar(v) ? (v ?? '') : '', (empty) => td.classList.toggle('empty', empty && c === cols[0])));
      tr.append(td);
    }
    tr.append(h('td', { class: 'acts-cell' }, itemActions(path, arr, i)));
    tb.append(tr);
  });
  return h('div', {}, h('table', { class: 'rows' }, h('thead', {}, h('tr', {}, ...cols.map((c) => h('th', {}, c)), h('th', {}))), tb), addItemButton(path, key, arr));
}

function list(path: Path, key: string, arr: Json[], topLevel: boolean): HTMLElement {
  const kind = listKind(arr, key, topLevel);
  if (kind === 'strings') return h('div', { class: 'grid' }, stringList(path, key, arr));
  if (kind === 'table') return table(path, key, arr as Obj[]);
  const box = h('div');
  arr.forEach((v, i) => {
    const p = [...path, i];
    const id = pathLabel(p);
    const t = itemTitle(v);
    const open = openItems.get(id) ?? arr.length <= 3;
    const d = h(
      'details',
      { class: 'item', open, 'data-item': id },
      h(
        'summary',
        {},
        h('span', { class: 'title' }, `${i + 1}. ${t.title}`, t.sub ? h('span', { class: 'sub2' }, t.sub) : null),
        h('span', { class: 'e', 'data-count': JSON.stringify(p) }),
        itemActions(path, arr, i),
      ),
      h('div', { class: 'body' }, isObj(v) ? objectGrid(p, v) : h('div', { class: 'grid' }, isScalar(v) ? field(p, String(i + 1), v, false) : stringList(p, String(i + 1), v as Json[]))),
    );
    d.addEventListener('toggle', () => openItems.set(id, d.open));
    box.append(d);
  });
  box.append(addItemButton(path, key, arr));
  return box;
}

// ── 전체 그리기 ──
function render(): void {
  const keep = window.scrollY;
  const root = $('sections');
  const toc = $('toc');
  root.replaceChildren();
  toc.replaceChildren();
  const card = (key: string, title: string, count: string, body: HTMLElement) => {
    const id = `sec-${key}`;
    root.append(h('section', { class: 'card', id, 'data-key': key }, h('h2', {}, title, count ? h('span', { class: 'n' }, count) : null), body));
    const a = h('a', { href: `#${id}`, 'data-key': key }, h('span', {}, title), h('span', {}, h('span', { class: 'e' }), count ? h('span', { class: 'n' }, ` ${count}`) : null));
    toc.append(a);
  };
  const entries = Object.entries(data);
  const notes = entries.filter(([k]) => k.startsWith('_'));
  // 맨 위 단계의 낱개 값(보훈대상·장애여부 등)은 한 카드에 모은다
  const loose = entries.filter(([k, v]) => !k.startsWith('_') && isScalar(v));
  let looseDone = false;
  for (const [k, v] of entries) {
    if (k.startsWith('_')) continue;
    if (isScalar(v)) {
      if (looseDone) continue;
      looseDone = true;
      const grid = h('div', { class: 'grid' }, ...loose.map(([lk, lv]) => field([lk], lk, lv as string, true)));
      root.append(h('section', { class: 'card', id: 'sec-etc' }, h('h2', {}, '그 밖의 항목'), grid));
      toc.append(h('a', { href: '#sec-etc', 'data-key': '' }, h('span', {}, '그 밖의 항목'), h('span', { class: 'e' })));
    } else if (Array.isArray(v)) card(k, k, listKind(v, k, true) === 'strings' ? '' : `${v.length}개`, list([k], k, v, true));
    else card(k, k, '', objectGrid([k], v));
  }
  if (notes.length) {
    const grid = h('div', { class: 'grid' }, ...notes.map(([k, v]) => (isScalar(v) ? field([k], k, v, false) : h('div', { class: 'field wide' }, h('label', { class: 'lab' }, k), h('pre', { class: 'small' }, JSON.stringify(v, null, 2))))));
    root.append(h('section', { class: 'card', id: 'sec-notes' }, h('h2', {}, '메모', h('span', { class: 'n' }, '지원서에는 쓰이지 않아요')), grid));
  }
  if (!entries.length && loaded) root.append(h('p', { class: 'hint' }, '프로필이 비어 있어요. [JSON]을 눌러 내용을 붙여 넣거나, 채우기 중에 Claude가 묻는 질문에 답하면서 채워 갈 수 있어요.'));
  touched();
  applyFilter();
  window.scrollTo(0, keep);
}

function focusPath(label: string): void {
  const el = document.querySelector<HTMLElement>(`[data-path="${CSS.escape(label)}"]`);
  if (!el) return;
  for (let d = el.closest<HTMLDetailsElement>('details.item'); d; d = d.parentElement?.closest<HTMLDetailsElement>('details.item') ?? null) d.open = true;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
}

// ── 찾기·빈 항목만 ──
function applyFilter(): void {
  const q = $<HTMLInputElement>('search').value.trim().toLowerCase();
  const onlyEmpty = $<HTMLInputElement>('only-empty').checked;
  const active = !!q || onlyEmpty;
  for (const f of document.querySelectorAll<HTMLElement>('#sections .field, #sections tr.frow')) {
    if (!f.dataset.path) {
      f.classList.toggle('hide', active); // "+ 칸 추가" 줄
      continue;
    }
    const inputs = Array.from(f.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'));
    const text = `${f.dataset.path} ${inputs.map((i) => i.value).join(' ')}`.toLowerCase();
    const empty = f.classList.contains('empty') || !!f.querySelector('td.empty');
    f.classList.toggle('hide', (!!q && !text.includes(q)) || (onlyEmpty && !empty));
  }
  // 보이는 칸이 없는 상자는 숨기고, 찾는 중에는 접힌 항목을 펼친다
  for (const box of Array.from(document.querySelectorAll<HTMLElement>('#sections .sub, #sections details.item, #sections .card')).reverse()) {
    const any = !!box.querySelector('.field[data-path]:not(.hide), tr.frow:not(.hide)');
    box.classList.toggle('hide', active && !any);
    if (active && any && box instanceof HTMLDetailsElement) box.open = true;
  }
  for (const add of document.querySelectorAll<HTMLElement>('#sections button.add')) add.closest('.row')?.classList.toggle('hide', active);
}

$('search').addEventListener('input', applyFilter);
$('only-empty').addEventListener('change', () => {
  if (!$<HTMLInputElement>('only-empty').checked) render();
  else applyFilter();
});

let emptyCursor = -1;
$('next-empty').addEventListener('click', () => {
  const all = emptyPaths(data);
  if (!all.length) return;
  emptyCursor = (emptyCursor + 1) % all.length;
  const p = all[emptyCursor];
  // 표(스킬)는 줄 단위로 표시돼 있다
  const label = pathLabel(p);
  if (document.querySelector(`[data-path="${CSS.escape(label)}"]`)) focusPath(label);
  else focusPath(pathLabel(p.slice(0, -1)));
});

// ── JSON 원문 ──
$('raw-toggle').addEventListener('click', () => {
  const raw = $('raw');
  raw.hidden = !raw.hidden;
  $('sections').hidden = !raw.hidden;
  $('toc').style.visibility = raw.hidden ? '' : 'hidden';
  $('raw-toggle').textContent = raw.hidden ? 'JSON' : '화면으로';
  if (!raw.hidden) {
    $<HTMLTextAreaElement>('raw-text').value = JSON.stringify(data, null, 2);
    $('raw-msg').textContent = '';
  }
});
$('raw-apply').addEventListener('click', () => {
  try {
    const v = JSON.parse($<HTMLTextAreaElement>('raw-text').value) as Json;
    if (!isObj(v)) throw new Error('맨 바깥은 { } 객체여야 해요');
    data = v;
    $('raw-toggle').click();
    render();
    toast('적용했어요. 저장을 눌러야 파일에 반영돼요.');
  } catch (e) {
    $('raw-msg').textContent = `JSON 오류: ${e instanceof Error ? e.message : String(e)}`;
  }
});

// ── 불러오기·저장 ──
function load(): void {
  setMsg('불러오는 중…');
  toHost({ type: 'profile-get' });
}

/** 저장을 보낸 시점의 내용 (저장 확인이 오기 전에 더 고칠 수 있어서, 확인이 오면 이것을 기준으로 삼는다) */
let pendingSave: string | undefined;

function save(): void {
  if (!loaded || !dirty()) return;
  pendingSave = JSON.stringify(data);
  setMsg('저장 중…');
  toHost({ type: 'profile-save', profile: data });
}

$('save').addEventListener('click', save);
$('reload').addEventListener('click', () => {
  if (dirty() && !confirm('저장 안 한 변경을 버리고 파일에서 다시 불러올까요?')) return;
  load();
});
document.addEventListener('keydown', (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
    ev.preventDefault();
    save();
  }
});
window.addEventListener('beforeunload', (ev) => {
  if (dirty()) ev.preventDefault();
});

function onEvent(e: PanelEvent): void {
  if (e.t === 'host-down') {
    banner(`호스트에 연결하지 못했어요${e.error ? `: ${e.error}` : ''}.\n사이드패널의 [진행] 탭에서 연결 상태를 확인해 주세요.`, true);
    return;
  }
  if (e.t !== 'host') return;
  const m = e.msg;
  if (m.type === 'profile') {
    // 사이드패널이 불러온 것도 같이 온다: 고치는 중이면 덮어쓰지 않는다
    if (loaded && dirty()) return;
    data = isObj(m.profile as Json) ? (m.profile as Obj) : {};
    savedText = JSON.stringify(data);
    loaded = true;
    $('path').textContent = m.path;
    banner(m.error ? `프로필을 읽지 못했어요: ${m.error}` : '', true);
    setMsg('');
    render();
  } else if (m.type === 'profile-saved') {
    if (m.ok) {
      savedText = pendingSave ?? JSON.stringify(data);
      setMsg('저장했어요', 'ok');
      toast('저장했어요');
      banner('');
      touched();
    } else {
      setMsg('저장 안 됨', 'err');
      banner(`저장하지 못했어요: ${m.error ?? ''}`, true);
    }
    pendingSave = undefined;
  }
}

connect();
load();
