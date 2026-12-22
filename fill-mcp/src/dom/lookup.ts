// 검색 팝업(학교·전공·자격증·회사 검색 등) 안에서 쓰는 함수.
// 검색어를 넣어 검색하고, 결과 줄을 읽고, 그중 하나를 누른다. 어느 줄을 고를지는 Node 쪽(match.ts)이 정한다.
// 검색 화면은 세 군데에 뜬다: 새 창(문서 전체), 페이지 안에 새로 나타난 레이어, aria로 표시된 모달.
import { BLOCKED_BUTTON, SEARCH_BUTTON } from './safety.js';
import { clean, fireChange, fireInput, fireKeyup, pointerClick, precedes, pressEnter, setNativeValue, textOf, visible } from './util.js';

/** window: 문서 전체가 검색 화면(새 창·새 iframe) / new: lookupArm 뒤에 새로 나타난 것 / modal: 열려 있는 모달 */
export type LookupMode = 'window' | 'new' | 'modal';

export interface LookupState {
  found: boolean;
  title: string;
  hasInput: boolean;
  /** 결과 줄 (칸이 여러 개면 " / "로 이음), 최대 40줄 */
  results: string[];
  total: number;
  /** "검색된 내용이 없습니다" 같은 안내 */
  notice?: string;
  /** 줄을 고른 뒤 눌러야 닫히는 버튼 (선택·확인·적용) */
  confirm?: string;
  /** 마지막 lookupSearch 뒤에 새로 그려진 결과(또는 "없음" 안내)다 */
  fresh?: boolean;
}

const TEXT_INPUT = 'input:not([type]), input[type="text"], input[type="search"]';
const LAYER =
  '[role="dialog"], dialog[open], [aria-modal="true"], [class*="layer" i], [class*="popup" i], [class*="modal" i], [class*="dialog" i], [id*="layer" i], [id*="popup" i], [id*="modal" i]';
/** 결과가 아닌 것: 검색·닫기·쪽 번호 같은 조작 버튼 */
const CONTROL_WORD = /^(검색|조회|찾기|닫기|취소|확인|선택|선택\s*완료|적용|이전|다음|처음|마지막|끝|맨\s*앞|맨\s*뒤|prev|next|close|x|\d{1,3}|[<>«»‹›]+)$/i;
const RESET_WORD = /삭제|초기화|지우기|reset|clear/i;
/** 검색 화면 안에서 고른 줄을 확정하는 버튼. 이 낱말과 정확히 같을 때만 누른다 ("선택 완료"는 제출 차단 낱말과 겹쳐도 여기서는 안전) */
const CONFIRM_WORD = /^(선택|선택\s*완료|확인|적용)$/;
/** 주소 창 안에서 상세주소까지 넣은 뒤 누르는 버튼 (그 창 안의 버튼만 본다: 지원서 저장이 아니다) */
const SAVE_WORD = /^(저장|저장하기|입력|입력\s*완료|주소\s*입력)$/;
const NO_RESULT = /[^.。\n]{0,40}(검색|조회)[^.。\n]{0,14}(없습니다|없어요|없음|존재하지)[^.。\n]{0,10}|no (results|data)[^.\n]{0,20}/i;
/** 어느 줄을 고를지는 Node 쪽이 정하므로 넉넉히 읽는다 (LLM에게 줄 때는 드라이버가 줄인다) */
const MAX_RESULTS = 300;
const CLOSE_WORD = /^(닫기|취소|close|x|×|✕)$/i;
/** 마지막 검색 직전에 있던 결과 줄·안내 요소: 검색 뒤에도 그대로면 아직 응답이 안 온 것 */
let stale = new WeakSet<Element>();

/**
 * 검색 창에서 뜨는 알림창("검색어를 2자 이상 입력하세요" 등)이 창을 멈추지 않게, 잠깐 "에이전트 동작 중"으로 표시한다.
 * 확장의 확인창 shim이 이 표시를 보고 대신 처리하고 기록한다. 지원서 탭은 이미 표시돼 있어서 건드리지 않는다.
 */
let agentTimer: number | undefined;
function markAgent(): void {
  const root = document.documentElement;
  if (root.dataset.clfAgent === '1' && agentTimer === undefined) return;
  root.dataset.clfAgent = '1';
  clearTimeout(agentTimer);
  agentTimer = window.setTimeout(() => {
    agentTimer = undefined;
    delete root.dataset.clfAgent;
  }, 4000);
}

function usableInput(el: HTMLInputElement): boolean {
  return visible(el) && !el.disabled && !el.readOnly;
}

/** 검색 화면이 뜨기 전에 지금 보이는 입력 칸·레이어를 표시해 둔다 (그 뒤 새로 나타난 것을 검색 화면으로 본다) */
export function lookupArm(): number {
  let n = 0;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(`${TEXT_INPUT}, ${LAYER}`))) {
    if (visible(el)) {
      el.dataset.clfSeen = '1';
      n++;
    } else delete el.dataset.clfSeen;
  }
  return n;
}

function topModal(): HTMLElement | null {
  const list = Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"], dialog[open], [role="dialog"], [role="alertdialog"]')).filter((d) => visible(d));
  return list[list.length - 1] ?? null;
}

/** 검색 화면의 뿌리 요소 */
function surface(mode: LookupMode): HTMLElement | null {
  if (mode === 'window') return document.body;
  if (mode === 'modal') return topModal();
  // 새로 나타난 레이어 중 입력 칸이나 누를 것이 있는 가장 바깥 것 (검색 칸과 결과를 함께 담은 상자)
  const layers = Array.from(document.querySelectorAll<HTMLElement>(LAYER)).filter((l) => l.dataset.clfSeen !== '1' && visible(l));
  const withStuff = layers.filter((l) => l.querySelector(`${TEXT_INPUT}, [onclick], a, button`));
  if (withStuff.length) return withStuff.find((l) => !withStuff.some((o) => o !== l && o.contains(l))) ?? withStuff[0];
  // 레이어 표시가 없으면: 새로 나타난 검색 칸을 감싼 상자
  const input = Array.from(document.querySelectorAll<HTMLInputElement>(TEXT_INPUT)).find((i) => i.dataset.clfSeen !== '1' && usableInput(i));
  if (!input) return null;
  let box: HTMLElement = input.form ?? input.parentElement ?? input;
  for (let a = input.parentElement, i = 0; a && a !== document.body && i < 8; a = a.parentElement, i++) {
    const pos = getComputedStyle(a).position;
    box = a;
    if (pos === 'fixed' || pos === 'absolute') break;
    // 원래 있던 칸까지 감싸면 너무 넓다
    if (a.parentElement?.querySelector(`[data-clf-seen="1"]:is(${TEXT_INPUT})`)) break;
  }
  return box;
}

function searchInput(root: HTMLElement): HTMLInputElement | null {
  const inputs = Array.from(root.querySelectorAll<HTMLInputElement>(TEXT_INPUT)).filter(usableInput);
  return inputs.find((i) => /search|keyword|query|sch|srch|word|검색|이름|명/i.test(`${i.id} ${i.name} ${i.placeholder} ${i.title} ${i.className}`)) ?? inputs[0] ?? null;
}

function buttonWord(el: HTMLElement): string {
  const img = el instanceof HTMLImageElement ? el : el.querySelector('img');
  return clean(`${el instanceof HTMLInputElement ? el.value : textOf(el, 40)} ${el.getAttribute('title') ?? ''} ${el.getAttribute('aria-label') ?? ''} ${img?.getAttribute('alt') ?? ''}`);
}

const BUTTONISH = 'button, input[type="button"], input[type="submit"], input[type="image"], a, [role="button"], img[onclick], span[onclick]';

/** 검색 칸 옆의 검색 버튼 */
function searchButton(root: HTMLElement, input: HTMLInputElement): HTMLElement | null {
  for (let a: HTMLElement | null = input.parentElement, i = 0; a && i < 5; a = a.parentElement, i++) {
    const found = Array.from(a.querySelectorAll<HTMLElement>(BUTTONISH)).filter(
      (b) => visible(b) && !b.contains(input) && (SEARCH_BUTTON.test(buttonWord(b)) || /search|btn_?sch|srch/i.test(`${b.className} ${b.id}`)) && !RESET_WORD.test(buttonWord(b)),
    );
    if (found.length) return found.find((b) => precedes(input, b)) ?? found[0];
    if (a === root) break;
  }
  const submit = input.form?.querySelector<HTMLElement>('button[type="submit"], input[type="submit"], input[type="image"]');
  return submit && visible(submit) ? submit : null;
}

interface Row {
  row: HTMLElement;
  target: HTMLElement;
  text: string;
}

function rowText(row: HTMLElement): string {
  if (row instanceof HTMLTableRowElement) {
    const cells = Array.from(row.cells)
      .map((c) => textOf(c, 80))
      .filter(Boolean);
    return cells.join(' / ').slice(0, 200);
  }
  // 펼치기 화살표(▼)는 줄 글자가 아니다
  return clean(textOf(row, 160).replace(/[▼▲▾▴]/g, ' '));
}

/** 결과 한 줄을 감싸는 요소 (postcodify는 div 한 덩어리가 한 줄: 우편번호·주소·옛 주소 펼치기) */
const ROW = 'tr, li, [role="option"], [role="row"], dd, .postcodify_search_result, .postcode_search_result';

/**
 * 검색 칸과 검색 버튼을 담은 가장 작은 상자. 없으면 검색 칸이 든 작은 폼.
 * 검색 창 전체가 <form> 하나인 사이트(하나금융TI 주소 창)는 폼을 쓰면 결과 줄까지 다 빠진다.
 */
function searchBar(root: HTMLElement, input: HTMLInputElement): HTMLElement | null {
  const btn = searchButton(root, input);
  if (btn) {
    let a: HTMLElement | null = input.parentElement;
    while (a && !a.contains(btn)) a = a.parentElement;
    return a;
  }
  const form = input.form;
  return form && form.querySelectorAll(BUTTONISH).length <= 4 ? form : input.parentElement;
}

/** 누르면 고르는 결과 줄: onclick·링크·버튼·라디오가 있거나 손가락 커서가 뜨는 줄 */
function resultRows(root: HTMLElement, input: HTMLInputElement | null): Row[] {
  const explicit = Array.from(root.querySelectorAll<HTMLElement>('[onclick], a, button, [role="option"], input[type="radio"], input[type="button"]'));
  const pointer = Array.from(root.querySelectorAll<HTMLElement>('td, li, tr, dd, p, label, span, div'))
    .slice(0, 3000)
    .filter((e) => getComputedStyle(e).cursor === 'pointer' && (!e.parentElement || getComputedStyle(e.parentElement).cursor !== 'pointer'));
  const bar = input ? searchBar(root, input) : null;
  const out = new Map<HTMLElement, Row>();
  for (const el of [...explicit, ...pointer]) {
    if (!visible(el) || (el as HTMLButtonElement).disabled || (input && (el === input || el.contains(input)))) continue;
    if (el.closest('[class*="paging" i], [class*="pagination" i], [class*="pager" i], header, footer')) continue;
    if (el instanceof HTMLAnchorElement && !el.hasAttribute('onclick')) {
      // 다른 페이지로 가는 링크는 결과가 아니다
      const href = (el.getAttribute('href') ?? '').trim().toLowerCase();
      if (href && !href.startsWith('#') && !href.startsWith('javascript:')) continue;
    }
    let row = el.closest<HTMLElement>(ROW) ?? el;
    if (!root.contains(row) || row === root) row = el;
    if (input && row.contains(input)) continue;
    // 검색 줄 안의 버튼(검색·초기화)은 결과가 아니다
    if (bar && bar.contains(el) && !el.closest('tr, li')) continue;
    if (row instanceof HTMLTableRowElement && row.querySelector('th') && !row.querySelector('td')) continue;
    const own = buttonWord(el);
    const text = rowText(row);
    if (!text || CONTROL_WORD.test(text) || CONTROL_WORD.test(own)) continue;
    if (el.matches('button, input[type="button"], a, [role="button"]') && (BLOCKED_BUTTON.test(own) || RESET_WORD.test(own) || SEARCH_BUTTON.test(own))) continue;
    if (out.has(row)) continue;
    const radio = row.querySelector<HTMLElement>('input[type="radio"]');
    out.set(row, { row, target: radio ?? el, text });
  }
  return [...out.values()];
}

function confirmButton(root: HTMLElement, withSave = false): HTMLElement | null {
  const word = (b: HTMLElement) => CONFIRM_WORD.test(buttonWord(b)) || (withSave && SAVE_WORD.test(buttonWord(b)));
  return Array.from(root.querySelectorAll<HTMLElement>(BUTTONISH)).find((b) => visible(b) && !(b as HTMLButtonElement).disabled && word(b)) ?? null;
}

/** "검색된 내용이 없습니다" 안내가 든 가장 안쪽 요소 */
function noticeElement(root: HTMLElement): HTMLElement | null {
  if (!NO_RESULT.test(root.textContent ?? '')) return null;
  let el = root;
  for (;;) {
    const child = Array.from(el.children).find((c): c is HTMLElement => c instanceof HTMLElement && visible(c) && NO_RESULT.test(c.textContent ?? ''));
    if (!child) return el;
    el = child;
  }
}

export function lookupState(mode: LookupMode): LookupState {
  const root = surface(mode);
  if (!root) return { found: false, title: '', hasInput: false, results: [], total: 0 };
  const input = searchInput(root);
  const rows = resultRows(root, input);
  const title = clean(textOf(root.querySelector('h1, h2, h3, h4, [class*="title" i], caption, legend'), 40)) || clean(document.title).slice(0, 40);
  const st: LookupState = { found: !!input || rows.length > 0, title, hasInput: !!input, results: rows.slice(0, MAX_RESULTS).map((r) => r.text), total: rows.length };
  const none = rows.length ? null : noticeElement(root);
  const status = rows.length ? null : Array.from(root.querySelectorAll<HTMLElement>('[class*="search_status" i]')).find((e) => visible(e) && textOf(e, 10));
  if (status && !none) st.notice = textOf(status, 120);
  else if (none && none !== root) st.notice = textOf(none, 80);
  else if (none) st.notice = clean(NO_RESULT.exec(textOf(root, 3000))?.[0] ?? '') || undefined;
  if (rows.length) st.fresh = !rows.some((r) => stale.has(r.row));
  else if (none) st.fresh = !stale.has(none);
  else if (status) st.fresh = !stale.has(status);
  const confirm = confirmButton(root);
  if (confirm) st.confirm = buttonWord(confirm);
  return st;
}

/** 도로명과 건물번호(읍면동과 지번)를 따로 받는 주소 창의 번호 칸: [본번, 부번] */
const NUMBER_HINT = /건물\s*번호|지번|번지|본번|부번|앞자리|뒷자리|bldg_?(no|num)|bobn|sbbn/i;

function numberInputs(root: HTMLElement, search: HTMLInputElement): HTMLInputElement[] {
  return Array.from(root.querySelectorAll<HTMLInputElement>(TEXT_INPUT))
    .filter((i) => i !== search && usableInput(i))
    .filter((i) => NUMBER_HINT.test(`${i.name} ${i.id} ${i.placeholder} ${i.title} ${i.getAttribute('aria-label') ?? ''} ${Array.from(i.labels ?? []).map((l) => l.textContent).join(' ')}`))
    .slice(0, 2);
}

/** "경기도 성남시 분당구 행복로 18-2" → 도로명 "행복로", 번호 18·2. 번호가 없으면 undefined */
function splitRoad(query: string): { road: string; main: string; sub: string } | undefined {
  const m = /(?:^|\s)([^\s]*(?:로|길|동|리|가|읍|면))\s*(\d+)(?:\s*-\s*(\d+))?(?=$|[\s,(])/.exec(query.trim());
  return m ? { road: m[1], main: m[2], sub: m[3] ?? '' } : undefined;
}

function typeInto(input: HTMLInputElement, value: string): void {
  input.focus();
  setNativeValue(input, value);
  fireInput(input, value);
  fireChange(input);
  fireKeyup(input);
}

/** 검색어를 넣고 검색한다 (검색 버튼 → 폼 제출 → Enter). 검색 칸이 없으면 false */
export function lookupSearch(mode: LookupMode, query: string): boolean {
  const root = surface(mode);
  const input = root && searchInput(root);
  if (!root || !input) return false;
  markAgent();
  stale = new WeakSet<Element>();
  for (const r of resultRows(root, input)) stale.add(r.row);
  const none = noticeElement(root);
  if (none) stale.add(none);
  for (const e of Array.from(root.querySelectorAll('[class*="search_status" i]'))) stale.add(e);
  const numbers = numberInputs(root, input);
  const split = numbers.length ? splitRoad(query) : undefined;
  // 앞 검색에서 남은 번호가 있으면 결과가 좁아지니 번호가 없는 검색어면 비운다
  numbers.forEach((n, i) => typeInto(n, (i === 0 ? split?.main : split?.sub) ?? ''));
  typeInto(input, split?.road ?? query);
  const btn = searchButton(root, input);
  if (btn) pointerClick(btn);
  else if (input.form) input.form.requestSubmit();
  else pressEnter(input);
  return true;
}

/** 결과 줄을 누른다. 그사이 목록이 바뀌었으면 같은 글자의 줄을 찾아 누른다 */
export function lookupPick(mode: LookupMode, index: number, text: string): boolean {
  const root = surface(mode);
  if (!root) return false;
  const rows = resultRows(root, searchInput(root));
  const r = rows[index]?.text === text ? rows[index] : rows.find((x) => x.text === text);
  if (!r) return false;
  markAgent();
  if (r.target instanceof HTMLInputElement && r.target.type === 'radio') r.target.click();
  else pointerClick(r.target);
  return true;
}

/** 줄을 고른 뒤 "선택/확인/적용"을 눌러야 닫히는 검색 화면 */
export function lookupConfirm(mode: LookupMode, withSave = false): boolean {
  const root = surface(mode);
  // 새 창·새 iframe 전체가 검색 화면일 때만 문서 전체를 본다. 지원서 문서 자체(window)의 저장은 누르지 않는다
  if (withSave && mode === 'window' && window.top === window && !window.opener) return false;
  const b = root && confirmButton(root, withSave);
  if (!b) return false;
  markAgent();
  pointerClick(b);
  return true;
}

/** 검색 화면을 닫는다 (고르지 않고 그만둘 때): 새 창이면 창을 닫고, 레이어면 닫기 버튼을 누른다 */
export function lookupClose(mode: LookupMode): boolean {
  if (mode === 'window') {
    // 스크립트로 연 창만 닫힌다 (사용자가 연 탭은 브라우저가 무시한다)
    (window.top ?? window).close();
    return true;
  }
  const root = surface(mode);
  if (!root) return false;
  const close = Array.from(root.querySelectorAll<HTMLElement>(`${BUTTONISH}, [class*="close" i]`)).find(
    (b) => visible(b) && (CLOSE_WORD.test(buttonWord(b)) || /close|닫기/i.test(`${b.className} ${b.getAttribute('aria-label') ?? ''} ${b.getAttribute('title') ?? ''}`)),
  );
  if (close) pointerClick(close);
  else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
  return !!close;
}

const DETAIL_HINT = /상세|나머지|detail|addr_?2|address2/i;

/**
 * 주소 줄을 고른 뒤 검색 창 안에 나타난 상세주소 칸 (하나금융TI: 상세주소를 넣어야 [저장]이 켜진다).
 * filled: 넣음(또는 이미 있음) / need: 칸은 있는데 넣을 글자가 없음 / none: 그런 칸 없음
 */
export function lookupDetail(mode: LookupMode, detail: string): 'filled' | 'need' | 'none' {
  const root = surface(mode);
  if (!root) return 'none';
  const search = searchInput(root);
  const input = Array.from(root.querySelectorAll<HTMLInputElement>(TEXT_INPUT)).find((i) => {
    if (i === search || !usableInput(i)) return false;
    const label = Array.from(i.labels ?? []).map((l) => l.textContent).join(' ');
    const row = i.closest('tr, li, [class*="row" i]');
    const rowLabel = row ? textOf(row.querySelector('th, label, dt, [class*="title" i]'), 20) : '';
    return DETAIL_HINT.test(`${i.name} ${i.id} ${i.className} ${i.placeholder} ${i.title} ${label} ${rowLabel}`);
  });
  if (!input) return 'none';
  // 앞서 넣어 둔 상세주소가 있으면 그대로 저장으로 간다
  if (clean(input.value)) return 'filled';
  if (!clean(detail)) return 'need';
  markAgent();
  input.focus();
  setNativeValue(input, detail);
  fireInput(input, detail);
  fireChange(input);
  fireKeyup(input);
  return 'filled';
}
