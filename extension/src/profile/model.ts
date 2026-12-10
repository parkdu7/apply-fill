// 프로필 편집 화면의 데이터 쪽 (DOM 없이 테스트할 수 있게 따로 둔다).
// 프로필은 정해진 스키마가 없다: JSON 모양을 보고 화면을 만든다.

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export type Obj = { [k: string]: Json };
export type Path = (string | number)[];

export const isObj = (v: Json | undefined): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
export const isScalar = (v: Json | undefined): v is string | number | boolean | null => v === null || typeof v !== 'object';
export const isEmpty = (v: Json | undefined): boolean => v === '' || v === null || v === undefined;

export function getAt(root: Json, path: Path): Json | undefined {
  let node: Json | undefined = root;
  for (const seg of path) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string | number, Json>)[seg];
  }
  return node;
}

export function setAt(root: Json, path: Path, value: Json): void {
  const parent = getAt(root, path.slice(0, -1));
  if (parent === null || typeof parent !== 'object') throw new Error(`경로 없음: ${pathLabel(path)}`);
  (parent as Record<string | number, Json>)[path[path.length - 1]] = value;
}

/** "경력[1].회사명" */
export function pathLabel(path: Path): string {
  return path.map((s, i) => (typeof s === 'number' ? `[${s}]` : i ? `.${s}` : s)).join('');
}

/** 같은 모양의 빈 값 (목록에 새 항목을 넣을 때) */
export function blankLike(v: Json): Json {
  if (Array.isArray(v)) return [];
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankLike(x)]));
  return typeof v === 'boolean' ? false : '';
}

/** 빈 목록에 처음 넣을 항목의 칸 (목록 이름으로 짐작) */
export const TEMPLATES: Record<string, string[]> = {
  대학교: ['학교명', '캠퍼스', '소재지', '학위', '주전공', '입학일', '졸업일', '졸업구분', '학점', '만점'],
  대학원: ['학교명', '소재지', '학위', '전공', '입학일', '졸업일', '졸업구분', '학점', '만점'],
  경력: ['회사명', '부서', '직위', '고용형태', '소재지', '입사일', '퇴사일', '담당업무', '퇴사사유'],
  스킬: ['이름', '수준', '경력'],
  '활동·교육': ['구분', '기관', '과정', '시작일', '종료일', '요약'],
  수상: ['수상명', '수여기관', '수상일', '요약'],
  어학: ['언어', '시험명', '점수', '등급', '등록번호', '응시일', '유효기간'],
  외국어능력: ['언어', '회화', '작문', '독해'],
  자격증: ['자격증명', '발행처', '취득일', '자격번호'],
  해외경험: ['국가', '기관', '목적', '시작일', '종료일', '내용'],
  봉사활동: ['기관', '활동명', '시작일', '종료일', '시간', '내용'],
  프로젝트: ['이름', '기관', '시작일', '종료일', '역할', '요약'],
};

/** 목록에 새로 넣을 빈 항목: 있는 항목들의 칸을 모두 합친 모양. 목록이 비었으면 이름으로 짐작, 그래도 모르면 undefined */
export function newItem(arr: Json[], key: string): Json | undefined {
  const objs = arr.filter(isObj);
  if (objs.length) {
    const out: Obj = {};
    for (const o of objs) for (const [k, v] of Object.entries(o)) if (!(k in out)) out[k] = blankLike(v);
    return out;
  }
  if (arr.length) return blankLike(arr[0]);
  const t = TEMPLATES[key];
  return t ? Object.fromEntries(t.map((k) => [k, ''])) : undefined;
}

export type ListKind = 'strings' | 'table' | 'cards';

/**
 * 목록을 어떻게 보여 줄지.
 * strings: 글자 목록 (한 줄에 하나) / table: 짧은 칸 몇 개짜리 항목이 여러 개 (스킬) / cards: 항목마다 접는 카드
 */
export function listKind(arr: Json[], key: string, topLevel: boolean): ListKind {
  if (!arr.length) return TEMPLATES[key] || (topLevel && key !== '입력규칙') ? 'cards' : 'strings';
  if (arr.every((x) => isScalar(x))) return 'strings';
  const objs = arr.filter(isObj);
  const keys = new Set(objs.flatMap((o) => Object.keys(o)));
  const flat = objs.every((o) => Object.values(o).every((v) => isScalar(v) && String(v ?? '').length <= 40));
  return objs.length === arr.length && flat && keys.size <= 4 && arr.length >= 4 ? 'table' : 'cards';
}

/** 비어 있는 값의 경로 ("_설명" 같은 메모 키는 뺀다). 표로 보여 주는 목록(스킬)은 첫 칸(이름)만 본다: 나머지는 비워 두는 일이 많다 */
export function emptyPaths(v: Json | undefined, at: Path = []): Path[] {
  if (Array.isArray(v)) {
    if (v.length && listKind(v, String(at[at.length - 1] ?? ''), at.length === 1) === 'table') {
      return v.flatMap((x, i) => {
        const first = isObj(x) ? Object.keys(x)[0] : undefined;
        return first !== undefined && isEmpty((x as Obj)[first]) ? [[...at, i, first]] : [];
      });
    }
    return v.flatMap((x, i) => emptyPaths(x, [...at, i]));
  }
  if (isObj(v)) return Object.entries(v).flatMap(([k, x]) => (k.startsWith('_') ? [] : emptyPaths(x, [...at, k])));
  return isEmpty(v) && at.length ? [at] : [];
}

/** 목록 항목의 제목: 첫 번째 글자 값, 그 뒤 값 한두 개는 흐리게 */
export function itemTitle(v: Json): { title: string; sub: string } {
  if (!isObj(v)) return { title: String(v ?? ''), sub: '' };
  const texts = Object.values(v)
    .filter((x): x is string | number => (typeof x === 'string' && x.trim() !== '') || typeof x === 'number')
    .map(String);
  return { title: texts[0] ?? '(빈 항목)', sub: texts.slice(1, 3).join(' · ').slice(0, 60) };
}

/** 길게 쓰는 칸 (여러 줄 입력으로 보여 준다) */
export function isLong(key: string, value: string): boolean {
  return value.length > 46 || value.includes('\n') || /요약|상세|내용|업무|설명|사유|메모|소개|규칙|출처/.test(key);
}

/** 순서 바꾸기·복제·삭제 */
export function moveItem(arr: Json[], from: number, to: number): void {
  if (to < 0 || to >= arr.length || from === to) return;
  const [x] = arr.splice(from, 1);
  arr.splice(to, 0, x);
}
