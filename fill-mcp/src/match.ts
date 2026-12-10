// 검색 팝업 결과 중 어느 줄을 고를지, 결과가 없을 때 어떤 검색어로 다시 찾을지.
// 사이트마다 이름이 다르게 등록돼 있다 ("고려대학교 세종캠퍼스" ↔ "고려대 세종캠퍼스", 검색은 "고려대"까지만 맞음).

const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** 비교용 이름: 공백·괄호·기호를 빼고 "대학교→대", "고등학교→고", "(주)" 제거 */
export function normName(s: string): string {
  return squash(s)
    .replace(/\(주\)|㈜|주식회사/g, '')
    .replace(/[()[\]{}·,./\-_'"]/g, '')
    .replace(/대학교/g, '대')
    .replace(/고등학교/g, '고');
}

function tokens(wanted: string): string[] {
  return wanted
    .split(/[\s()[\]/,·]+/)
    .map(normName)
    .filter(Boolean);
}

/** cover: 원하는 이름의 조각이 후보에 얼마나 들어 있나 / tight: 후보에 남는 글자가 얼마나 적나 */
function scoreOne(text: string, toks: string[]): number {
  const c = normName(text);
  if (!c || !toks.length) return 0;
  let covered = 0;
  let total = 0;
  let rest = c;
  for (const t of toks) {
    total += t.length;
    const alt = t.replace(/(캠퍼스|캠|분교|본교)$/, '');
    const hit = c.includes(t) ? t : alt.length >= 2 && c.includes(alt) ? alt : '';
    if (!hit) continue;
    covered += t.length;
    rest = rest.replace(hit, '');
  }
  if (!covered) return 0;
  const cover = covered / total;
  const tight = 1 - rest.length / c.length;
  return cover * 0.6 + tight * 0.4 + (cover === 1 ? 0.15 : 0);
}

/** 줄임말: 후보의 글자가 원하는 이름에 순서대로 다 들어 있나 ("한국외대" ⊂ "한국외국어대") */
function abbrev(cell: string, wanted: string): number {
  const c = normName(cell);
  const w = normName(wanted);
  if (c.length < 3 || c.length >= w.length || c[0] !== w[0]) return 0;
  let i = 0;
  for (const ch of w) if (ch === c[i]) i++;
  return i === c.length ? 0.5 + 0.3 * (c.length / w.length) : 0;
}

/** 결과 한 줄의 점수 (0~1.15). 줄이 "이름 / 발행처"처럼 여러 칸이면 칸마다 따로도 본다 */
export function scoreResult(row: string, wanted: string): number {
  const toks = tokens(wanted);
  const cells = row.split(' / ');
  return Math.max(scoreOne(row, toks), ...cells.map((cell) => scoreOne(cell, toks)), ...cells.map((cell) => abbrev(cell, wanted)));
}

export type Choice = { index: number } | { ambiguous: number[] } | { none: true };

/**
 * 고를 줄. 가장 잘 맞는 줄이 충분히 맞고(0.6 이상) 둘째와 차이가 나야 고른다. 아니면 후보들을 돌려준다.
 * hints: 같이 준 단서(검색어 등)로 동점을 가른다.
 */
export function chooseResult(results: string[], wanted: string, hints: string[] = []): Choice {
  const scored = results.map((text, index) => ({ index, text, s: scoreResult(text, wanted) })).filter((x) => x.s > 0);
  if (!scored.length) return { none: true };
  scored.sort((a, b) => b.s - a.s);
  const [top, second] = scored;
  if (top.s >= 0.6 && (!second || top.s - second.s >= 0.08)) return { index: top.index };
  const tied = scored.filter((x) => top.s - x.s < 0.08);
  if (top.s >= 0.6 && hints.length) {
    const hit = tied.filter((x) => hints.some((h) => normName(h).length >= 2 && normName(x.text).includes(normName(h))));
    if (hit.length === 1) return { index: hit[0].index };
  }
  return { ambiguous: (top.s >= 0.6 ? tied : scored).slice(0, 15).map((x) => x.index) };
}

/** 검색어 후보: 그대로 → 첫 낱말 → 끝말(대학교·학과 등)을 줄인 것 → 앞 몇 글자 */
export function queryVariants(query: string): string[] {
  const out: string[] = [];
  const add = (s: string) => {
    const v = s.trim();
    if (v.length >= 2 && !out.includes(v)) out.push(v);
  };
  add(query);
  const first = query.trim().split(/[\s(]/)[0] ?? '';
  add(first);
  add(first.replace(/대학교$/, '대'));
  const stem = first.replace(/(대학교|대학|고등학교|학과|학부|전공|캠퍼스)$/, '');
  add(stem);
  if (stem.length > 4) add(stem.slice(0, 4));
  // 줄임말로 등록된 이름 ("한국외국어대학교" → "한국외대"): 앞 두 글자로 넓게 찾는다
  if (stem.length > 2) add(stem.slice(0, 2));
  return out.slice(0, 6);
}

/**
 * 주소 검색어 줄이기: 이름 줄이기("행복로" → "행복")는 주소에서는 결과가 너무 많거나 거부된다.
 * 전체 → 도로명+건물번호(뒤 두 낱말) → 시·군·구 + 도로명+건물번호 순으로 찾는다.
 */
export function addressVariants(query: string): string[] {
  const q = query.replace(/\s+/g, ' ').replace(/\([^)]*\)/g, '').trim();
  const out: string[] = [];
  const add = (s: string) => {
    const v = s.trim();
    if (v.length >= 3 && !out.includes(v)) out.push(v);
  };
  add(query.trim());
  add(q);
  const words = q.split(' ');
  // 도로명 + 건물번호 ("행복로 18", "판교로228번길 17")
  const numAt = words.findIndex((w, i) => i > 0 && /^\d+(-\d+)?$/.test(w) && /(로|길|동|리|가)(\d+번?길)?$/.test(words[i - 1]));
  if (numAt > 0) {
    const road = `${words[numAt - 1]} ${words[numAt]}`;
    add(road);
    const gu = words.slice(0, numAt - 1).filter((w) => /(시|군|구)$/.test(w)).pop();
    if (gu) add(`${gu} ${road}`);
  }
  return out.slice(0, 4);
}
