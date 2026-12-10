// 채용 솔루션(recruiter형) 지원서에서 실제로 실패했던 것들: 성별 라벨, Enter로 검색하는 학교·자격증 칸, <form>으로 감싼 주소 창
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Page } from 'playwright-core';
import type { ScanResult } from '../src/driver.js';
import { addressVariants } from '../src/match.js';
import { button, fixtureUrl, setup } from './helpers.js';

const { browser, driver } = setup();
let page: Page;
let scan: ScanResult;

async function keyOf(id: string): Promise<string> {
  const key = await page.getAttribute(`#${id}`, 'data-clf');
  assert.ok(key, `${id} 칸에 키가 없음`);
  return key!;
}

before(async () => {
  page = await browser.open(fixtureUrl('recruiter.html'));
  scan = await driver.scan();
});
after(async () => {
  await browser.shutdown();
});

test('성별: 그룹 라벨이 첫 라디오의 <label for>여도 선택지는 남/여', async () => {
  const f = scan.fields.find((x) => x.kind === 'radio' && x.label === '성별');
  assert.ok(f, '성별 칸이 없음');
  assert.deepEqual(f!.options, ['남', '여']);
  const [r] = (await driver.fill([{ key: f!.key, value: '남' }])).outcomes;
  assert.equal(r.status, 'ok', r.message);
  assert.equal(await page.isChecked('#genderFlag'), true);
});

test('[우편번호] 버튼은 검색 버튼으로 읽는다', () => {
  const b = scan.buttons.find((x) => x.text === '우편번호');
  assert.equal(b?.kind, 'search');
});

test('"Enter로 검색" 칸: Enter를 눌러 목록을 열고 후보를 고른다 (폼은 제출되지 않는다)', async () => {
  const college = await keyOf('college');
  const license = await keyOf('license');
  const { outcomes: out } = await driver.fill([
    { key: college, value: '고려대학교(세종)', query: '고려대학교' },
    { key: license, value: '정보처리기사' },
  ]);
  for (const r of out) assert.equal(r.status, 'ok', `${r.key}: ${r.message}`);
  assert.equal(await page.inputValue('#collegeCode'), '10002');
  assert.equal(await page.inputValue('#licenseCode'), '20001');
  assert.equal(await page.evaluate('window.submitted'), 0);
});

test('주소 검색어 줄이기: 도로명+건물번호, 시·군·구+도로명', () => {
  assert.deepEqual(addressVariants('경기도 성남시 분당구 행복로 18'), ['경기도 성남시 분당구 행복로 18', '행복로 18', '분당구 행복로 18']);
  assert.deepEqual(addressVariants('판교로228번길 17'), ['판교로228번길 17']);
});

test('<form>으로 감싼 주소 창: 결과 줄을 읽고, 상세주소를 넣고 [저장]까지 누른다', async () => {
  const open = button(scan, '우편번호');
  const first = await driver.searchAddress({ query: '서울 중구 세종대로 110', pick: '04524', open });
  assert.equal(first.ok, false);
  assert.match(first.message ?? '', /detail/);
  const done = await driver.searchAddress({ query: '서울 중구 세종대로 110', pick: '04524', detail: '101동 202호' });
  assert.equal(done.ok, true, done.message);
  assert.equal(await page.inputValue('#zip'), '04524');
  assert.equal(await page.inputValue('#addr'), '서울특별시 중구 세종대로 110');
  assert.equal(await page.inputValue('#addr2'), '101동 202호');
  assert.equal(await page.locator('#modalFrm').count(), 0);
  assert.equal(await page.evaluate('window.submitted'), 0);
});
