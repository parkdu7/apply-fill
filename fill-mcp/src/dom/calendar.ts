// Ark UI(Zag.js) DatePicker 다루기 — 그리팅(greetinghr) 지원서의 날짜 칸.
// 칸 자리에는 버튼(aria-label "Open calendar", 글자는 값 또는 "날짜 선택")만 있고 입력 칸은 달력 팝업 안에 있다.
// 글자를 써 넣어도 값이 확정되지 않아서 달력의 칸을 눌러 고른다 (antd DatePicker와 같은 방식).
// Escape는 쓰지 않는다 (fill.ts 참고): 닫을 때는 여는 버튼을 한 번 더 누른다.
import { clean, digits, fireInput, pointerClick, setNativeValue, textOf, visible, waitFor } from './util.js';

const part = (name: string) => `[data-scope="date-picker"][data-part="${name}"]`;
export const CAL_TRIGGER = part('trigger');
/** 달력 팝업 (안의 입력 칸·날짜 칸·넘김 버튼은 따로 읽지 않는다) */
export const CAL_CONTENT = part('content');
const CAL_INPUT = part('input');
const CELL = part('table-cell-trigger');

type View = 'day' | 'month' | 'year';

export interface CalDate {
  y: string;
  m?: string;
  d?: string;
}

export interface CalResult {
  /** 고른 뒤 칸에 보이는 값 */
  value?: string;
  fail?: string;
  /** 달력을 여는 버튼이 없는 칸: 글자 입력으로 넣어야 한다 */
  noTrigger?: boolean;
}

export function isCalTrigger(el: Element): boolean {
  return el.matches(CAL_TRIGGER);
}

export function isCalInput(el: Element): el is HTMLInputElement {
  return el instanceof HTMLInputElement && el.matches(CAL_INPUT);
}

/** 같은 달력의 다른 부분: id가 "datepicker:{id}:trigger", "datepicker:{id}:content"처럼 짝을 이룬다 */
function sibling(el: Element, name: string): HTMLElement | null {
  const m = /^(.*):(?:trigger|content|control|positioner|input(?::\d+)?)$/.exec(el.id);
  return m ? document.getElementById(`${m[1]}:${name}`) : null;
}

function triggerFor(el: HTMLElement): HTMLElement | null {
  if (isCalTrigger(el)) return el;
  const near = el.closest(part('control'))?.querySelector<HTMLElement>(CAL_TRIGGER) ?? el.closest(part('root'))?.querySelector<HTMLElement>(CAL_TRIGGER);
  if (near) return near;
  const content = el.closest<HTMLElement>(CAL_CONTENT);
  const byControls = content?.id ? document.querySelector<HTMLElement>(`${CAL_TRIGGER}[aria-controls="${CSS.escape(content.id)}"]`) : null;
  return byControls ?? sibling(content ?? el, 'trigger');
}

function contentFor(trigger: HTMLElement): HTMLElement | null {
  const id = trigger.getAttribute('aria-controls');
  return (id ? document.getElementById(id) : null) ?? sibling(trigger, 'content') ?? trigger.closest(part('root'))?.querySelector<HTMLElement>(CAL_CONTENT) ?? null;
}

function isOpen(content: HTMLElement | null): content is HTMLElement {
  return !!content && !content.hidden && content.getAttribute('data-state') !== 'closed' && visible(content);
}

/** 칸 자리에 입력 칸이 같이 있는 구성이면 그 입력 칸 (그때는 입력 칸이 칸이고 버튼은 그 일부) */
export function calOuterInput(trigger: HTMLElement): HTMLInputElement | null {
  const box = trigger.closest(part('control')) ?? trigger.closest(part('root'));
  const inputs = Array.from(box?.querySelectorAll<HTMLInputElement>(CAL_INPUT) ?? []);
  return inputs.find((i) => !i.closest(CAL_CONTENT) && visible(i)) ?? null;
}

/** 버튼만 있는 달력 칸의 값. 비어 있으면 안내문("날짜 선택")이 보인다 */
export function calTriggerValue(trigger: HTMLElement): string {
  if (trigger.hasAttribute('data-placeholder-shown')) return '';
  const t = clean(textOf(trigger, 60));
  return /\d/.test(t) ? t : '';
}

/** 열려 있는 달력 팝업을 닫는다 (화면을 가리고, 안의 칸이 입력 칸처럼 읽힌다). 늘 펼쳐 둔(inline) 달력은 그대로 둔다 */
export async function closeOpenCals(): Promise<void> {
  for (const content of Array.from(document.querySelectorAll<HTMLElement>(CAL_CONTENT))) {
    if (!isOpen(content) || content.hasAttribute('data-inline')) continue;
    const trigger = triggerFor(content);
    if (trigger) await close(trigger, content);
  }
}

async function close(trigger: HTMLElement, content: HTMLElement): Promise<void> {
  if (!isOpen(content)) return;
  pointerClick(trigger);
  await waitFor(() => !isOpen(content), 500);
}

// ---------- 달력 읽기 ----------

/** 지금 보이는 달력(일·월·연)과 그 상자. data-view가 없는 버전은 칸 모양으로 판단한다 */
function currentView(content: HTMLElement): { name: View; box: HTMLElement } | null {
  const views = Array.from(content.querySelectorAll<HTMLElement>(part('view')));
  const box = views.find((v) => !v.hidden && visible(v)) ?? content;
  const cells = cellsOf(box);
  if (!cells.length) return null;
  const marked = box.getAttribute('data-view') ?? cells[0].getAttribute('data-view');
  if (marked === 'day' || marked === 'month' || marked === 'year') return { name: marked, box };
  const name: View = cells.some((c) => dayOf(c)) ? 'day' : cells.length === 12 ? 'month' : 'year';
  return { name, box };
}

/** 보이는 달력의 칸 (다른 보기의 칸은 숨겨져 있다) */
function cellsOf(box: HTMLElement): HTMLElement[] {
  return Array.from(box.querySelectorAll<HTMLElement>(CELL)).filter((c) => visible(c));
}

const YEAR = /(?:19|20)\d{2}/;

/** 연 칸의 연도: data-value, 없으면 aria-label·글자 */
function yearOf(cell: HTMLElement): number {
  const m = YEAR.exec(`${cell.getAttribute('data-value') ?? ''} ${cell.getAttribute('aria-label') ?? ''} ${textOf(cell, 12)}`);
  return m ? Number(m[0]) : 0;
}

function blocked(cell: HTMLElement): boolean {
  return cell.hasAttribute('data-disabled') || cell.hasAttribute('data-unavailable') || cell.getAttribute('aria-disabled') === 'true';
}

/** 날짜 칸의 날짜 "YYYY-MM-DD": data-value, 없으면 aria-label("2026년 6월 12일 금요일") */
function dayOf(cell: HTMLElement): string {
  const v = cell.getAttribute('data-value') ?? '';
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const m = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(cell.getAttribute('aria-label') ?? '');
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}

/** 월 달력이 보여 주는 연도: 칸의 aria-label("2021년 4월"), 없으면 머리글 글자 */
function yearOfMonthView(box: HTMLElement, cells: HTMLElement[]): number | null {
  for (const c of cells) {
    const m = YEAR.exec(c.getAttribute('aria-label') ?? '');
    if (m) return Number(m[0]);
  }
  const head = box.querySelector(part('view-control')) ?? box.querySelector(part('range-text'));
  const m = YEAR.exec(textOf(head, 60));
  return m ? Number(m[0]) : null;
}

function navButton(box: HTMLElement, name: 'prev-trigger' | 'next-trigger' | 'view-trigger'): HTMLButtonElement | null {
  const b = Array.from(box.querySelectorAll<HTMLButtonElement>(part(name))).find((x) => visible(x));
  return b && !b.disabled && !b.hasAttribute('data-disabled') ? b : null;
}

/** 달력이 지금 보여 주는 것 (눌렀더니 바뀌었는지 볼 때) */
function signature(content: HTMLElement): string {
  const v = currentView(content);
  if (!v) return '';
  const cells = cellsOf(v.box);
  const first = cells[0];
  return `${v.name}|${cells.length}|${first?.getAttribute('data-value') ?? ''}|${first?.getAttribute('aria-label') ?? ''}|${textOf(v.box.querySelector(part('view-control')), 40)}`;
}

/** 팝업 안 입력 칸의 예시("2026. 12. 05")와 같은 모양으로 날짜를 쓴다 */
function likePlaceholder(placeholder: string, p: CalDate): string | null {
  const groups = placeholder.match(/\d+/g);
  if (!groups || groups[0].length !== 4 || groups.length < 2 || groups.length > 3) return null;
  const vals = [p.y, p.m, p.d];
  if (vals.slice(0, groups.length).some((v) => !v)) return null;
  let i = 0;
  return placeholder.replace(/\d+/g, () => vals[i++] ?? '');
}

// ---------- 달력으로 고르기 ----------

const MAX_STEPS = 900;
const TIME_LIMIT = 25_000;

/**
 * 달력을 열어 연도 → 월 → 일을 눌러 고른다.
 * 1) 팝업 안에 입력 칸이 있으면 날짜를 써 넣어 그 달로 바로 옮긴다 (안 옮겨져도 괜찮다: 아래에서 넘긴다).
 * 2) 보기 전환 버튼이 있으면 월·연 달력으로 올라가고, 없으면 이전/다음 버튼으로 넘긴다.
 * 3) 날짜 칸(월만 고르는 달력은 월 칸)을 누르면 값이 확정되고 팝업이 닫힌다.
 */
export async function fillCal(el: HTMLElement, p: CalDate): Promise<CalResult> {
  const trigger = triggerFor(el);
  if (!trigger) return { noTrigger: true };
  if (!p.m) return { fail: '달력 칸이에요 — 날짜를 YYYY-MM-DD(월만 고르는 칸은 YYYY-MM)로 보내 주세요' };
  let content = contentFor(trigger);
  if (!isOpen(content)) {
    pointerClick(trigger);
    content = (await waitFor(() => {
      const c = contentFor(trigger);
      return isOpen(c) && currentView(c) ? c : null;
    }, 1200)) ?? null;
  }
  if (!isOpen(content)) return { fail: '달력이 열리지 않음 — 화면에서 직접 골라야 할 수 있어요' };
  const popup = content;
  const fail = async (why: string): Promise<CalResult> => {
    await close(trigger, popup);
    return { fail: why };
  };
  const ym = `${p.y}-${p.m}`;
  const target = p.d ? `${ym}-${p.d}` : ym;

  // 1) 써 넣어서 그 달로 옮기기 (먼 날짜를 한 달씩 넘기지 않으려고)
  const typed = Array.from(popup.querySelectorAll<HTMLInputElement>(CAL_INPUT)).find((i) => visible(i) && !i.readOnly && !i.disabled) ?? (isCalInput(el) ? el : undefined);
  const text = typed && likePlaceholder(typed.placeholder, p);
  if (typed && text) {
    const before = signature(popup);
    setNativeValue(typed, text);
    fireInput(typed, text);
    await waitFor(() => !isOpen(popup) || signature(popup) !== before, 250);
  }

  const started = Date.now();
  let picked = false;
  for (let step = 0; step < MAX_STEPS && isOpen(popup); step++) {
    if (Date.now() - started > TIME_LIMIT) return fail(`달력을 ${target}까지 넘기다가 시간이 다 됐어요 — 화면에서 직접 골라 주세요`);
    const view = currentView(popup);
    if (!view) return fail('달력 모양을 읽지 못했어요 — 화면에서 직접 골라 주세요');
    const cells = cellsOf(view.box);
    const before = signature(popup);
    let press: HTMLElement | null = null;
    let last = false;

    if (view.name === 'day') {
      if (!p.d) return fail(`달력이 일까지 고르는 칸이에요 — ${ym}-DD처럼 일까지 넣어 다시 보내 주세요`);
      const inMonth = cells.filter((c) => !c.hasAttribute('data-outside-range') && dayOf(c));
      const days = inMonth.map(dayOf).sort();
      if (!days.length) return fail('달력의 날짜를 읽지 못했어요 — 화면에서 직접 골라 주세요');
      const hit = inMonth.find((c) => dayOf(c) === target);
      if (hit) {
        if (blocked(hit)) return fail(`달력에서 ${target}은(는) 고를 수 없게 막혀 있어요 (사이트가 허용하는 날짜 범위 밖)`);
        press = hit;
        last = true;
      } else {
        const back = target < days[0];
        const edge = back ? days[0] : days[days.length - 1];
        const apart = Math.abs((Number(p.y) - Number(edge.slice(0, 4))) * 12 + Number(p.m) - Number(edge.slice(5, 7)));
        press = (apart > 12 ? navButton(view.box, 'view-trigger') : null) ?? navButton(view.box, back ? 'prev-trigger' : 'next-trigger');
      }
    } else if (view.name === 'month') {
      const year = yearOfMonthView(view.box, cells);
      if (year === null) return fail('달력의 연도를 읽지 못했어요 — 화면에서 직접 골라 주세요');
      if (year === Number(p.y)) {
        const hit = cells.find((c) => Number(c.getAttribute('data-value')) === Number(p.m)) ?? (cells.length === 12 ? cells[Number(p.m) - 1] : undefined);
        if (!hit) return fail(`달력에서 ${ym}을(를) 찾지 못했어요 — 화면에서 직접 골라 주세요`);
        if (blocked(hit)) return fail(`달력에서 ${ym}은(는) 고를 수 없게 막혀 있어요 (사이트가 허용하는 날짜 범위 밖)`);
        press = hit;
        last = !p.d;
      } else {
        const back = Number(p.y) < year;
        press = (Math.abs(Number(p.y) - year) > 3 ? navButton(view.box, 'view-trigger') : null) ?? navButton(view.box, back ? 'prev-trigger' : 'next-trigger');
      }
    } else {
      const years = cells.map(yearOf).filter((n) => n > 0);
      if (!years.length) return fail('달력의 연도를 읽지 못했어요 — 화면에서 직접 골라 주세요');
      const hit = cells.find((c) => yearOf(c) === Number(p.y));
      if (hit) {
        if (blocked(hit)) return fail(`달력에서 ${p.y}년은 고를 수 없게 막혀 있어요 (사이트가 허용하는 날짜 범위 밖)`);
        press = hit;
      } else press = navButton(view.box, Number(p.y) < Math.min(...years) ? 'prev-trigger' : 'next-trigger');
    }

    if (!press) return fail(`달력을 ${target}(으)로 넘기지 못했어요 (넘김 버튼이 막혀 있어요 — 고를 수 있는 범위 밖일 수 있어요)`);
    pointerClick(press);
    picked = last;
    const moved = await waitFor(() => !isOpen(popup) || signature(popup) !== before || (last && press!.hasAttribute('data-selected')), 600, 15);
    if (last) break;
    if (!moved) return fail(`달력을 ${target}(으)로 넘기지 못했어요 (눌러도 달력이 바뀌지 않아요)`);
  }

  // 3) 고르면 닫히는 달력이 대부분이다. 열어 둔 채로 두는 설정이면 닫아 준다
  if (picked && !(await waitFor(() => !isOpen(popup), 700))) await close(trigger, popup);
  const read = () => (isCalInput(el) && !el.closest(CAL_CONTENT) ? el.value : calTriggerValue(trigger) || (calOuterInput(trigger)?.value ?? ''));
  const ok = (v: string) => digits(v).startsWith(p.y + p.m);
  await waitFor(() => ok(read()), 500);
  const value = clean(read());
  if (!ok(value)) {
    if (isOpen(popup)) await close(trigger, popup);
    return { fail: `달력에서 ${target}을(를) 눌렀지만 칸 값이 "${value}"예요 — 화면에서 확인해 주세요` };
  }
  return { value };
}
