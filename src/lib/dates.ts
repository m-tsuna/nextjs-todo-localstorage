// 締め切り日の計算と表示をまとめたファイルです。
// 日付は "2026-12-25" の形の文字（その端末の時刻での日付）で扱います。
// 時刻を持たないので、「あと何日」を数えるときに時差や夏時間でずれません。

// ===== 設定 =====
// この日数以内の締め切りは「もうすぐ」として目立たせる（今日は別扱い）
export const SOON_DAYS = 2;
// 受け付ける年の範囲（日付欄は5けたの年も入れられてしまうため。100年より前は計算もずれる）
export const MIN_YEAR = 1900;
export const MAX_YEAR = 9999;
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

// 今日の日付を "YYYY-MM-DD" で返す（その端末の時刻で）
export function todayKey(): string {
  const d = new Date();
  return toKey(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

// 年・月・日から "YYYY-MM-DD" を作る
export function toKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// "YYYY-MM-DD" を年・月・日に分ける
export function parseKey(key: string): { year: number; month: number; day: number } {
  const [year, month, day] = key.split("-").map(Number);
  return { year, month, day };
}

// 正しい日付の文字かを確かめる（入力と保存データの確認に使う）
export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const { year, month, day } = parseKey(value);
  if (year < MIN_YEAR || year > MAX_YEAR) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

// from から to まで何日あるか（to が前なら負の数）
export function daysBetween(from: string, to: string): number {
  const a = parseKey(from);
  const b = parseKey(to);
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000,
  );
}

// "12/25（金）" の形にする
export function formatDue(key: string): string {
  const { year, month, day } = parseKey(key);
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${month}/${day}（${weekday}）`;
}

// 締め切りの状態。色だけでなく、アイコンと言葉でも分かるようにする
export type DueTone = "overdue" | "today" | "soon" | "later";
export function dueStatus(due: string, today: string): { tone: DueTone; label: string } {
  const left = daysBetween(today, due);
  if (left < 0) return { tone: "overdue", label: `⚠ ${formatDue(due)} ${-left}日過ぎ` };
  if (left === 0) return { tone: "today", label: "⏰ 今日まで" };
  return {
    tone: left <= SOON_DAYS ? "soon" : "later",
    label: `📅 ${formatDue(due)} あと${left}日`,
  };
}

// 一覧の並び順：締め切りのあるものを近い順に上へ、締め切りの無いものはその下に今の順のまま
export function sortByDue<T extends { due?: string }>(items: T[]): T[] {
  const withDue = items.filter((t) => t.due).sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : 0));
  const withoutDue = items.filter((t) => !t.due);
  return [...withDue, ...withoutDue];
}
