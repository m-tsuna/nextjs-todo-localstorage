// やることを別の端末に移すための「移すリンク」を作る・読む処理をまとめたファイルです。
// 中身（未完了のやること）は縮めてから URL の # のうしろに入れます。
// # のうしろはサーバーに送られないので、Vercel にやることの中身は残りません。

import { MAX_TEXT_LENGTH, cleanTodo, type Todo } from "./storage";

// ===== 設定 =====
const HASH_PREFIX = "#move="; // 移すリンクの目印（URL の # のうしろ）
// LINE の中のブラウザは Safari と保存先が別なので、いつものブラウザで開かせる合図
const EXTERNAL_QUERY = "openExternalBrowser=1";
const FORMAT_VERSION = 1; // 中身の形を変えたら上げる

// リンクに入れる1件（短くするため、項目名を1〜2文字にする）
type Packed = { i: string; t: string; d?: string; r?: string; rd?: number };

// このブラウザで縮める・戻すができるか（iOS 16.3 までの Safari などはできない）
export function canTransfer(): boolean {
  return typeof CompressionStream === "function" && typeof DecompressionStream === "function";
}

// URL が移すリンクかどうか
export function isTransferHash(hash: string): boolean {
  return hash.startsWith(HASH_PREFIX);
}

// 未完了のやることだけを入れた移すリンクを作る（完了は移さない。リンクも短くなる）
export async function makeTransferLink(todos: Todo[], origin: string): Promise<string> {
  const items: Packed[] = todos
    .filter((t) => !t.done)
    .map((t) => {
      const p: Packed = { i: t.id, t: t.text };
      if (t.due) p.d = t.due;
      if (t.repeat) p.r = t.repeat;
      if (t.repeatDay) p.rd = t.repeatDay;
      return p;
    });
  const json = JSON.stringify({ v: FORMAT_VERSION, items });
  const bytes = await squeeze(new TextEncoder().encode(json), new CompressionStream("deflate-raw"));
  return `${origin}/?${EXTERNAL_QUERY}${HASH_PREFIX}${toBase64Url(bytes)}`;
}

// 移すリンクの # のうしろを読む。途中で切れている・壊れているときは null
export async function readTransferHash(hash: string): Promise<Todo[] | null> {
  try {
    const bytes = fromBase64Url(hash.slice(HASH_PREFIX.length));
    const json = new TextDecoder().decode(await squeeze(bytes, new DecompressionStream("deflate-raw")));
    const data: unknown = JSON.parse(json);
    if (typeof data !== "object" || data === null) return null;
    const items = (data as { items?: unknown }).items;
    if (!Array.isArray(items)) return null;
    const now = Date.now();
    const todos: Todo[] = [];
    const seen = new Set<string>(); // 同じ番号が2回入っていたら、最初の1件だけにする
    for (const raw of items) {
      if (typeof raw !== "object" || raw === null) continue;
      const p = raw as Record<string, unknown>;
      if (typeof p.i !== "string" || !p.i || seen.has(p.i) || typeof p.t !== "string" || !p.t.trim()) continue;
      seen.add(p.i);
      // 保存データを読むときと同じ確かめ方で、壊れた項目（日付など）だけを外す
      todos.push(
        cleanTodo({
          id: p.i,
          text: p.t.slice(0, MAX_TEXT_LENGTH),
          done: false,
          createdAt: now,
          due: p.d as string | undefined,
          repeat: p.r as Todo["repeat"],
          repeatDay: p.rd as number | undefined,
        }),
      );
    }
    return todos;
  } catch {
    return null;
  }
}

// LINE の中のブラウザで開いているか（保存先がいつものブラウザと別になる）
export function isLineBrowser(userAgent: string): boolean {
  return / Line\//i.test(userAgent);
}

// バイト列を縮める・戻す
async function squeeze(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

// URL にそのまま入れられる base64（+ → -、/ → _、= を外す）
function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
