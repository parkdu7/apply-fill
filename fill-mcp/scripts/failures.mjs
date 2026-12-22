// 도구 실패 모아 보기: npm run failures [-- 일수] [-- --site 주소일부]
// data/logs/YYYY-MM-DD.jsonl (MCP 서버가 도구를 부를 때마다 한 줄씩 쓴다)을 읽어 사이트별·실패 문구별로 센다.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(process.env.CAREERLOG_DATA_DIR ?? path.join(root, 'data'), 'logs');
const args = process.argv.slice(2);
const days = Number(args.find((a) => /^\d+$/.test(a)) ?? 7);
const siteIdx = args.indexOf('--site');
const siteFilter = siteIdx >= 0 ? args[siteIdx + 1] : undefined;

if (!existsSync(dir)) {
  console.log(`기록이 아직 없어요 (${dir}). 확장에서 한 번 채우기를 돌리면 생겨요.`);
  process.exit(0);
}
const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
const entries = [];
for (const f of readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n) && n.slice(0, 10) >= since).sort()) {
  for (const line of readFileSync(path.join(dir, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      // 예전 기록: "누르지 않는 버튼" 안내를 실패로 세던 것
      if (!e.ok && e.fails?.length) {
        e.fails = e.fails.filter((f) => !f.startsWith('⛔ 누르지 않는 버튼'));
        e.ok = !e.fails.length;
      }
      if (!siteFilter || (e.site ?? '').includes(siteFilter)) entries.push(e);
    } catch {
      /* 깨진 줄은 건너뛴다 */
    }
  }
}
if (!entries.length) {
  console.log(`최근 ${days}일 기록이 없어요.`);
  process.exit(0);
}

/** 같은 실패끼리 묶는 열쇠: 칸·버튼 키와 따옴표 안 글자를 지운다 */
const norm = (s) => s.replace(/\b[fb]\d+\b/g, '#').replace(/"[^"]*"/g, '"…"').replace(/\d+/g, 'n').slice(0, 120);
const failed = entries.filter((e) => !e.ok);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
console.log(`최근 ${days}일: 도구 호출 ${entries.length}번 · 실패 ${failed.length}번 (${pct(failed.length, entries.length)}%)${siteFilter ? ` · 사이트 "${siteFilter}"` : ''}\n`);

const bySite = new Map();
for (const e of entries) {
  const s = bySite.get(e.site ?? '(알 수 없음)') ?? { calls: 0, fails: 0, tools: new Map() };
  s.calls++;
  if (!e.ok) {
    s.fails++;
    s.tools.set(e.tool, (s.tools.get(e.tool) ?? 0) + 1);
  }
  bySite.set(e.site ?? '(알 수 없음)', s);
}
console.log('사이트별');
for (const [site, s] of [...bySite].sort((a, b) => b[1].fails - a[1].fails)) {
  const tools = [...s.tools].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(', ');
  console.log(`  ${site.padEnd(36)} 호출 ${String(s.calls).padStart(3)} · 실패 ${String(s.fails).padStart(3)}${tools ? `  (${tools})` : ''}`);
}

const byMsg = new Map();
for (const e of failed) {
  for (const f of e.fails ?? ['(내용 없음)']) {
    const k = `${e.tool}|${norm(f)}`;
    const m = byMsg.get(k) ?? { n: 0, tool: e.tool, sample: f, sites: new Set() };
    m.n++;
    if (e.site) m.sites.add(e.site);
    byMsg.set(k, m);
  }
}
console.log('\n자주 나온 실패');
for (const m of [...byMsg.values()].sort((a, b) => b.n - a.n).slice(0, 15)) {
  console.log(`  ${String(m.n).padStart(3)}× ${m.tool.padEnd(14)} ${m.sample}${m.sites.size ? `  [${[...m.sites].join(', ')}]` : ''}`);
}

const slow = entries.filter((e) => e.ms >= 15000).sort((a, b) => b.ms - a.ms).slice(0, 5);
if (slow.length) {
  console.log('\n오래 걸린 호출');
  for (const e of slow) console.log(`  ${Math.round(e.ms / 1000)}초 ${e.tool} ${e.site ?? ''}${e.ok ? '' : ' (실패)'}`);
}
const snaps = [...new Set(failed.map((e) => e.snapshot).filter(Boolean))].slice(-5);
if (snaps.length) {
  console.log('\n실패 때 저장한 화면 (개인정보가 들어 있을 수 있어요. 로컬에만 있어요)');
  for (const s of snaps) console.log(`  ${path.relative(process.cwd(), s) || s}`);
}
console.log(`\n기록 폴더: ${dir}`);
