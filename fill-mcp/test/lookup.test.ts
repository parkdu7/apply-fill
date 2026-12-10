// 검색 팝업(학교·전공·자격증·회사·주소): 새 창/페이지 안 레이어에서 검색 → 맞는 줄 고르기 → 원래 탭으로 돌아오기
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Page } from 'playwright-core';
import type { ScanResult } from '../src/driver.js';
import { renderAddress, renderLookups, renderScan } from '../src/format.js';
import { chooseResult, normName, queryVariants, scoreResult } from '../src/match.js';
import { button, fixtureUrl, setup } from './helpers.js';

const { browser, driver } = setup();
let page: Page;
let scan: ScanResult;

const byId = async (id: string) => page.inputValue(`#${id}`);
/** id로 스캔 결과의 칸 찾기 (라벨이 같은 칸이 여럿이라) */
async function keyOf(id: string): Promise<string> {
  const key = await page.getAttribute(`#${id}`, 'data-clf');
  assert.ok(key, `${id} 칸에 키가 없음`);
  return key!;
}

before(async () => {
  page = await browser.open(fixtureUrl('lookup.html'));
  scan = await driver.scan();
});
after(async () => {
  await browser.shutdown();
});

test('이름 맞추기: 줄임말·캠퍼스·발행처가 붙은 줄에서 하나를 고른다', () => {
  assert.equal(normName('고려대학교 세종캠퍼스'), normName('고려대 세종캠퍼스'));
  assert.deepEqual(queryVariants('고려대학교 세종캠퍼스').slice(0, 4), ['고려대학교 세종캠퍼스', '고려대학교', '고려대', '고려']);
  assert.deepEqual(chooseResult(['고려대', '고려대 세종캠퍼스', '고려사이버대'], '고려대학교 세종캠퍼스', []), { index: 1 });
  assert.deepEqual(chooseResult(['고려대', '고려대 세종캠퍼스', '고려사이버대'], '고려대학교', []), { index: 0 });
  assert.deepEqual(chooseResult(['정보처리기능사 / 한국산업인력공단', '정보처리기사 / 한국산업인력공단'], '정보처리기사', []), { index: 1 });
  assert.deepEqual(chooseResult(['컴퓨터융합소프트웨어학과', '컴퓨터융합학부'], '컴퓨터융합소프트웨어학과', []), { index: 0 });
  assert.ok('ambiguous' in chooseResult(['Oracle SQLD / Oracle', 'SQL개발자(SQLD) / 한국데이터산업진흥원'], 'SQLD', []));
  assert.deepEqual(chooseResult(['Oracle SQLD / Oracle', 'SQL개발자(SQLD) / 한국데이터산업진흥원'], 'SQLD', ['한국데이터산업진흥원']), { index: 1 });
  assert.ok('none' in chooseResult(['한국대', '한국외대'], '고려대학교', []));
  assert.ok(scoreResult('고려대 세종캠퍼스', '고려대학교 세종캠퍼스') > scoreResult('고려대', '고려대학교 세종캠퍼스'));
});

test('스캔: 검색 팝업으로 넣는 칸에 "여는 키"(짝 버튼, 또는 칸 자신)를 붙여 따로 보여 준다', async () => {
  const school = scan.fields.find((f) => f.key === 'f1')!;
  assert.equal(school.lookup, button(scan, '학교검색'));
  const lic = scan.fields.find((f) => f.label === '자격증')!;
  assert.equal(lic.lookup, lic.key, '버튼 없이 칸을 눌러 여는 경우');
  assert.equal(scan.fields.find((f) => f.label === '발행처')!.lookup, undefined);
  const text = renderScan(scan);
  assert.match(text, /## 검색 팝업으로 넣는 칸/);
  assert.match(text, new RegExp(`${school.key} .*여는 키 ${school.lookup}`));
});

test('rowspan이 있는 표: 아랫줄 칸도 제 열의 머리글로 읽는다 (한 칸씩 밀리지 않는다)', async () => {
  const label = async (id: string) => scan.fields.find((f) => f.key === id)?.label ?? '';
  for (const row of [0, 1, 2]) {
    assert.match(await label(await keyOf(`LangName${row}`)), /시험명$/, `${row}번 줄 시험명`);
    assert.match(await label(await keyOf(`LangScore${row}`)), /점수$/, `${row}번 줄 점수`);
    assert.match(await label(await keyOf(`LangNo${row}`)), /등록번호$/, `${row}번 줄 등록번호`);
  }
});

test('학교: 전체 이름으로 결과가 없으면 검색어를 줄여서 찾고, 맞는 줄을 눌러 창이 닫히면 원래 탭으로 돌아온다', async () => {
  const [r] = await driver.searchPick([{ open: await keyOf('UniversityName'), query: '고려대학교 세종캠퍼스' }]);
  assert.equal(r.ok, true, renderLookups([r]));
  assert.equal(r.picked, '고려대 세종캠퍼스');
  assert.equal(r.usedQuery, '고려대');
  assert.equal(await byId('UniversityName'), '고려대 세종캠퍼스');
  assert.equal((await browser.allPages()).length, 1, '검색 창이 닫혔다');
  assert.ok(r.changedFields.some((c) => c.field.key === 'f1'));
  // 창이 닫힌 뒤에도 원래 지원서 탭에서 이어서 할 수 있다
  const again = await driver.scan();
  assert.match(again.url, /lookup\.html$/);
  const f = await driver.fill([{ key: await keyOf('Grade'), value: '3.8', confidence: 'high' }]);
  assert.equal(f.outcomes[0].status, 'ok');
});

test('여러 건을 한 번에: 전공(버튼 키) 두 개와 자격증(칸 키)을 차례로 넣는다', async () => {
  const majors = scan.buttons.filter((b) => b.text === '전공검색').map((b) => b.key);
  const rs = await driver.searchPick([
    { open: majors[0], query: '컴퓨터융합소프트웨어학과' },
    { open: majors[1], query: '컴퓨터공학과' },
    { open: await keyOf('License0'), query: '정보처리기사' },
  ]);
  assert.deepEqual(rs.map((r) => r.ok), [true, true, true], renderLookups(rs));
  assert.equal(await byId('UniversityMajor'), '컴퓨터융합소프트웨어학과');
  assert.equal(await byId('UniversityMajor2'), '컴퓨터공학');
  assert.equal(await byId('License0'), '정보처리기사');
  assert.equal(await byId('LicenseOrg0'), '한국산업인력공단', '사이트가 발행처도 같이 채운다');
  assert.ok(rs[2].changedFields.some((c) => c.field.label === '발행처'));
  assert.equal((await browser.allPages()).length, 1);
});

test('후보가 여러 개면 목록을 돌려주고 창을 열어 둔다 → open 없이 pick으로 다시 부르면 그 줄을 고른다', async () => {
  const [r] = await driver.searchPick([{ open: await keyOf('License1'), query: 'SQLD' }]);
  assert.equal(r.ok, false);
  assert.equal(r.results?.length, 2, renderLookups([r]));
  assert.match(r.message ?? '', /pick/);
  assert.equal((await browser.allPages()).length, 2, '창은 열어 둔다');
  const [again] = await driver.searchPick([{ query: 'SQLD', pick: 'SQL개발자' }]);
  assert.equal(again.ok, true, renderLookups([again]));
  assert.equal(await byId('License1'), 'SQL개발자(SQLD)');
  assert.equal(await byId('LicenseOrg1'), '한국데이터산업진흥원');
  assert.equal((await browser.allPages()).length, 1);
});

test('페이지 안 레이어: 검색 → 줄 고르기 → [선택 완료]까지 누른다', async () => {
  const [r] = await driver.searchPick([{ open: await keyOf('Company'), query: '씨넷테크놀로지' }]);
  assert.equal(r.ok, true, renderLookups([r]));
  assert.equal(await byId('Company'), '씨넷테크놀로지');
  assert.equal(await page.locator('.layer_pop').count(), 0, '레이어가 닫혔다');
});

test('검색 결과가 없으면 창을 닫고 알려 준다 (다음 건은 이어서 한다)', async () => {
  await page.evaluate(() => ((document.getElementById('UniversityName') as HTMLInputElement).value = ''));
  const rs = await driver.searchPick([
    { open: button(scan, '학교검색'), query: '없는학교' },
    { open: button(scan, '학교검색'), query: '한국외국어대학교' },
  ]);
  assert.equal(rs[0].ok, false);
  assert.match(rs[0].message ?? '', /결과가 없/);
  // 줄임말로 등록된 학교: 앞 두 글자로 찾지만 "한국대"와 헷갈려서 후보를 돌려준다
  assert.equal(rs[1].ok, false, renderLookups(rs));
  assert.deepEqual(rs[1].results, ['한국외대', '한국대']);
  const [picked] = await driver.searchPick([{ query: '한국외국어대학교', pick: '한국외대' }]);
  assert.equal(picked.ok, true, renderLookups([picked]));
  assert.equal(await byId('UniversityName'), '한국외대');
  assert.equal((await browser.allPages()).length, 1);
  // 쓰다 만 검색 창이 남아 있어도 다른 검색을 시작하면 닫고 새로 연다
  const [none] = await driver.searchPick([{ open: button(scan, '학교검색'), query: '없는학교' }]);
  assert.equal(none.ok, false);
  assert.equal((await browser.allPages()).length, 2);
  const [lic] = await driver.searchPick([{ open: await keyOf('License1'), query: 'Oracle SQLD' }]);
  assert.equal(lic.ok, true, renderLookups([lic]));
  assert.equal((await browser.allPages()).length, 1);
});

test('주소: 다음 우편번호가 아닌 사이트 자체 검색 창도 search_address로 고른다', async () => {
  const r = await driver.searchAddress({ query: '행복로 18', open: button(scan, '주소검색') });
  const done = r.ok ? r : await driver.searchAddress({ query: '행복로 18', pick: '13561' });
  assert.equal(done.ok, true, renderAddress(done));
  assert.equal(await byId('Zip'), '13561');
  assert.match(await byId('Addr'), /행복로 18 /);
  assert.equal((await browser.allPages()).length, 1);
});

test('동시에 불러도 섞이지 않는다: fill과 search_pick이 차례로 실행된다', async () => {
  await page.evaluate(() => ((document.getElementById('UniversityMajor2') as HTMLInputElement).value = ''));
  const [f, rs] = await Promise.all([
    driver.fill([{ key: await keyOf('Dept'), value: '개발팀', confidence: 'high' }]),
    driver.searchPick([{ open: await keyOf('UniversityMajor2'), query: '컴퓨터융합학부' }]),
  ]);
  assert.equal(f.outcomes[0].status, 'ok');
  assert.equal(rs[0].ok, true, renderLookups(rs));
  assert.equal(await byId('Dept'), '개발팀');
  assert.equal(await byId('UniversityMajor2'), '컴퓨터융합학부');
});
