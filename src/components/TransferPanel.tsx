"use client";
// 「📲 ほかの端末に移す」の部品。未完了のやることを入れた「移すリンク」を作り、
// スマホは共有の画面（LINE など）で送り、パソコンなどはコピーして送れるようにする。
//
// 共有の画面とコピーは「押したその場」でしか許されない（iPhone の Safari は、await のあとだと断る）。
// そのため、枠を開いたときに先にリンクを作っておき、ボタンではすぐに呼ぶ。

import { useEffect, useRef, useState } from "react";
import type { Todo } from "@/lib/storage";
import { canTransfer, makeTransferLink } from "@/lib/transfer";

// ===== 設定 =====
const SHARE_GUARD_MS = 1000; // 共有の2回押しを防ぐ時間（iPhone は閉じた知らせが来ないため、時間で区切る）
const SHARE_TITLE = "やることリスト（移すリンク）";

export default function TransferPanel({
  todos,
  onCopied,
}: {
  todos: Todo[];
  onCopied: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<{ for: Todo[]; url: string } | null>(null); // どの一覧から作ったリンクか
  const [problem, setProblem] = useState<"share" | "copy" | "make" | null>(null); // 送れなかったときの知らせ
  const sharingSince = useRef(0);
  const activeCount = todos.filter((t) => !t.done).length;
  const canShare = typeof navigator.share === "function";
  // 一覧が変わったら作り直すまでは押せない（古い中身を送らない）
  const url = link && link.for === todos ? link.url : null;

  // 枠を開いている間は、一覧が変わるたびにリンクを作り直す
  useEffect(() => {
    if (!open || activeCount === 0 || !canTransfer()) return;
    let alive = true;
    makeTransferLink(todos, location.origin)
      .then((made) => {
        if (alive) setLink({ for: todos, url: made });
      })
      .catch(() => {
        if (alive) setProblem("make"); // 「作っています…」のまま止まらないよう、作れなかったと知らせる
      });
    return () => {
      alive = false;
    };
  }, [open, todos, activeCount]);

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
          ) : !canTransfer() || problem === "make" ? (
            <p role="alert" className="text-red-700">
              このブラウザでは移すリンクを作れませんでした → ブラウザ（iPhone は iOS）を新しくするか、Chrome などほかのブラウザで開いてください。
            </p>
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
              {!url && <p className="mt-2 text-slate-600">リンクを作っています…</p>}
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
