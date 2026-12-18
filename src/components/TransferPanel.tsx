"use client";
// 「📲 ほかの端末に移す」の部品。未完了のやることを入れた「移すリンク」を作り、
// スマホは共有の画面（LINE など）で送り、パソコンなどはコピーして送れるようにする。
//
// 共有の画面とコピーは「押したその場」でしか許されない（iPhone の Safari は、await のあとだと断る）。
// リンクは待たずに作れるので、表示のたびに作り、ボタンではすぐに呼ぶ。

import { useMemo, useRef, useState } from "react";
import type { Todo } from "@/lib/storage";
import { LINK_WARN_LENGTH, makeTransferLink } from "@/lib/transfer";

// ===== 設定 =====
const SHARE_GUARD_MS = 1000; // 共有の2回押しを防ぐ時間（iPhone は閉じた知らせが来ないため、時間で区切る）
const SHARE_TITLE = "やることリスト（移すリンク）";
// 指で操作できる端末か（any-pointer：キーボードやトラックパッドを付けた iPad も、指で触れれば含める）
const TOUCH_DEVICE_QUERY = "(any-pointer: coarse)";

export default function TransferPanel({
  todos,
  onCopied,
}: {
  todos: Todo[];
  onCopied: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<"share" | "copy" | null>(null); // 送れなかったときの知らせ
  const sharingSince = useRef(0);
  const activeCount = todos.filter((t) => !t.done).length;
  // 「送る」はスマホだけに出す。パソコンでも共有の画面は開くが、LINE が選べない（本人が試して分かった）。
  // 指で操作できる端末（any-pointer: coarse）＝スマホ・タブレットとみなす
  const canShare =
    typeof navigator.share === "function" && window.matchMedia(TOUCH_DEVICE_QUERY).matches;
  // 一覧が変わるたびに作り直す（待たずに作れる）
  const url = useMemo(
    () => (open && activeCount > 0 ? makeTransferLink(todos, location.origin) : null),
    [open, activeCount, todos],
  );
  const tooLong = url !== null && url.length > LINK_WARN_LENGTH;

  function share() {
    if (!url || Date.now() - sharingSince.current < SHARE_GUARD_MS) return;
    sharingSince.current = Date.now();
    setProblem(null);
    navigator.share({ title: SHARE_TITLE, url }).catch((e: unknown) => {
      // 自分で閉じた（キャンセル）とき以外は、コピーで送ってもらう
      if (!(e instanceof DOMException && e.name === "AbortError")) setProblem("share");
    });
  }

  function copy() {
    if (!url) return;
    setProblem(null);
    // https でないページなどでは、コピーの機能そのものが無い → 手でコピーする欄を出す
    if (!navigator.clipboard?.writeText) {
      setProblem("copy");
      return;
    }
    // writeText は押したその場で呼ぶ（await のあとだと断られる）
    navigator.clipboard
      .writeText(url)
      .then(() => onCopied("リンクをコピーしました → LINE やメールに貼り付けて、移したい端末に送ってください"))
      .catch(() => setProblem("copy"));
  }

  return (
    <section className="mt-6">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="min-h-11 rounded-lg border-2 border-slate-400 bg-white px-4 text-base font-bold"
      >
        📲 ほかの端末に移す
      </button>
      {open && (
        <div className="mt-2 rounded-lg border-2 border-slate-300 bg-white p-3 text-base">
          {activeCount === 0 ? (
            <p>未完了のやることが無いので、移すものはありません。</p>
          ) : (
            <>
              <p>
                未完了の <b>{activeCount}件</b> をリンクにして送ります。移したい端末でリンクを開き、「いまのリストに足す」を押してください（完了したものは移しません）。
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {canShare && (
                  <button
                    type="button"
                    onClick={share}
                    disabled={!url}
                    className="min-h-11 rounded-lg bg-blue-700 px-4 font-bold text-white disabled:bg-slate-300 disabled:text-slate-600"
                  >
                    送る（LINE など）
                  </button>
                )}
                <button
                  type="button"
                  onClick={copy}
                  disabled={!url}
                  className={`min-h-11 rounded-lg px-4 font-bold disabled:bg-slate-300 disabled:text-slate-600 ${
                    canShare ? "border-2 border-blue-700 text-blue-800" : "bg-blue-700 text-white"
                  }`}
                >
                  {problem === "share" ? "コピーする" : "リンクをコピー"}
                </button>
              </div>
              {tooLong && (
                <p role="alert" className="mt-2 text-amber-800">
                  ⚠️ 未完了が多く、リンクが長くなっています（{url.length}文字）。LINE では途中で切れることがあります → メールで送るか、終わったものを完了にしてから作り直してください。
                </p>
              )}
              {problem === "share" && (
                <p role="alert" className="mt-2 text-red-700">
                  共有の画面を開けませんでした → 「コピーする」を押して、LINE やメールに貼り付けてください。
                </p>
              )}
              {problem === "copy" && url && (
                <div role="alert" className="mt-2">
                  <p className="text-red-700">
                    コピーできませんでした → 下のリンクを長押しして（パソコンは選んで Windows は Ctrl+C、Mac は ⌘C）コピーしてください。
                  </p>
                  <textarea
                    readOnly
                    value={url}
                    aria-label="移すリンク"
                    onFocus={(e) => e.currentTarget.select()}
                    className="mt-1 h-24 w-full rounded-md border-2 border-slate-400 p-2 text-base [overflow-wrap:anywhere]"
                  />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
