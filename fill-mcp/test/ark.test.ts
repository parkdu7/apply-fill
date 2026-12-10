// 그리팅(greetinghr)과 같은 Ark UI(Zag.js) DatePicker: 칸 자리에 버튼만 있고 입력 칸은 달력 팝업 안에 있다.
// 글자를 써 넣는 대신 달력을 눌러 고르고, 값이 React 상태까지 들어가는지 확인한다.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Page } from 'playwright-core';
import type { ScanResult } from '../src/driver.js';
import { field, fixtureUrl, setup } from './helpers.js';

const { browser, driver } = setup();
let page: Page;
let scan: ScanResult;

before(async () => {
  page = await browser.open(fixtureUrl('ark/index.html'));
  await page.waitForSelector('text=자격증');
  scan = await driver.scan();
});
after(() => browser.shutdown());

const state = () => page.evaluate(() => (window as unknown as { __fixtureState: Record<string, string> }).__fixtureState);
const openPopups = () => page.locator('[data-scope="date-picker"][data-part="content"][data-state="open"]').count();

test('달력 버튼은 버튼이 아니라 날짜 칸으로 읽고, 칸 이름은 줄 라벨이다', async () => {
  const got = field(scan, '취득일');
  assert.equal(got.kind, 'date');
  assert.equal(got.required, true);
  assert.equal(got.placeholder, '날짜 선택');
  assert.match(got.hint ?? '', /달력 칸/);
  assert.equal(field(scan, '입사일').kind, 'date');
  assert.equal(field(scan, '만료일').manual, 'disabled');
  assert.equal(field(scan, '응시일').kind, 'date', '칸 자리에 입력 칸이 있으면 그 입력 칸이 칸');
  assert.equal(scan.fields.filter((f) => /calendar/i.test(f.label)).length, 0, '"Open calendar"는 칸 이름이 아니다');
  assert.equal(scan.fields.filter((f) => f.kind === 'listbox').length, 0);
  assert.deepEqual(
    scan.buttons.map((b) => b.text),
    ['임시저장'],
    '달력을 여는 버튼은 버튼 목록에 넣지 않는다',
  );
  assert.equal(await openPopups(), 0);
});

test('먼 날짜도 달력으로 바로 고른다 (보기 전환 버튼이 없는 달력)', async () => {
  const started = Date.now();
  const r = await driver.fill([{ key: field(scan, '취득일').key, value: '2021-12-17' }]);
  assert.equal(r.outcomes[0].status, 'ok', r.outcomes[0].message);
  assert.equal(r.outcomes[0].actual, '2021. 12. 17');
  assert.equal((await state()).acquired, '2021. 12. 17');
  assert.equal(await openPopups(), 0);
  assert.equal(r.newFields.length, 0, '달력 안의 입력 칸이 새 칸으로 나오지 않는다');
  assert.ok(Date.now() - started < 8000, `너무 오래 걸림: ${Date.now() - started}ms`);
});

test('입력 칸에 써도 달력이 안 따라오는 사이트: 넘김 버튼으로 5년 전까지 넘긴다', async () => {
  const started = Date.now();
  const r = await driver.fill([{ key: field(scan, '발급일').key, value: '2021-12-17' }]);
  assert.equal(r.outcomes[0].status, 'ok', r.outcomes[0].message);
  assert.equal((await state()).issued, '2021. 12. 17');
  assert.equal(await openPopups(), 0);
  assert.ok(Date.now() - started < 10000, `너무 오래 걸림: ${Date.now() - started}ms`);
});

test('월만 고르는 달력은 월까지만 들어간다', async () => {
  const r = await driver.fill([
    { key: field(scan, '입사일').key, value: '2024-10-14' },
    { key: field(scan, '퇴사일').key, value: '2024-11' },
  ]);
  assert.deepEqual(
    r.outcomes.map((o) => [o.status, o.actual]),
    [
      ['ok', '2024. 10'],
      ['ok', '2024. 11'],
    ],
    JSON.stringify(r.outcomes),
  );
  const s = await state();
  assert.equal(s.joined, '2024. 10');
  assert.equal(s.left, '2024. 11');
  assert.equal(await openPopups(), 0);
});

test('보기 전환 버튼이 있는 달력, 칸 자리에 입력 칸이 있는 달력', async () => {
  const r = await driver.fill([
    { key: field(scan, '갱신일').key, value: '1999.03.15' },
    { key: field(scan, '응시일').key, value: '2024-12-15' },
  ]);
  assert.deepEqual(
    r.outcomes.map((o) => o.status),
    ['ok', 'ok'],
    JSON.stringify(r.outcomes),
  );
  const s = await state();
  assert.equal(s.renewed, '1999. 03. 15');
  assert.equal(s.tested, '2024. 12. 15');
  assert.equal(await openPopups(), 0);
});

test('라벨 없이 버튼 글자가 칸 이름인 달력: 고른 뒤에도 그 이름으로 읽는다', async () => {
  assert.equal(field(scan, '학력 › 입학일').kind, 'date');
  const r = await driver.fill([
    { key: field(scan, '학력 › 입학일').key, value: '2019-03-01' },
    { key: field(scan, '학력 › 졸업일').key, value: '2025-02-28' },
  ]);
  assert.deepEqual(
    r.outcomes.map((o) => [o.status, o.actual]),
    [
      ['ok', '2019. 03'],
      ['ok', '2025. 02'],
    ],
    JSON.stringify(r.outcomes),
  );
  const again = await driver.scan();
  assert.equal(field(again, '학력 › 입학일').value, '2019. 03');
  assert.equal(field(again, '학력 › 졸업일').value, '2025. 02');
});

test('다시 읽으면 값이 보이고, 덮어쓰기는 overwrite일 때만', async () => {
  const again = await driver.scan();
  assert.equal(field(again, '취득일').value, '2021. 12. 17');
  assert.equal(field(again, '취득일').filledByAgent, true);
  assert.equal(field(again, '입사일').value, '2024. 10');
  await page.evaluate(() => {
    for (const e of Array.from(document.querySelectorAll<HTMLElement>('[data-clf-filled]'))) delete e.dataset.clfFilled;
  });
  const key = field(again, '취득일').key;
  const same = await driver.fill([{ key, value: '2021.12.17' }]);
  assert.equal(same.outcomes[0].message, '이미 같은 값');
  const kept = await driver.fill([{ key, value: '2026-06-12' }]);
  assert.equal(kept.outcomes[0].status, 'skipped');
  const over = await driver.fill([{ key, value: '2026-06-12', overwrite: true }]);
  assert.equal(over.outcomes[0].status, 'ok', over.outcomes[0].message);
  assert.equal((await state()).acquired, '2026. 06. 12');
});

test('고를 수 없는 날짜·일이 빠진 값은 이유를 돌려주고 달력을 닫는다 (키보드 재시도로 시간을 쓰지 않는다)', async () => {
  const started = Date.now();
  const late = await driver.fill([{ key: field(scan, '발표일').key, value: '2026-09-14' }]);
  assert.equal(late.outcomes[0].status, 'mismatch');
  assert.match(late.outcomes[0].message ?? '', /^달력/);
  assert.doesNotMatch(late.outcomes[0].message ?? '', /키보드 재시도/);
  const noDay = await driver.fill([{ key: field(scan, '발표일').key, value: '2026-03' }]);
  assert.match(noDay.outcomes[0].message ?? '', /^달력이 일까지/);
  assert.equal((await state()).announced ?? '', '');
  assert.equal(await openPopups(), 0);
  const forced = await driver.fill([{ key: field(scan, '발표일').key, value: '2026-03-07', method: 'keyboard' }]);
  assert.equal(forced.outcomes[0].status, 'ok', forced.outcomes[0].message);
  assert.equal((await state()).announced, '2026. 03. 07');
  assert.ok(Date.now() - started < 8000, `너무 오래 걸림: ${Date.now() - started}ms`);
});
