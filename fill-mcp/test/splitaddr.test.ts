// 자체 주소 창: 도로명·건물번호 칸이 나뉘어 있고 지원서가 프레임 안에 있는 사이트
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import type { Frame } from 'playwright-core';
import type { ScanResult } from '../src/driver.js';
import { button, field, fixtureUrl, setup } from './helpers.js';

const { browser, driver } = setup();
let frame: Frame;
let scan: ScanResult;

beforeEach(async () => {
  const page = await browser.open(fixtureUrl('splitaddr.html'));
  await page.waitForLoadState('load');
  frame = page.frames().find((f) => f.url().includes('splitaddr-form'))!;
  scan = await driver.scan();
});
after(async () => {
  await browser.shutdown();
});

test('도로명과 건물번호를 나눠 넣고, 여러 개면 pick으로 골라 지원서 칸이 채워진다', async () => {
  const first = await driver.searchAddress({ query: '행복로 18', open: button(scan, '우편번호 검색'), detail: '101동 202호' });
  assert.equal(first.ok, false);
  assert.ok((first.results?.length ?? 0) >= 2, first.message);
  const done = await driver.searchAddress({ query: '행복로 18', pick: '13561', detail: '101동 202호' });
  assert.equal(done.ok, true, done.message);
  assert.equal(await frame.inputValue('#address1'), '13561');
  assert.match(await frame.inputValue('#address2'), /분당구 행복로 18 /);
  assert.deepEqual(await frame.evaluate('window.searches[0]'), ['행복로', '18', '']);
  assert.equal(await frame.evaluate('window.formTyped'), 0, '지원서 칸에 검색어를 치지 않는다');
});

test('전체 주소와 부번(18-2)도 나눠 넣는다', async () => {
  const r = await driver.searchAddress({ query: '경기도 성남시 분당구 행복로 18-2', open: button(scan, '우편번호 검색') });
  assert.equal(r.ok, true, r.message);
  assert.equal(await frame.inputValue('#address1'), '13563');
  assert.deepEqual(await frame.evaluate('window.searches.at(-1)'), ['행복로', '18', '2']);
});

test('프레임 번호를 빼먹은 키도 알아듣는다', async () => {
  const bare = (k: string) => k.replace(/^\d+:/, '');
  const nm = field(scan, '이름').key;
  assert.match(nm, /^\d+:/);
  const { outcomes } = await driver.fill([{ key: bare(nm), value: '홍길동' }]);
  assert.equal(outcomes[0].status, 'ok', outcomes[0].message);
  assert.equal(await frame.inputValue('#nm'), '홍길동');
  const r = await driver.searchAddress({ query: '행복로 18-2', open: bare(button(scan, '우편번호 검색')) });
  assert.equal(r.ok, true, r.message);
});
