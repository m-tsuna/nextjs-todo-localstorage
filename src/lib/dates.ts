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

// ===== くり返し =====
export type Repeat = "daily" | "weekly" | "monthly";
export const REPEAT_LABELS: Record<Repeat, string> = {
  daily: "毎日",
  weekly: "毎週",
  monthly: "毎月",
};
export function isRepeat(value: unknown): value is Repeat {
  return value === "daily" || value === "weekly" || value === "monthly";
}

// 日付に n 回分のくり返しを足す。毎月で次の月に無い日（31日など）は、その月の最後の日にする
// day：毎月のときに使う「もともとの日」。2/28 に縮んだあとも 3/31 に戻せるよう、最初の日付の日を渡す
export function addRepeat(key: string, repeat: Repeat, n: number, day = parseKey(key).day): string {
  const { year, month } = parseKey(key);
  if (repeat === "monthly") {
    const total = month - 1 + n; // 0 から数えた月
    const y = year + Math.floor(total / 12);
    const m = (total % 12) + 1;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate(); // 次の月の0日＝その月の最後の日
    return toKey(y, m, Math.min(day, lastDay));
  }
  const d = new Date(Date.UTC(year, month - 1, parseKey(key).day + (repeat === "daily" ? n : 7 * n)));
  return toKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

// 次の回の締め切り：今の締め切りに1回分ずつ足して、今日より後になる最初の日
// （遅れて完了しても、過去の日付の分がたまらない）
// 9999年を超えるなど、正しい日付にならないときは null（次の回は作らない）
export function nextDue(due: string, repeat: Repeat, today: string, day?: number): string | null {
  let n = 1;
  let next = addRepeat(due, repeat, n, day);
  while (daysBetween(today, next) <= 0) {
    n += 1;
    next = addRepeat(due, repeat, n, day);
  }
  return isDateKey(next) ? next : null;
}

// 毎月のときに覚えておく「もともとの日」（1〜31）かを確かめる
export function isRepeatDay(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 31;
}
