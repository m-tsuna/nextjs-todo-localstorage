// 日付の計算（src/lib/dates.ts）を、今日の日付を決めて確かめるテスト。
// 使い方：node --test tests/dates.test.mjs（Node 24 は .ts をそのまま読める）
import { test } from "node:test";
import assert from "node:assert/strict";
import { addRepeat, nextDue, isDateKey } from "../src/lib/dates.ts";

test("T25 毎月：1/31 の次は 2/28、うるう年は 2/29", () => {
  assert.equal(nextDue("2027-01-31", "monthly", "2027-01-31"), "2027-02-28");
  assert.equal(nextDue("2028-01-31", "monthly", "2028-01-31"), "2028-02-29");
  assert.equal(addRepeat("2026-12-15", "monthly", 1), "2027-01-15"); // 年をまたぐ
});

test("T24 遅れて完了：今日より後の最初の回になる", () => {
  // 3週間前（12/1）が締め切りの毎週 → 今日 12/22 の次の回は 12/29
  assert.equal(nextDue("2026-12-01", "weekly", "2026-12-22"), "2026-12-29");
  // 今日が締め切りの毎日 → 明日
  assert.equal(nextDue("2026-12-22", "daily", "2026-12-22"), "2026-12-23");
  // 先の締め切りを早めに完了 → 締め切りの次の回
  assert.equal(nextDue("2026-12-25", "weekly", "2026-12-22"), "2027-01-01");
});

test("日付の確かめ：5けたの年・1900年より前・ない日は弾く", () => {
  assert.equal(isDateKey("2026-02-29"), false);
  assert.equal(isDateKey("0026-12-25"), false);
  assert.equal(isDateKey("20266-12-25"), false);
  assert.equal(isDateKey("2028-02-29"), true);
});

test("レビューの指摘：毎月の31日は 2/28 に縮んでも次は 3/31 に戻る", () => {
  const feb = nextDue("2027-01-31", "monthly", "2027-01-31", 31);
  assert.equal(feb, "2027-02-28");
  assert.equal(nextDue(feb, "monthly", feb, 31), "2027-03-31");
  assert.equal(nextDue("2027-03-31", "monthly", "2027-03-31", 31), "2027-04-30");
});

test("レビューの指摘：9999年を超える次の回は作らない（null）", () => {
  assert.equal(nextDue("9999-12-31", "daily", "9999-12-31"), null);
  assert.equal(nextDue("9999-12-20", "weekly", "9999-12-20"), "9999-12-27"); // 9999年の中なら作る
});
