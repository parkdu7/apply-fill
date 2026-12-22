// 도구 호출 기록: 가리기, 실패 줄 뽑기, 실패 화면은 사이트·도구마다 한 번만 저장
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { FailLog, failureLines, redact } from '../src/faillog.js';

const tmp = mkdtempSync(path.join(os.tmpdir(), 'careerlog-log-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

test('가리기: 4자리 이상 숫자·이메일만 가리고 짧은 숫자·라벨은 둔다', () => {
  assert.equal(redact('✗ f3 "휴대폰" 실제="010-1234-5678"'), '✗ f3 "휴대폰" 실제="########"');
  assert.equal(redact('메일 hong@example.com 확인'), '메일 ***@*** 확인');
  assert.equal(redact('최대 5개 · 2026.06.12 취득'), '최대 5개 · ######## 취득');
  assert.equal(redact('f12 성적 4.5'), 'f12 성적 4.5');
});

test('실패 줄: ✗ ⛔ 오류만', () => {
  const text = '입력 결과: 성공 2 · 불일치 1\n✓ f1, f2\n✗ 불일치 f3 "학교검색" — 목록이 열리지 않음\n⛔ 거부 f4 "전공" — 비활성화된 칸입니다';
  assert.deepEqual(failureLines(text), ['✗ 불일치 f3 "학교검색" — 목록이 열리지 않음', '⛔ 거부 f4 "전공" — 비활성화된 칸입니다']);
});

test('실패 줄: "누르지 않는 버튼" 안내는 빼고, 못 찾은 칸은 센다', () => {
  assert.deepEqual(failureLines('⛔ 누르지 않는 버튼(제출·삭제 계열): "로그아웃"\n? 못 찾음 f10 "" — 칸을 찾지 못함'), ['? 못 찾음 f10 "" — 칸을 찾지 못함']);
});

test('기록: 날짜별 jsonl, 실패한 검색 팝업은 사이트마다 한 번만 화면 저장', async () => {
  let snaps = 0;
  const log = new FailLog({
    dir: tmp,
    url: async () => 'https://jobs.example.com/apply/write?id=123',
    snapshot: async () => [path.join(tmp, 'snap', `frame-${++snaps}.html`)],
    now: () => new Date(2026, 11, 10, 9, 0, 0),
  });
  const fail = { content: [{ type: 'text' as const, text: '✗ f1 "학교" — 검색했지만 결과가 없어요' }] };
  const ok = { content: [{ type: 'text' as const, text: '입력 결과: 성공 3 · 불일치 0\n✓ f1, f2, f3' }] };
  const a = await log.record('search_pick', { items: [{ open: 'f1', query: '한국대' }] }, fail, 1200);
  await log.record('search_pick', { items: [] }, fail, 900);
  const c = await log.record('fill_fields', { values: { f1: '홍길동' } }, ok, 300);
  assert.equal(a.ok, false);
  assert.equal(a.site, 'jobs.example.com');
  assert.equal(a.path, '/apply/write');
  assert.deepEqual(a.args, ['items']);
  assert.ok(a.snapshot);
  assert.equal(snaps, 1, '같은 사이트·도구는 한 번만 저장');
  assert.equal(c.ok, true);
  assert.equal(c.summary, '입력 결과: 성공 3 · 불일치 0');
  const lines = readFileSync(path.join(tmp, '2026-12-10.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 3);
  assert.ok(!lines.join('\n').includes('홍길동'), '값은 남기지 않는다');
  assert.ok(!lines.join('\n').includes('한국대'), '검색어도 인자 값이라 남기지 않는다');
});
