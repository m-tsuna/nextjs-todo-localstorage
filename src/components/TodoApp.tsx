"use client";
// やることリストの本体（ブラウザの中だけで動く部品）。
// 追加・完了・編集・削除・絞り込みと、localStorage への保存をここで行う。

import { use, useEffect, useRef, useState } from "react";
import { browser } from "react-dom";
import {
  MAX_TEXT_LENGTH,
  STORAGE_KEY,
  createTodo,
  loadTodos,
  saveTodos,
  type Todo,
} from "@/lib/storage";
import {
  MAX_YEAR,
  MIN_YEAR,
  REPEAT_LABELS,
  daysBetween,
  dueStatus,
  formatDue,
  isDateKey,
  isRepeat,
  nextDue,
  parseKey,
  sortByDue,
  todayKey,
  type DueTone,
  type Repeat,
} from "@/lib/dates";
import { isLineBrowser, isTransferHash, readTransferHash } from "@/lib/transfer";
import TransferPanel from "@/components/TransferPanel";

// ===== 設定 =====
const CHECK_SHOW_MS = 500; // ☑ を見せてから一覧を動かすまでの時間
const TOAST_MS = 6000; // お知らせ（「元に戻す」付き）を出しておく時間
const TODAY_CHECK_MS = 60_000; // 開きっぱなしで0時をまたいでも、この間隔で「今日」を決め直す

type Filter = "active" | "done" | "all";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "active", label: "未完了" },
  { key: "done", label: "完了" },
  { key: "all", label: "すべて" },
];

// 締め切りの状態ごとの見た目（色だけでなく、dueStatus の言葉とアイコンでも分かる）
const DUE_STYLE: Record<DueTone, string> = {
  overdue: "font-bold text-red-700",
  today: "font-bold text-amber-800",
  soon: "text-amber-800",
  later: "text-slate-600",
};

// 移すリンクを開いたときの状態（読めた中身、または読めなかった）
type Incoming = { items: Todo[] } | "broken";

// 画面の下に出すお知らせ。undo があれば「元に戻す」ボタンを付ける
type Toast = { id: number; message: string; undo?: () => void };

export default function TodoApp() {
  // サーバーでは作らず、ブラウザで初めて作る（保存場所はブラウザにしか無いため）
  use(browser("やることはブラウザの localStorage に保存しています"));

  // 最初に1回だけ保存場所を読む
  const [initial] = useState(loadTodos);
  const [todos, setTodos] = useState<Todo[]>(initial.todos);
  // タイマーの中からも最新の一覧を使えるよう、同じものを ref にも持つ
  const todosRef = useRef<Todo[]>(initial.todos);

  const [warning, setWarning] = useState<string | null>(initial.warning);
  const [filter, setFilter] = useState<Filter>("active"); // よく使う「未完了」を最初に出す
  const [text, setText] = useState("");
  const [due, setDue] = useState(""); // 追加欄の締め切り（空なら無し）
  // 日付を途中までしか入れていない（ブラウザは値を「空」と伝えてくる）ときは true
  const [dueIncomplete, setDueIncomplete] = useState(false);
  const [repeat, setRepeat] = useState<Repeat | "">(""); // 追加欄のくり返し（空なら無し）
  const [ask, setAsk] = useState<string | null>(null); // 追加の前に一言聞く文
  // 今日の日付。開いたときに決め、画面に戻ってきたときに決め直す（日付をまたいだとき用）
  const [today, setToday] = useState(todayKey);
  const [pendingIds, setPendingIds] = useState<string[]>([]); // ☑ を見せている途中の行
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editDue, setEditDue] = useState("");
  const [editDueIncomplete, setEditDueIncomplete] = useState(false);
  const [editRepeat, setEditRepeat] = useState<Repeat | "">("");
  const [toast, setToast] = useState<Toast | null>(null);
  const [incoming, setIncoming] = useState<Incoming | null>(null); // 移すリンクから読んだもの
  const [inLine] = useState(() => isLineBrowser(navigator.userAgent)); // LINE の中のブラウザか

  const inputRef = useRef<HTMLInputElement>(null);
  // 入れかけの日付は値が「空」なので、消すときは欄を直接空にする
  const dueRef = useRef<HTMLInputElement>(null);
  const editDueRef = useRef<HTMLInputElement>(null);
  const toastSeq = useRef(0); // お知らせの通し番号（出し直したことを画面に伝える）
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // 一覧を変えて保存する（すべての変更はここを通す）
  function commit(next: Todo[]) {
    todosRef.current = next;
    setTodos(next);
    const error = saveTodos(next);
    if (error) setWarning(error);
  }

  // お知らせを出す（前のお知らせは置き換える）
  function showToast(message: string, undo?: () => void) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, message, undo });
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }

  // 移すリンク（URL の #move=…）で開いたら、中身を読んで「足しますか？」を出す。
  // 開いたままのタブにリンクを貼ったとき（# のうしろだけが変わる）も拾う
  useEffect(() => {
    function readHash() {
      // 移すリンクでなくなったら（戻るボタンなど）枠を閉じる。読むのはすぐ終わる
      if (!isTransferHash(location.hash)) {
        setIncoming(null);
        return;
      }
      const items = readTransferHash(location.hash);
      setIncoming(items ? { items } : "broken");
    }
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);

  // 移すリンクを読み終えたら、URL から # のうしろを消す（開き直しても二重に読まない）
  function closeIncoming() {
    history.replaceState(null, "", location.pathname);
    setIncoming(null);
  }

  // 移すリンクの中身を、いまのリストに足す。同じもの（同じ番号）がある分は足さない
  function addIncoming(items: Todo[]) {
    const have = new Set(todosRef.current.map((t) => t.id));
    const added = items.filter((t) => !have.has(t.id));
    const skipped = items.length - added.length;
    if (added.length > 0) commit([...added, ...todosRef.current]);
    closeIncoming();
    setFilter("active");
    if (added.length === 0) {
      showToast(`${skipped}件とも、すでにありました`);
      return;
    }
    const addedIds = new Set(added.map((t) => t.id));
    showToast(`${added.length}件を追加しました${skipped ? `（${skipped}件はすでにありました）` : ""}`, () => {
      commit(
        todosRef.current.filter(
          (t) => !addedIds.has(t.id) && !(t.fromId && addedIds.has(t.fromId) && !t.done && !t.edited),
        ),
      );
      setToast(null);
    });
  }

  // 別のタブで変更されたら、この画面にも自動で反映する（読み直しボタンを押さなくてよい）
  useEffect(() => {
    function onStorage(e: StorageEvent) {
      if (e.key !== null && e.key !== STORAGE_KEY) return;
      const result = loadTodos();
      todosRef.current = result.todos;
      setTodos(result.todos);
    }
    window.addEventListener("storage", onStorage);
    // 開きっぱなしで日付が変わっても「あと○日」がずれないよう、戻ってきたら今日を決め直す
    const refreshToday = () => setToday(todayKey());
    const todayTimer = setInterval(refreshToday, TODAY_CHECK_MS);
    window.addEventListener("focus", refreshToday);
    document.addEventListener("visibilitychange", refreshToday);
    const timers = checkTimers.current;
    return () => {
      window.removeEventListener("storage", onStorage);
      clearInterval(todayTimer);
      window.removeEventListener("focus", refreshToday);
      document.removeEventListener("visibilitychange", refreshToday);
      timers.forEach(clearTimeout);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // ===== 追加 =====
  const trimmed = text.trim();
  // 年を5けたで入れた など、保存しても読み直せない日付は受け付けない
  const dueInvalid = dueIncomplete || (due !== "" && !isDateKey(due));
  const editDueInvalid = editDueIncomplete || (editDue !== "" && !isDateKey(editDue));

  function addTodo(force: boolean) {
    if (!trimmed || dueInvalid) return;
    if (!force) {
      // 同じ文の未完了がある・締め切りが過去 のときは、一言聞く（押し間違い・打ち間違いを防ぐ）
      const questions: string[] = [];
      const duplicate = todosRef.current.some((t) => !t.done && t.text === trimmed);
      if (duplicate) questions.push(`「${trimmed}」はすでにあります。`);
      if (due && daysBetween(today, due) < 0) {
        questions.push(`締め切りが過去の日付（${formatDue(due)}）です。`);
      }
      if (questions.length > 0) {
        const ending = duplicate && questions.length === 1 ? "もう1つ追加しますか？" : "このまま追加しますか？";
        setAsk(`${questions.join("")}${ending}`);
        return;
      }
    }
    const todo = createTodo(trimmed, due || undefined, (due && repeat) || undefined);
    commit([todo, ...todosRef.current]); // 新しいものを一番上に（締め切りのあるものは表示のときに並べ替える）
    setText("");
    setDue("");
    setDueIncomplete(false);
    setRepeat("");
    setAsk(null);
    if (filter === "done") setFilter("active"); // 追加したものが見える絞り込みにする
    showToast(`「${trimmed}」を追加しました`);
    inputRef.current?.focus();
  }

  // ===== 完了・未完了に戻す =====
  // 押した瞬間に ☑ と取り消し線を見せ、0.5秒後に一覧を動かす
  function toggleDone(todo: Todo) {
    if (checkTimers.current.has(todo.id)) return; // 見せている途中の2回押しは無視
    setPendingIds((ids) => [...ids, todo.id]);
    const timer = setTimeout(() => {
      checkTimers.current.delete(todo.id);
      setPendingIds((ids) => ids.filter((id) => id !== todo.id));
      const current = todosRef.current.find((t) => t.id === todo.id);
      if (!current) return; // その間に別のタブで消されていたら何もしない
      const nextDone = !current.done;
      const { list, next } = setDone(todosRef.current, current.id, nextDone, todayKey());
      commit(list);
      const message = nextDone
        ? `「${current.text}」を完了にしました${next?.due ? `。次は ${formatDue(next.due)}` : ""}`
        : `「${current.text}」を未完了に戻しました`;
      showToast(message, () => {
        // 「元に戻す」も ☐ を押し直したのと同じ決まりで戻す（次の回の扱いも同じ）
        commit(setDone(todosRef.current, current.id, !nextDone, todayKey()).list);
        setToast(null);
      });
    }, CHECK_SHOW_MS);
    checkTimers.current.set(todo.id, timer);
  }

  // ===== 削除 =====
  // 確認の画面は出さず、すぐ消して「元に戻す」を出す
  function deleteTodo(todo: Todo) {
    const index = todosRef.current.findIndex((t) => t.id === todo.id);
    if (index === -1) return;
    commit(todosRef.current.filter((t) => t.id !== todo.id));
    if (editingId === todo.id) setEditingId(null);
    showToast(`「${todo.text}」を削除しました`, () => {
      if (todosRef.current.some((t) => t.id === todo.id)) return;
      const next = [...todosRef.current];
      next.splice(Math.min(index, next.length), 0, todo); // 元の場所に戻す
      commit(next);
      setToast(null);
    });
  }

  // ===== 編集 =====
  function startEdit(todo: Todo) {
    setEditingId(todo.id);
    setEditText(todo.text);
    setEditDue(todo.due ?? "");
    setEditDueIncomplete(false);
    setEditRepeat(todo.repeat ?? "");
  }

  function saveEdit() {
    const value = editText.trim();
    const target = todosRef.current.find((t) => t.id === editingId);
    if (!value || !target || editDueInvalid) return;
    setEditingId(null);
    const after = {
      text: value,
      due: editDue || undefined,
      repeat: (editDue && editRepeat) || undefined,
      // 毎月の「もともとの日」は、日付もくり返しも変えていなければそのまま（変えたら新しい日付の日にする）
      repeatDay: undefined as number | undefined,
    };
    if (after.due === target.due && after.repeat === target.repeat) after.repeatDay = target.repeatDay;
    if (after.text === target.text && after.due === target.due && after.repeat === target.repeat) {
      return; // 変わっていなければ何もしない
    }
    // 直す前の文・締め切り・くり返しを覚えておき、「元に戻す」ではこの3つだけを戻す
    const before = { text: target.text, due: target.due, repeat: target.repeat, repeatDay: target.repeatDay };
    const wasEdited = target.edited; // 「元に戻す」では、編集したしるしも前のままに戻す
    // edited：編集したしるし（くり返しの次の回を、元の「未完了に戻す」で消さないため）
    commit(todosRef.current.map((t) => (t.id === target.id ? withFields({ ...t, edited: true }, after) : t)));
    showToast(`「${value}」に直しました`, () => {
      commit(
        todosRef.current.map((t) => {
          if (t.id !== target.id) return t;
          const back = withFields(t, before);
          if (!wasEdited) delete back.edited;
          return back;
        }),
      );
      setToast(null);
    });
  }

  // ===== 絞り込み =====
  const counts = {
    active: todos.filter((t) => !t.done).length,
    done: todos.filter((t) => t.done).length,
    all: todos.length,
  };
  const filtered = todos.filter((t) =>
    filter === "all" ? true : filter === "done" ? t.done : !t.done,
  );
  // 未完了は締め切りの近い順。完了は今までどおり。すべては「未完了（近い順）→ 完了」
  const visible =
    filter === "done"
      ? filtered
      : [...sortByDue(filtered.filter((t) => !t.done)), ...filtered.filter((t) => t.done)];
  const emptyMessage =
    todos.length === 0
      ? "まだ何もありません。上の欄にやることを書いて「追加」を押してください。"
      : filter === "active"
        ? "未完了のやることはありません 🎉"
        : filter === "done"
          ? "完了したやることはまだありません。"
          : "";

  return (
    <div>
      {/* 移すリンクで開いたとき：中身を見せて、足すかどうかを聞く（勝手に足さない） */}
      {incoming && (
        <IncomingBanner incoming={incoming} inLine={inLine} onAdd={addIncoming} onClose={closeIncoming} />
      )}

      {/* 保存できない・読めなかったときのお知らせ */}
      {warning && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-lg border-2 border-amber-500 bg-amber-50 p-3 text-base"
        >
          <span aria-hidden="true">⚠️</span>
          <p className="flex-1">{warning}</p>
          <button
            type="button"
            onClick={() => setWarning(null)}
            className="min-h-11 rounded-md px-3 font-bold underline"
          >
            閉じる
          </button>
        </div>
      )}

      {/* 入力欄：入れる項目を1つの枠にまとめ、上から「やること → 締め切り・くり返し → 追加」の順に並べる */}
      <form
        aria-labelledby="add-heading"
        onSubmit={(e) => {
          e.preventDefault();
          addTodo(false);
        }}
        className="rounded-xl border-2 border-slate-300 bg-white p-4 shadow-sm"
      >
        <h2 id="add-heading" className="mb-3 text-lg font-bold">
          ＋ やることを追加
        </h2>
        <label htmlFor="new-todo" className="mb-1 block text-base font-bold">
          やること
        </label>
        <input
          id="new-todo"
          ref={inputRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setAsk(null);
          }}
          maxLength={MAX_TEXT_LENGTH}
          placeholder="例：牛乳を買う"
          autoComplete="off"
          className="min-h-12 w-full rounded-lg border-2 border-slate-400 bg-white px-3 text-base"
        />
        {/* なくてもよい項目は、薄い色の囲みにまとめる。見出し（左）と入れる欄（右）を縦にそろえる */}
        <fieldset className="mt-3 rounded-lg bg-slate-50 p-3">
          <legend className="sr-only">締め切りとくり返し（なくてもよい）</legend>
          <p className="mb-2 text-base text-slate-600">なくてもよい項目</p>
          <div className="grid grid-cols-[4.5rem_1fr] items-center gap-x-2 gap-y-3">
          <label htmlFor="new-due" className="self-start pt-2.5 text-base font-bold">
            締め切り
          </label>
          <div className="flex flex-wrap items-center gap-2">
          <input
            id="new-due"
            ref={dueRef}
            type="date"
            min={`${MIN_YEAR}-01-01`}
            max={`${MAX_YEAR}-12-31`}
            value={due}
            onChange={(e) => {
              setDue(e.target.value);
              setDueIncomplete(e.target.validity.badInput);
              if (!e.target.value) setRepeat(""); // くり返しは日付から数えるので、日付が空なら外す
              setAsk(null);
            }}
            // 途中まで入れたときは値が「空」のまま変わらず onChange が来ないので、キーを離したときと離れたときにも確かめる
            onKeyUp={(e) => setDueIncomplete(e.currentTarget.validity.badInput)}
            onBlur={(e) => setDueIncomplete(e.currentTarget.validity.badInput)}
            className="min-h-11 rounded-lg border-2 border-slate-400 bg-white px-2 text-base"
          />
          {(due || dueIncomplete) && (
            <button
              type="button"
              onClick={() => {
                if (dueRef.current) dueRef.current.value = "";
                setDue("");
                setDueIncomplete(false);
                setRepeat(""); // くり返しは日付から数えるので、一緒に外す
                setAsk(null);
              }}
              className="min-h-11 rounded-md px-3 text-base underline"
            >
              日付を消す
            </button>
          )}
          </div>
          <label htmlFor="new-repeat" className="self-start pt-2.5 text-base font-bold">
            くり返し
          </label>
          <div className="flex flex-wrap items-center gap-2">
          <RepeatSelect
            id="new-repeat"
            value={repeat}
            onChange={setRepeat}
            disabled={!due || dueInvalid}
          />
          {!due && <span className="w-full text-base text-slate-600">締め切りを入れると選べます</span>}
          </div>
          </div>
          {dueInvalid && <DateError />}
        </fieldset>
        <button
          type="submit"
          disabled={!trimmed || dueInvalid}
          className="mt-3 min-h-12 w-full rounded-lg bg-blue-700 px-5 text-base font-bold text-white disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
        >
          ＋ 追加
        </button>
        {ask && (
          <div role="alert" className="mt-2 rounded-lg bg-amber-50 p-3 text-base">
            <p>
              <span aria-hidden="true">⚠️ </span>
              {ask}
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => addTodo(true)}
                className="min-h-11 rounded-md border-2 border-slate-500 bg-white px-4 font-bold"
              >
                追加する
              </button>
              <button
                type="button"
                onClick={() => setAsk(null)}
                className="min-h-11 rounded-md px-4 underline"
              >
                やめる
              </button>
            </div>
          </div>
        )}
      </form>

      {/* 絞り込み（選んでいるものは色だけでなく、太字・下線・✓でも分かる） */}
      <div role="group" aria-label="表示するやること" className="mt-6 flex gap-1 border-b-2 border-slate-200">
        {FILTERS.map((f) => {
          const selected = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={selected}
              onClick={() => setFilter(f.key)}
              className={`-mb-0.5 min-h-11 flex-1 border-b-4 px-2 text-base ${
                selected
                  ? "border-blue-700 font-bold text-blue-800"
                  : "border-transparent text-slate-600"
              }`}
            >
              {selected && <span aria-hidden="true">✓ </span>}
              {f.label}（{counts[f.key]}）
            </button>
          );
        })}
      </div>

      {/* 一覧 */}
      {visible.length === 0 ? (
        <p className="py-10 text-center text-base text-slate-600">{emptyMessage}</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-200">
          {visible.map((todo) => {
            const pending = pendingIds.includes(todo.id);
            // 見せている途中は、押したあとの見た目にする
            const shownDone = pending ? !todo.done : todo.done;
            const editing = editingId === todo.id;
            return (
              <li key={todo.id} className="flex items-center gap-2 py-2">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={shownDone}
                  aria-label={`「${todo.text}」を${todo.done ? "未完了に戻す" : "完了にする"}`}
                  onClick={() => toggleDone(todo)}
                  className="flex size-11 shrink-0 items-center justify-center rounded-md"
                >
                  <span
                    aria-hidden="true"
                    className={`flex size-7 items-center justify-center rounded-md border-2 text-lg font-bold ${
                      shownDone
                        ? "border-green-700 bg-green-700 text-white"
                        : "border-slate-500 bg-white text-transparent"
                    }`}
                  >
                    ✓
                  </span>
                </button>

                {editing ? (
                  <form
                    className="flex min-w-0 flex-1 flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveEdit();
                    }}
                  >
                    <input
                      autoFocus
                      aria-label="やることを直す"
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      maxLength={MAX_TEXT_LENGTH}
                      className="min-h-11 min-w-0 flex-1 basis-40 rounded-md border-2 border-blue-700 bg-white px-2 text-base"
                    />
                    <div className="flex w-full flex-wrap items-center gap-2">
                      <input
                        ref={editDueRef}
                        type="date"
                        aria-label="締め切りを直す"
                        min={`${MIN_YEAR}-01-01`}
                        max={`${MAX_YEAR}-12-31`}
                        value={editDue}
                        onChange={(e) => {
                          setEditDue(e.target.value);
                          setEditDueIncomplete(e.target.validity.badInput);
                          if (!e.target.value) setEditRepeat("");
                        }}
                        onKeyUp={(e) => setEditDueIncomplete(e.currentTarget.validity.badInput)}
                        onBlur={(e) => setEditDueIncomplete(e.currentTarget.validity.badInput)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="min-h-11 rounded-md border-2 border-slate-400 bg-white px-2 text-base"
                      />
                      {(editDue || editDueIncomplete) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (editDueRef.current) editDueRef.current.value = "";
                            setEditDue("");
                            setEditDueIncomplete(false);
                            setEditRepeat("");
                          }}
                          className="min-h-11 rounded-md px-3 text-base underline"
                        >
                          日付を消す
                        </button>
                      )}
                      <RepeatSelect
                        ariaLabel="くり返しを直す"
                        value={editRepeat}
                        onChange={setEditRepeat}
                        disabled={!editDue || editDueInvalid}
                      />
                      {editDueInvalid && <DateError />}
                    </div>
                    <button
                      type="submit"
                      disabled={!editText.trim() || editDueInvalid}
                      className="min-h-11 rounded-md bg-blue-700 px-3 font-bold text-white disabled:bg-slate-300 disabled:text-slate-600"
                    >
                      保存
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="min-h-11 rounded-md px-3 underline"
                    >
                      やめる
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => startEdit(todo)}
                        title="押すと直せます"
                        aria-label={`「${todo.text}」を直す`}
                        className={`min-h-11 w-full rounded-md px-1 text-left text-base [overflow-wrap:anywhere] ${
                          shownDone ? "text-slate-500 line-through" : ""
                        }`}
                      >
                        {todo.text}
                      </button>
                      {todo.due && (
                        <DueBadge due={todo.due} repeat={todo.repeat} today={today} done={shownDone} />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteTodo(todo)}
                      aria-label={`「${todo.text}」を削除`}
                      className="flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2 text-base text-red-700"
                    >
                      <span aria-hidden="true">🗑</span>削除
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <TransferPanel todos={todos} onCopied={(message) => showToast(message)} />

      <p className="mt-6 text-sm text-slate-600">
        文字を押すと直せます。データはこの端末のブラウザに自動で保存されます（ほかの端末とは共有されません。移すときは「📲 ほかの端末に移す」から）。
      </p>

      {/* お知らせ（画面の下）。読み上げソフトにも伝わるよう aria-live にする */}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 flex justify-center px-4">
        {toast && (
          <div
            key={toast.id}
            className="pointer-events-auto flex max-w-xl items-center gap-3 rounded-lg bg-slate-900 py-2 pl-4 pr-2 text-base text-white shadow-lg"
          >
            <span aria-hidden="true">✔</span>
            <p className="[overflow-wrap:anywhere]">{toast.message}</p>
            {toast.undo && (
              <button
                type="button"
                onClick={toast.undo}
                className="min-h-11 shrink-0 rounded-md px-3 font-bold text-sky-300 underline"
              >
                元に戻す
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// 移すリンクで開いたときに一番上に出す枠
function IncomingBanner({
  incoming,
  inLine,
  onAdd,
  onClose,
}: {
  incoming: Incoming;
  inLine: boolean;
  onAdd: (items: Todo[]) => void;
  onClose: () => void;
}) {
  const box = "mb-4 rounded-lg border-2 p-3 text-base";
  if (incoming === "broken") {
    return (
      <div role="alert" className={`${box} border-amber-500 bg-amber-50`}>
        <p>
          ⚠️ 移すリンクが読めませんでした → 元の端末でもう一度リンクを作り、最後までコピーされているか確かめてください。
        </p>
        <button type="button" onClick={onClose} className="mt-2 min-h-11 rounded-md px-3 font-bold underline">
          閉じる
        </button>
      </div>
    );
  }
  const { items } = incoming;
  return (
    <div role="alert" className={`${box} border-blue-600 bg-blue-50`}>
      {inLine && (
        <p className="mb-2 font-bold text-red-700">
          LINE の中で開いています。ここに足しても、いつものブラウザには入りません → 右上のメニューから「ブラウザで開く」を選んでください。
        </p>
      )}
      {items.length === 0 ? (
        <p>移すリンクに、未完了のやることは入っていませんでした。</p>
      ) : (
        <>
          <p className="font-bold">📲 移すリンクから {items.length}件 のやることを読み込みます</p>
          <ul className="mt-1 list-disc pl-6">
            {items.slice(0, 3).map((t) => (
              <li key={t.id} className="[overflow-wrap:anywhere]">
                {t.text}
                {t.due && <span className="ml-2 text-slate-600">📅 {formatDue(t.due)}</span>}
                {t.repeat && <span className="ml-2 inline-block whitespace-nowrap text-slate-600">🔁 {REPEAT_LABELS[t.repeat]}</span>}
              </li>
            ))}
          </ul>
          {items.length > 3 && <p className="text-slate-600">ほか {items.length - 3}件</p>}
        </>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => onAdd(items)}
            className="min-h-11 rounded-lg bg-blue-700 px-4 font-bold text-white"
          >
            いまのリストに足す
          </button>
        )}
        <button type="button" onClick={onClose} className="min-h-11 rounded-lg px-4 underline">
          {items.length > 0 ? "やめる" : "閉じる"}
        </button>
      </div>
    </div>
  );
}

// 文・締め切り・くり返しを入れ替えた1件を作る（無いものは項目ごと消す）
function withFields(
  todo: Todo,
  fields: { text: string; due: string | undefined; repeat: Repeat | undefined; repeatDay: number | undefined },
): Todo {
  const next: Todo = { ...todo, text: fields.text };
  if (fields.due) next.due = fields.due;
  else delete next.due;
  if (fields.due && fields.repeat) next.repeat = fields.repeat;
  else delete next.repeat;
  if (fields.due && fields.repeat === "monthly") next.repeatDay = fields.repeatDay ?? parseKey(fields.due).day;
  else delete next.repeatDay;
  return next;
}

// 1件を完了・未完了にした一覧を作る。くり返しのものは、次の回もここで扱う
// - 完了にしたとき：その1件から作った次の回（fromId が同じもの）がまだ無ければ1件作る
//   （完了 → 未完了 → 完了 でも二重にならない。9999年を超えるなど日付が作れなければ作らない）
// - 未完了に戻したとき：作った次の回が、まだ誰も手を付けていなければ消す
//   （次の回が未完了で、一度も編集していない。元の1件をあとで直していても同じ）
function setDone(todos: Todo[], id: string, done: boolean, today: string): { list: Todo[]; next: Todo | null } {
  const target = todos.find((t) => t.id === id);
  if (!target) return { list: todos, next: null };
  const list = todos.map((t) => (t.id === id ? { ...t, done } : t));
  if (done) {
    if (!target.repeat || !target.due || list.some((t) => t.fromId === id)) return { list, next: null };
    const due = nextDue(target.due, target.repeat, today, target.repeatDay);
    if (!due) return { list, next: null };
    const next = { ...createTodo(target.text, due, target.repeat, target.repeatDay), fromId: id };
    return { list: [next, ...list], next };
  }
  return { list: list.filter((t) => !(t.fromId === id && !t.done && !t.edited)), next: null };
}

// くり返しを選ぶ欄
function RepeatSelect({
  id,
  ariaLabel,
  value,
  onChange,
  disabled,
}: {
  id?: string;
  ariaLabel?: string;
  value: Repeat | "";
  onChange: (value: Repeat | "") => void;
  disabled?: boolean;
}) {
  return (
    <select
      id={id}
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(isRepeat(e.target.value) ? e.target.value : "")}
      className="min-h-11 rounded-lg border-2 border-slate-400 bg-white px-2 text-base disabled:bg-slate-100 disabled:text-slate-500"
    >
      <option value="">なし</option>
      {(Object.keys(REPEAT_LABELS) as Repeat[]).map((r) => (
        <option key={r} value={r}>
          {REPEAT_LABELS[r]}
        </option>
      ))}
    </select>
  );
}

// 文の下に出す締め切りとくり返しの表示。完了したものは「〇日過ぎ」で責めず、日付だけを出す
function DueBadge({
  due,
  repeat,
  today,
  done,
}: {
  due: string;
  repeat?: Repeat;
  today: string;
  done: boolean;
}) {
  const repeatLabel = repeat && <span className="ml-2 inline-block whitespace-nowrap text-slate-600">🔁 {REPEAT_LABELS[repeat]}</span>;
  if (done) {
    return (
      <p className="px-1 text-base text-slate-500">
        📅 {formatDue(due)}
        {repeatLabel}
      </p>
    );
  }
  const { tone, label } = dueStatus(due, today);
  return (
    <p className={`px-1 text-base ${DUE_STYLE[tone]}`}>
      {label}
      {repeatLabel}
    </p>
  );
}

// 日付が正しくないときの知らせ（何が起きたか → どうすればよいか）
function DateError() {
  return (
    <p role="alert" className="w-full text-base font-bold text-red-700">
      <span aria-hidden="true">⚠ </span>
      日付が正しくないか、途中までしか入っていません → 年（{MIN_YEAR}〜{MAX_YEAR} の4けた）・月・日をすべて入れるか、「日付を消す」を押してください。
    </p>
  );
}
