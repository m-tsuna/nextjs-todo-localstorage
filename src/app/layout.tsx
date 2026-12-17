// すべてのページに共通の枠（html・body）と、ブラウザのタブに出る名前を決めるファイル。
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "やることリスト",
  description: "やることを追加・完了・削除できるシンプルなリスト。データはこの端末のブラウザに保存されます。",
};

// スマホで勝手に拡大・縮小されないよう、画面の幅に合わせる
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
