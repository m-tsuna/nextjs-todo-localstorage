// 最初に開くページ。見出しと、やることリスト本体（TodoApp）を並べる。
// TodoApp はブラウザの保存場所を読むので、読み込むまでは「読み込み中…」を出す。
import { Suspense } from "react";
import TodoApp from "@/components/TodoApp";

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 pt-8 pb-28">
      <h1 className="mb-6 text-2xl font-bold">やることリスト</h1>
      <Suspense
        fallback={
          <p className="flex items-center gap-2 text-base text-slate-600" role="status">
            <span
              aria-hidden="true"
              className="inline-block size-5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700"
            />
            読み込み中…
          </p>
        }
      >
        <TodoApp />
      </Suspense>
    </main>
  );
}
