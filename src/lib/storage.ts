// やることの一覧を、ブラウザの localStorage（ブラウザの中にある小さな保存場所）に
// 読み書きする処理をまとめたファイルです。

import { isDateKey, isRepeat, isRepeatDay, parseKey, type Repeat } from "./dates";

// ===== 設定 =====
// 保存するときの名前（キー）。形を変えたときは v2 などにして、古いデータと混ざらないようにする
export const STORAGE_KEY = "todo-app:v1";
// 読めなかったデータを捨てずに逃がしておく場所
export const BROKEN_BACKUP_KEY = "todo-app:broken-backup";
// 1つのやることの最大文字数
export const MAX_TEXT_LENGTH = 100;

// やること1件の形
export type Todo = {
  id: string; // 見分けるための番号（ランダムな文字）
  text: string; // やることの文
  done: boolean; // 完了したら true
  createdAt: number; // 追加した日時（ミリ秒）
  due?: string; // 締め切り日 "YYYY-MM-DD"（無くてもよい。前の版のデータには無い）
  repeat?: Repeat; // くり返し（締め切り日から数えるので、締め切りがあるときだけ）
  repeatDay?: number; // 毎月のときの「もともとの日」（31日 → 2/28 → 3/31 と戻すため）
  fromId?: string; // くり返しの次の回なら、作るもとになった1件の id（二重に作らないため）
  edited?: boolean; // 一度でも編集したら true（手を付けた次の回は、元を未完了に戻しても消さない）
};

// 読み込みの結果。読めなかったときは、利用者に知らせるための文を付ける
export type LoadResult = { todos: Todo[]; warning: string | null };

// 1件が正しい形かを確かめる（手で書き換えられた・壊れたデータを弾くため）
function isTodo(value: unknown): value is Todo {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.text === "string" &&
    typeof v.done === "boolean" &&
    typeof v.createdAt === "number"
  );
}

// 締め切り・くり返しが正しくなければ、その項目だけを外す（くり返しは締め切りが無いと数えられない）
// 移すリンクを読むときも同じ確かめ方を使う
export function cleanTodo(todo: Todo): Todo {
  const fixed = { ...todo };
  // 中身が undefined の項目は、保存したときに消えるだけなので先に外す
  for (const key of Object.keys(fixed) as (keyof Todo)[]) if (fixed[key] === undefined) delete fixed[key];
  if (fixed.due !== undefined && !isDateKey(fixed.due)) delete fixed.due;
  if (fixed.repeat !== undefined && (!isRepeat(fixed.repeat) || !fixed.due)) delete fixed.repeat;
  if (fixed.repeatDay !== undefined && (!isRepeatDay(fixed.repeatDay) || fixed.repeat !== "monthly")) {
    delete fixed.repeatDay;
  }
  if (fixed.fromId !== undefined && typeof fixed.fromId !== "string") delete fixed.fromId;
  if (fixed.edited !== undefined && fixed.edited !== true) delete fixed.edited;
  return fixed;
}

// 保存してある一覧を読む
export function loadTodos(): LoadResult {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    // ブラウザの設定で保存場所が使えないとき（Cookie を全部ブロックしている など）
    return {
      todos: [],
      warning:
        "このブラウザでは保存場所が使えません → ブラウザの設定で Cookie とサイトデータを許可してください。",
    };
  }
  if (raw === null) return { todos: [], warning: null }; // 初めて開いたとき

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("一覧の形ではありません");
    // 締め切りだけが壊れているときは、締め切りを外してやること自体は残す（丸ごと消さない）
    const todos = parsed.filter(isTodo).map(cleanTodo);
    const skipped = parsed.length - todos.length;
    return {
      todos,
      warning:
        skipped > 0
          ? `読めないデータが ${skipped} 件あったため、表示していません。`
          : null,
    };
  } catch {
    // 壊れたデータは消さずに別の場所へ逃がし、空の一覧から始める
    try {
      localStorage.setItem(BROKEN_BACKUP_KEY, raw);
    } catch {
      // 逃がせなくても、画面は動かす
    }
    return {
      todos: [],
      warning:
        "保存されていたデータが読めなかったため、空の一覧から始めます（元のデータは別の場所に残しています）。",
    };
  }
}

// 一覧を保存する。失敗したら、利用者に見せる文を返す（成功なら null）
export function saveTodos(todos: Todo[]): string | null {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
    return null;
  } catch {
    return "保存できませんでした → ブラウザのプライベート（シークレット）モードを解除するか、空き容量を確かめてください。いまの変更は、このページを閉じると消えます。";
  }
}

// 新しいやることを1件作る
// repeatDay は次の回を作るときだけ渡す（渡さなければ締め切りの日にする）
export function createTodo(text: string, due?: string, repeat?: Repeat, repeatDay?: number): Todo {
  const todo: Todo = { id: newId(), text, done: false, createdAt: Date.now() };
  if (due) todo.due = due;
  if (due && repeat) todo.repeat = repeat;
  if (due && repeat === "monthly") todo.repeatDay = repeatDay ?? parseKey(due).day;
  return todo;
}

// 新しい番号を作る（crypto.randomUUID が無い古いブラウザでも動くように）
function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
