// 도구 호출 기록: 어느 사이트에서 어떤 도구가 무엇 때문에 실패했는지 모아 본다 (data/logs/YYYY-MM-DD.jsonl).
// 로컬에만 쓴다. 값은 최소한만 남긴다: 4자리 이상 숫자(전화·생일·우편번호·자격번호)와 이메일은 가린다.
// 검색 팝업·주소·행 추가가 실패하면 그 화면을 한 번 저장해 둔다 (사이트·도구마다 실행당 한 번).
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

export interface LogEntry {
  /** ISO 시각 */
  t: string;
  tool: string;
  site?: string;
  path?: string;
  ms: number;
  ok: boolean;
  /** 넘긴 인자 이름들 (값은 안 남긴다) */
  args: string[];
  /** fill_fields의 "입력 결과: 성공 n · 불일치 n …" 줄 */
  summary?: string;
  /** 실패 줄 (✗ ⛔ 오류), 가린 뒤 최대 20줄 */
  fails?: string[];
  /** 실패 화면 저장 위치 */
  snapshot?: string;
}

/** 4자리 이상 숫자와 이메일을 가린다 (날짜·전화·우편번호·자격번호). 줄은 200자까지 */
export function redact(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '***@***')
    .replace(/\d[\d.\-/]{2,}\d/g, (m) => (m.replace(/\D/g, '').length >= 4 ? '#'.repeat(Math.min(m.length, 8)) : m))
    .slice(0, 200);
}

/** 결과 글에서 실패 줄만. "누르지 않는 버튼" 줄은 화면 읽기의 안내라 실패가 아니다 */
export function failureLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => (/^(✗|⛔|\? 못 찾음)/.test(l) && !/^⛔ 누르지 않는 버튼/.test(l)) || /^오류[:：]/.test(l) || /^⚠ 실패/.test(l))
    .slice(0, 20)
    .map(redact);
}

function resultText(r: CallToolResult): string {
  return r.content
    .filter((c): c is { type: 'text'; text: string } => c.type === 'text')
    .map((c) => c.text)
    .join('\n');
}

/** 화면을 저장해 둘 만한 실패 (검색 팝업·주소·행 추가: 사이트마다 화면이 달라서 고치려면 HTML이 필요하다) */
const SNAPSHOT_TOOLS = new Set(['search_pick', 'search_address', 'add_rows']);

export interface FailLogDeps {
  dir: string;
  url: () => Promise<string | undefined>;
  snapshot?: () => Promise<string[]>;
  now?: () => Date;
}

export class FailLog {
  private snapped = new Set<string>();
  private ready?: Promise<unknown>;

  constructor(private deps: FailLogDeps) {}

  async record(tool: string, args: unknown, result: CallToolResult, ms: number): Promise<LogEntry> {
    const now = this.deps.now?.() ?? new Date();
    const text = resultText(result);
    const fails = failureLines(text);
    const ok = !result.isError && !fails.length;
    const url = await this.deps.url().catch(() => undefined);
    let site: string | undefined;
    let p: string | undefined;
    try {
      if (url) {
        const u = new URL(url);
        // 로컬 파일(테스트·저장한 화면)은 file
        site = u.host || u.protocol.replace(/:$/, '');
        p = u.pathname;
      }
    } catch {
      /* about:blank 등 */
    }
    const entry: LogEntry = {
      t: now.toISOString(),
      tool,
      ...(site ? { site, path: p } : {}),
      ms,
      ok,
      args: args && typeof args === 'object' ? Object.keys(args) : [],
    };
    const summary = /^입력 결과:.*$/m.exec(text)?.[0];
    if (summary) entry.summary = summary;
    if (fails.length) entry.fails = fails;
    else if (result.isError) entry.fails = [redact(text.split('\n')[0] ?? '')];
    const snapKey = `${tool}|${site ?? ''}`;
    if (!ok && SNAPSHOT_TOOLS.has(tool) && this.deps.snapshot && !this.snapped.has(snapKey)) {
      this.snapped.add(snapKey);
      const files = await this.deps.snapshot().catch(() => [] as string[]);
      if (files[0]) entry.snapshot = path.dirname(files[0]);
    }
    await this.write(now, entry).catch(() => {});
    return entry;
  }

  private async write(now: Date, entry: LogEntry): Promise<void> {
    this.ready ??= mkdir(this.deps.dir, { recursive: true });
    await this.ready;
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    await appendFile(path.join(this.deps.dir, `${day}.jsonl`), `${JSON.stringify(entry)}\n`, 'utf8');
  }
}
