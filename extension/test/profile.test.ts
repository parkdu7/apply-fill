// 프로필 편집 화면: JSON 모양대로 화면을 만들고, 고친 내용이 그대로 저장 요청으로 나간다.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import type { Page } from 'playwright-core';
import { emptyPaths, itemTitle, listKind, newItem, pathLabel } from '../src/profile/model';
import { launchBrowser, ROOT } from './harness';

const SAMPLE = {
  _설명: '테스트용 프로필',
  입력규칙: ['영문 이름은 대문자로'],
  기본정보: { 이름: '홍길동', 휴대폰: '010-0000-0000', 주소: { 우편번호: '', 기본주소: '서울시 어딘가 1' } },
  보훈대상: '비대상',
  학력: { 대학교: [{ 학교명: '한국대학교', 주전공: '컴퓨터공학', 학점: '3.8', 만점: '4.5' }] },
  경력: [
    { 회사명: '가나다', 부서: '개발팀', 재직중: true, 내용: ['API 개발', '운영'], 소재지: '' },
    { 회사명: '라마바', 부서: '기획팀', 재직중: false, 내용: [], 소재지: '서울' },
  ],
  스킬: [
    { 이름: 'TypeScript', 수준: '상', 경력: '' },
    { 이름: 'Python', 수준: '중', 경력: '' },
    { 이름: 'SQL', 수준: '중', 경력: '' },
    { 이름: 'Docker', 수준: '하', 경력: '' },
  ],
  해외경험: [],
};

const browser = launchBrowser();
const tmp = mkdtempSync(path.join(os.tmpdir(), 'careerlog-profile-'));
let page: Page;

const saved = () => page.evaluate(() => (window as unknown as { __saved?: unknown }).__saved) as Promise<typeof SAMPLE | undefined>;

before(async () => {
  const js = (await build({ entryPoints: [path.join(ROOT, 'src/profile/main.ts')], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'chrome116', logLevel: 'warning' })).outputFiles[0].text;
  const html = readFileSync(path.join(ROOT, 'src/profile/index.html'), 'utf8')
    .replace('./style.css', pathToFileURL(path.join(ROOT, 'src/profile/style.css')).href)
    .replace('<script type="module" src="./main.ts"></script>', '<script src="./main.js"></script>');
  writeFileSync(path.join(tmp, 'main.js'), js);
  writeFileSync(path.join(tmp, 'index.html'), html);
  page = await browser.open('about:blank');
  // 확장의 background·native host 흉내: profile-get에 SAMPLE을 주고, profile-save를 받아 둔다
  // (함수로 넘기면 tsx가 붙이는 이름 도우미(__name)가 페이지에 없어서 글자로 넣는다)
  await page.addInitScript({
    content: `
      window.__profile = ${JSON.stringify(SAMPLE)};
      window.chrome = { runtime: { connect() {
        const listeners = [];
        const emit = (msg) => setTimeout(() => listeners.forEach((f) => f({ t: 'host', msg })), 0);
        return {
          onMessage: { addListener: (f) => listeners.push(f) },
          onDisconnect: { addListener() {} },
          postMessage(m) {
            if (m.msg.type === 'profile-get') emit({ type: 'profile', profile: structuredClone(window.__profile), path: 'C:/data/profile.json' });
            if (m.msg.type === 'profile-save') {
              window.__saved = m.msg.profile;
              window.__profile = m.msg.profile;
              emit({ type: 'profile-saved', ok: true });
            }
          },
        };
      } } };`,
  });
  page.on('pageerror', (e) => console.error('페이지 오류:', e.message));
  page.on('console', (m) => m.type() === 'error' && console.error('콘솔:', m.text()));
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto(pathToFileURL(path.join(tmp, 'index.html')).href);
  await page.waitForSelector('#sections .card', { timeout: 8000 });
});
after(async () => {
  await browser.shutdown();
  rmSync(tmp, { recursive: true, force: true });
});

test('모양 읽기: 목록 종류, 빈 항목, 새 항목 틀', () => {
  assert.equal(listKind(SAMPLE.입력규칙, '입력규칙', true), 'strings');
  assert.equal(listKind(SAMPLE.경력, '경력', true), 'cards');
  assert.equal(listKind(SAMPLE.스킬, '스킬', true), 'table');
  assert.equal(listKind([], '해외경험', true), 'cards');
  assert.equal(listKind([], '내용', false), 'strings');
  // 표로 보여 주는 목록(스킬)은 첫 칸만 빈 항목으로 센다, "_설명"은 세지 않는다
  assert.deepEqual(emptyPaths(SAMPLE).map(pathLabel), ['기본정보.주소.우편번호', '경력[0].소재지']);
  assert.deepEqual(newItem(SAMPLE.경력, '경력'), { 회사명: '', 부서: '', 재직중: false, 내용: [], 소재지: '' });
  assert.deepEqual(Object.keys(newItem([], '해외경험') as object), ['국가', '기관', '목적', '시작일', '종료일', '내용']);
  assert.equal(newItem([], '모르는목록'), undefined);
  assert.deepEqual(itemTitle(SAMPLE.경력[0]), { title: '가나다', sub: '개발팀' });
});

test('화면: 섹션 카드·목차·빈 항목 표시가 뜬다', async () => {
  const titles = await page.locator('#sections .card > h2').evaluateAll((els) => els.map((e) => e.firstChild?.textContent ?? ''));
  assert.deepEqual(titles, ['입력규칙', '기본정보', '그 밖의 항목', '학력', '경력', '스킬', '해외경험', '메모']);
  assert.equal(await page.locator('#next-empty').textContent(), '빈 항목 2개 ▾');
  assert.equal(await page.locator('.field.empty[data-path="기본정보.주소.우편번호"]').count(), 1);
  assert.equal(await page.locator('table.rows tbody tr').count(), 4, '스킬은 표로');
  assert.equal(await page.locator('#toc a').count(), 7);
  assert.deepEqual(await page.locator('#toc a .e').allTextContents(), ['', '빈 1', '', '', '빈 1', '', ''], '목차의 섹션별 빈 항목 수');
  assert.equal(await page.locator('#save').isDisabled(), true, '바뀐 게 없으면 저장 버튼은 꺼져 있다');
});

test('값 고치기 → 저장(Ctrl+S): 고친 내용이 그대로 나가고, 타입(참/거짓·목록)이 유지된다', async () => {
  await page.fill('[data-path="기본정보.주소.우편번호"] input', '06236');
  await page.fill('[data-path="경력[0].내용"] textarea', 'API 개발\n운영\n\n배포 자동화');
  await page.uncheck('[data-path="경력[0].재직중"] input');
  assert.equal(await page.locator('#next-empty').textContent(), '빈 항목 1개 ▾');
  assert.equal(await page.locator('#save').isDisabled(), false);
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => document.getElementById('msg')?.textContent === '저장했어요');
  const s = (await saved())!;
  assert.equal(s.기본정보.주소.우편번호, '06236');
  assert.deepEqual(s.경력[0].내용, ['API 개발', '운영', '배포 자동화']);
  assert.equal(s.경력[0].재직중, false);
  assert.equal(s._설명, '테스트용 프로필', '메모 키도 그대로 남는다');
  assert.deepEqual(Object.keys(s), Object.keys(SAMPLE), '항목 순서가 바뀌지 않는다');
  assert.equal(await page.locator('#save').isDisabled(), true);
});

test('목록: 추가(같은 틀)·순서 바꾸기·삭제, 빈 목록은 이름으로 틀을 짐작한다', async () => {
  await page.click('#sec-경력 button.add >> text=+ 경력 추가');
  await page.fill('[data-path="경력[2].회사명"] input', '사아자');
  await page.locator('details[data-item="경력[2]"] summary button[title="위로"]').click();
  await page.click('#sec-해외경험 button.add');
  await page.fill('[data-path="해외경험[0].국가"] input', '일본');
  await page.locator('details[data-item="경력[0]"] summary button[title="이 항목 지우기"]').click();
  await page.click('#save');
  await page.waitForFunction(() => document.getElementById('msg')?.textContent === '저장했어요');
  const s = (await saved())!;
  assert.deepEqual(s.경력.map((c) => c.회사명), ['사아자', '라마바']);
  assert.deepEqual(Object.keys(s.경력[0]), ['회사명', '부서', '재직중', '내용', '소재지']);
  assert.equal((s.해외경험 as { 국가: string }[])[0].국가, '일본');
});

test('찾기·빈 항목만: 맞는 칸만 남기고, 접힌 항목은 펼친다', async () => {
  await page.fill('#search', '기획팀');
  assert.deepEqual(await page.locator('#sections .field[data-path]:not(.hide)').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.path)), ['경력[1].부서']);
  assert.equal(await page.locator('#sec-스킬').evaluate((e) => e.classList.contains('hide')), true);
  await page.fill('#search', '');
  await page.check('#only-empty');
  const shown = await page.locator('#sections .field[data-path]:not(.hide)').evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.path}${e.classList.contains('empty') ? '' : ' (값 있음)'}`));
  assert.ok(shown.includes('경력[0].소재지') && shown.every((p) => !p.includes('값 있음')), shown.join(', '));
  await page.uncheck('#only-empty');
  assert.equal(await page.locator('#sec-스킬').evaluate((e) => e.classList.contains('hide')), false);
  if (process.env.CLF_SHOT) await page.screenshot({ path: process.env.CLF_SHOT, fullPage: true });
});

test('JSON 원문으로 고쳐서 적용할 수 있다', async () => {
  await page.click('#raw-toggle');
  const raw = JSON.parse(await page.inputValue('#raw-text')) as Record<string, unknown>;
  raw['희망사항'] = { 희망근무지: '서울' };
  await page.fill('#raw-text', JSON.stringify(raw));
  await page.click('#raw-apply');
  assert.equal(await page.inputValue('[data-path="희망사항.희망근무지"] input'), '서울');
  assert.equal(await page.locator('#save').isDisabled(), false);
});
