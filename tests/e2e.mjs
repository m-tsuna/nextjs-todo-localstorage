// 受け入れテスト（T1〜T13、課題3の追加分 T18〜）を、画面に出さない Chrome で自動で行うスクリプト。
// 使い方：npm run build && npm start で起動してから
//   node tests/e2e.mjs                       … 手元（http://localhost:3000）
//   node tests/e2e.mjs https://xxx.vercel.app … 公開 URL
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// ===== 設定 =====
const BASE = process.argv[2] ?? "http://localhost:3000";
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const KEY = "todo-app:v1";
const ARGS = ["--disable-component-update", "--disable-background-networking", "--no-first-run"];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(no, name, ok, detail = "") {
  results.push({ no, name, ok });
  console.log(`${ok ? "✅" : "❌"} ${no} ${name}${detail ? `（${detail}）` : ""}`);
}

// ブラウザを閉じても残るかを試すため、プロフィール（保存場所）をフォルダに置く
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "todo-e2e-"));
const launch = () =>
  puppeteer.launch({ executablePath: CHROME, headless: "new", userDataDir: profile, args: ARGS });

let browser = await launch();
let page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });

async function open(p = page) {
  await p.goto(BASE, { waitUntil: "networkidle0" });
  await p.waitForSelector("#new-todo");
}
// 一覧の文だけを上から順に取り出す
const texts = (p = page) =>
  p.$$eval('main li button[aria-label$="を直す"]', (bs) => bs.map((b) => b.innerText.trim()));
const bodyText = (p = page) => p.evaluate(() => document.body.innerText);
async function add(text, p = page) {
  await p.$eval("#new-todo", (i) => i.select());
  await p.type("#new-todo", text);
  await p.click("button[type=submit]");
}
async function clickByText(text, p = page) {
  const ok = await p.evaluate((t) => {
    const b = [...document.querySelectorAll("button")].find((x) => x.innerText.trim() === t);
    if (b) b.click();
    return Boolean(b);
  }, text);
  if (!ok) throw new Error(`ボタン「${text}」が見つかりません`);
}
// 今日から n 日後の日付 "YYYY-MM-DD"（テストを動かした日の端末の時刻で）
function dayKey(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
// 日付欄に値を入れる（React に伝わるよう、元の setter で入れて input イベントを送る）
async function setDate(selector, value, p = page) {
  await p.$eval(selector, (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}
// 一覧の各行の「文」と「締め切りの表示」を上から順に取り出す
const rows = (p = page) =>
  p.$$eval("main li", (lis) =>
    lis.map((li) => ({
      text: li.querySelector('button[aria-label$="を直す"]')?.innerText.trim(),
      due: li.querySelector("p")?.innerText.trim() ?? "",
      dueBold: li.querySelector("p") ? Number(getComputedStyle(li.querySelector("p")).fontWeight) >= 700 : false,
    })));
const tab = (label, p = page) =>
  p.evaluate((l) => {
    const b = [...document.querySelectorAll("[aria-pressed]")].find((x) => x.innerText.replace("✓", "").trim().startsWith(l));
    b.click();
  }, label);

try {
  await open();
  await page.evaluate(() => localStorage.clear());
  await open();

  // T1 追加
  await add("牛乳を買う");
  await sleep(100);
  check("T1", "追加すると一覧の一番上に出て、お知らせが出る",
    (await texts())[0] === "牛乳を買う" && (await bodyText()).includes("「牛乳を買う」を追加しました"));

  // T2 空欄・空白だけでは押せない
  await page.type("#new-todo", "   ");
  const disabled = await page.$eval("button[type=submit]", (b) => b.disabled);
  await page.keyboard.press("Enter");
  await sleep(100);
  check("T2", "空欄・空白だけでは「追加」が押せない", disabled && (await texts()).length === 1);

  // T3 同じ文
  await add("牛乳を買う");
  await sleep(100);
  const asked = (await bodyText()).includes("もう1つ追加しますか");
  await clickByText("追加する");
  await sleep(100);
  check("T3", "同じ文は一言聞き、「追加する」で追加できる", asked && (await texts()).length === 2);
  await add("宿題を出す");
  await sleep(100);

  // T4 完了（押した瞬間に☑、0.5秒後に移動、元に戻す）
  await page.click('main li button[role=checkbox]'); // 一番上＝宿題を出す
  const instant = await page.$eval("main li button[role=checkbox]", (b) => b.getAttribute("aria-checked"));
  const strike = await page.$eval('main li button[aria-label$="を直す"]', (b) => getComputedStyle(b).textDecorationLine);
  await sleep(800);
  const afterMove = await texts();
  const toastOk = (await bodyText()).includes("「宿題を出す」を完了にしました");
  await tab("完了");
  await sleep(100);
  const inDone = (await texts()).includes("宿題を出す");
  await clickByText("元に戻す");
  await sleep(100);
  const undone = (await texts()).length === 0;
  await tab("未完了");
  await sleep(100);
  check("T4", "完了は押した瞬間に☑と取り消し線 → 0.5秒後に完了へ移動 → 元に戻せる",
    instant === "true" && strike.includes("line-through") && !afterMove.includes("宿題を出す") && toastOk && inDone && undone
      && (await texts()).includes("宿題を出す"),
    JSON.stringify({ instant, strike, afterMove, toastOk, inDone, undone }));

  // T5 削除と元に戻す（元の場所）
  const before = await texts();
  const delBtns = await page.$$('main li button[aria-label$="を削除"]');
  await delBtns[1].click(); // 2番目を消す
  await sleep(100);
  const afterDel = await texts();
  await clickByText("元に戻す");
  await sleep(100);
  check("T5", "削除するとすぐ消え、「元に戻す」で元の場所に戻る",
    afterDel.length === before.length - 1 && JSON.stringify(await texts()) === JSON.stringify(before));

  // T6 編集
  await page.click('main li button[aria-label$="を直す"]');
  await page.$eval('input[aria-label="やることを直す"]', (i) => i.select());
  await page.keyboard.press("Backspace");
  const saveDisabled = await page.evaluate(() =>
    [...document.querySelectorAll("button")].find((b) => b.innerText === "保存").disabled);
  await page.type('input[aria-label="やることを直す"]', "宿題を提出する");
  await page.keyboard.press("Enter");
  await sleep(100);
  const edited = (await texts())[0] === "宿題を提出する";
  await page.click('main li button[aria-label$="を直す"]');
  await page.type('input[aria-label="やることを直す"]', "ZZZ");
  await page.keyboard.press("Escape");
  await sleep(100);
  check("T6", "文字を押して直せる・空なら保存が押せない・Esc でやめられる",
    saveDisabled && edited && (await texts())[0] === "宿題を提出する",
    JSON.stringify({ saveDisabled, edited, now: await texts() }));

  // T7 絞り込みの件数
  await page.click('main li button[role=checkbox]');
  await sleep(800);
  const tabLabels = await page.$$eval("[aria-pressed]", (bs) => bs.map((b) => b.innerText));
  check("T7", "絞り込みに件数が出て、選んでいるものは ✓ と太字でも分かる",
    tabLabels.join("/") === "✓ 未完了（2）/完了（1）/すべて（3）", tabLabels.join(" / "));

  // T8 ブラウザを閉じて開き直しても残る
  const saved = await texts();
  await browser.close();
  browser = await launch();
  page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await open();
  check("T8", "ブラウザを閉じて開き直しても残る", JSON.stringify(await texts()) === JSON.stringify(saved));

  // T9 別のタブの変更が自動で反映される
  const page2 = await browser.newPage();
  await open(page2);
  await add("別のタブで追加", page2);
  await page.bringToFront(); // 元のタブに戻る
  await sleep(300);
  check("T9", "別のタブで追加したものが、読み直さなくても出る", (await texts()).includes("別のタブで追加"));
  await page2.close();

  // T10 壊れたデータ
  await page.evaluate((k) => localStorage.setItem(k, "{こわれた"), KEY);
  await open();
  const t10 = await bodyText();
  const backup = await page.evaluate(() => localStorage.getItem("todo-app:broken-backup"));
  check("T10", "保存データが壊れていても止まらず、知らせて空から始める（元データは残す）",
    t10.includes("読めなかったため") && (await texts()).length === 0 && backup === "{こわれた");

  // T11 保存できない（プライベートモード・容量いっぱい）
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new Error("QuotaExceededError"); };
  });
  await add("保存できないテスト");
  await sleep(100);
  check("T11", "保存できないときは、理由とどうすればよいかを出す",
    (await bodyText()).includes("保存できませんでした → "));

  // T12・T13 スマホ幅・文字とボタンの大きさ・長い文
  await page.evaluate(() => localStorage.clear());
  await open();
  await add("あ".repeat(60) + "https://example.com/" + "a".repeat(39));
  await sleep(100);
  const m = await page.evaluate(() => {
    const vis = (el) => el.offsetParent !== null;
    const smallText = [...document.querySelectorAll("main *")]
      .filter((el) => vis(el) && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16 && !el.closest("p.text-sm"))
      .map((el) => el.innerText.slice(0, 10));
    const smallBtns = [...document.querySelectorAll("button, input")]
      .filter(vis)
      .filter((b) => { const r = b.getBoundingClientRect(); return r.height < 44 || r.width < 44; })
      .map((b) => b.innerText || b.getAttribute("aria-label"));
    return { overflow: document.documentElement.scrollWidth > innerWidth, smallText, smallBtns };
  });
  check("T12", "幅390px：文字16px以上・ボタン44px以上（補足の1行だけ14px）",
    m.smallText.length === 0 && m.smallBtns.length === 0, JSON.stringify({ 小さい文字: m.smallText, 小さいボタン: m.smallBtns }));
  check("T13", "100文字・長い URL でも横にはみ出さない", !m.overflow);

  // ===== 課題3 F8 締め切り日 =====
  await page.evaluate(() => localStorage.clear());
  await open();

  // T18 締め切りを付けて追加
  await setDate("#new-due", dayKey(7));
  await add("来週の課題");
  await sleep(100);
  const r18 = await rows();
  check("T18", "締め切りを付けて追加すると、日付と「あと○日」が出る",
    r18[0].text === "来週の課題" && r18[0].due.includes("あと7日") && r18[0].due.startsWith("📅"),
    JSON.stringify(r18));

  // T19・T20 並び順と見た目、過去の日付は一言聞く
  await add("日付なし");
  await setDate("#new-due", dayKey(-3));
  await add("過ぎた課題");
  await sleep(100);
  const asked20 = (await bodyText()).includes("締め切りが過去の日付");
  const notYet = !(await texts()).includes("過ぎた課題");
  await clickByText("追加する");
  await sleep(100);
  check("T20", "過去の日付で追加すると一言聞かれ、「追加する」で追加できる",
    asked20 && notYet && (await texts()).includes("過ぎた課題"));
  await setDate("#new-due", dayKey(0));
  await add("今日の課題");
  await setDate("#new-due", dayKey(1));
  await add("明日の課題");
  await sleep(100);
  const r19 = await rows();
  const order = r19.map((r) => r.text).join(",");
  const byText = Object.fromEntries(r19.map((r) => [r.text, r]));
  check("T19", "締め切りの近い順・日付なしは下。今日は ⏰、過ぎたものは ⚠ と太字（赤）",
    order === "過ぎた課題,今日の課題,明日の課題,来週の課題,日付なし"
      && byText["今日の課題"].due === "⏰ 今日まで"
      && byText["過ぎた課題"].due.startsWith("⚠") && byText["過ぎた課題"].due.endsWith("3日過ぎ")
      && byText["過ぎた課題"].dueBold && !byText["明日の課題"].dueBold
      && byText["明日の課題"].due.includes("あと1日") && byText["日付なし"].due === "",
    JSON.stringify(r19));

  // T21 編集で日付を変える・消す → 元に戻す
  const editOf = async (name) => {
    await page.evaluate((n) => document.querySelector(`button[aria-label="「${n}」を直す"]`).click(), name);
    await page.waitForSelector('input[aria-label="締め切りを直す"]');
  };
  await editOf("日付なし");
  await setDate('input[aria-label="締め切りを直す"]', dayKey(2));
  await page.keyboard.press("Enter");
  await sleep(100);
  const changed = (await rows()).find((r) => r.text === "日付なし");
  await editOf("来週の課題");
  await clickByText("日付を消す");
  await clickByText("保存");
  await sleep(100);
  const cleared = (await rows()).find((r) => r.text === "来週の課題");
  await clickByText("元に戻す");
  await sleep(100);
  const restored = (await rows()).find((r) => r.text === "来週の課題");
  check("T21", "編集で日付を変える・消せる。元に戻すと前の日付に戻る",
    changed.due.includes("あと2日") && cleared.due === "" && restored.due.includes("あと7日"),
    JSON.stringify({ changed, cleared, restored }));

  // T21b レビューの指摘：年が5けたの日付は押せない・日付を消すと問いかけも消える・すべては未完了が先
  await setDate("#new-due", "20266-12-25");
  await page.$eval("#new-todo", (i) => i.select());
  await page.type("#new-todo", "年が5けた");
  await sleep(100);
  const badYear = await page.$eval("button[type=submit]", (b) => b.disabled)
    && (await bodyText()).includes("日付が正しくないか、途中までしか入っていません →");
  await clickByText("日付を消す");
  await setDate("#new-due", dayKey(-1));
  await page.click("button[type=submit]");
  await sleep(100);
  await clickByText("日付を消す");
  await sleep(100);
  const askGone = !(await bodyText()).includes("締め切りが過去の日付");
  await page.click("button[type=submit]");
  await sleep(100);
  // 過ぎた課題を完了にして「すべて」を見る
  await page.click('button[aria-label="「過ぎた課題」を完了にする"]');
  await sleep(800);
  await tab("すべて");
  await sleep(100);
  const allOrder = await texts();
  await tab("未完了");
  check("T21b", "年が5けたの日付は押せない・日付を消すと問いかけも消える・すべては未完了が先",
    badYear && askGone && allOrder[allOrder.length - 1] === "過ぎた課題",
    JSON.stringify({ badYear, askGone, allOrder }));

  // T21c レビューの指摘：日付を途中まで入れたら押せない → 日付を消すと押せる
  await page.$eval("#new-todo", (i) => i.select());
  await page.type("#new-todo", "日付が途中");
  await page.click("#new-due");
  await page.keyboard.type("2026"); // 年だけ入れて、月・日は空のまま
  await sleep(100);
  const partial = await page.evaluate(() => ({
    value: document.querySelector("#new-due").value,
    badInput: document.querySelector("#new-due").validity.badInput,
    disabled: document.querySelector("button[type=submit]").disabled,
    msg: document.body.innerText.includes("途中までしか入っていません"),
  }));
  await clickByText("日付を消す");
  await sleep(100);
  const afterClear = await page.evaluate(() => ({
    badInput: document.querySelector("#new-due").validity.badInput,
    disabled: document.querySelector("button[type=submit]").disabled,
  }));
  check("T21c", "日付を途中まで入れると押せず知らせる・日付を消すと押せる",
    partial.badInput && partial.disabled && partial.msg && !afterClear.badInput && !afterClear.disabled,
    JSON.stringify({ partial, afterClear }));
  await page.$eval("#new-todo", (i) => i.select());
  await page.keyboard.press("Backspace");

  // T22 前の版の形（締め切りなし）のデータもそのまま読める
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify([
    { id: "old-1", text: "前の版のやること", done: false, createdAt: 1 },
    { id: "bad-due", text: "日付が壊れたやること", done: false, createdAt: 2, due: null },
  ])), KEY);
  await open();
  const r22 = await rows();
  check("T22", "前の版の形のデータも表示される・日付が壊れていても、やることは残る",
    r22.length === 2 && r22.some((r) => r.text === "日付が壊れたやること" && r.due === "")
      && !(await bodyText()).includes("読めない"),
    JSON.stringify(r22));

  // ===== 課題3 F9 くり返し =====
  await page.evaluate(() => localStorage.clear());
  await open();
  // "12/25（金）" の形（アプリの formatDue と同じ）
  const fmt = (key) => {
    const [y, m, d] = key.split("-").map(Number);
    return `${m}/${d}（${"日月火水木金土"[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`;
  };

  // T22b くり返しは締め切りを入れてから選べる・日付を（キーで）消すと、くり返しも外れる
  const repeatOff = await page.$eval("#new-repeat", (sel) => sel.disabled);
  const hint = (await bodyText()).includes("締め切りを入れると選べます");
  await setDate("#new-due", dayKey(0));
  await page.select("#new-repeat", "weekly");
  await setDate("#new-due", ""); // Backspace や日付ピッカーの「削除」と同じ（値が空になる）
  await sleep(100);
  const clearedRepeat = await page.$eval("#new-repeat", (sel) => ({ value: sel.value, disabled: sel.disabled }));
  await add("日付なしのメモ");
  await sleep(100);
  const saved22b = await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], KEY);
  await setDate("#new-due", dayKey(0));
  await page.select("#new-repeat", "weekly");
  await add("ゴミ出し");
  await sleep(100);
  const r22b = (await rows())[0];
  check("T22b", "くり返しは締め切りを入れてから選べる・日付を消すとくり返しも外れ、日付なしで保存される・一覧に 🔁 毎週",
    repeatOff && hint && clearedRepeat.value === "" && clearedRepeat.disabled
      && saved22b.text === "日付なしのメモ" && !saved22b.due && !saved22b.repeat
      && r22b.text === "ゴミ出し" && r22b.due.includes("今日まで") && r22b.due.includes("🔁 毎週")
      && (await page.$eval("#new-repeat", (sel) => sel.value)) === "",
    JSON.stringify({ repeatOff, hint, clearedRepeat, saved22b, r22b }));
  await page.click('button[aria-label="「日付なしのメモ」を削除"]');
  await sleep(100);

  // T23 毎週のものを完了にする → 次の週の分ができ、お知らせに次の日付
  await page.click('button[aria-label="「ゴミ出し」を完了にする"]');
  await sleep(800);
  const r23 = await rows();
  const toast23 = (await bodyText()).includes(`「ゴミ出し」を完了にしました。次は ${fmt(dayKey(7))}`);
  check("T23", "毎週のものを完了にすると、次の週の分ができ、お知らせに次の日付が出る",
    r23.length === 1 && r23[0].text === "ゴミ出し" && r23[0].due.includes("あと7日")
      && r23[0].due.includes("🔁 毎週") && toast23,
    JSON.stringify({ r23, toast23 }));

  // T26 完了 → 元に戻す：完了が戻り、作った次の回が消える
  await clickByText("元に戻す");
  await sleep(100);
  const r26 = await rows();
  await tab("完了");
  await sleep(100);
  const done26 = await texts();
  await tab("未完了");
  check("T26", "完了 → 元に戻すと、完了が戻り、作った次の回が消える",
    r26.length === 1 && r26[0].due.includes("今日まで") && done26.length === 0,
    JSON.stringify({ r26, done26 }));

  // T24 3週間前が締め切りの毎週 → 次は今日より後の最初の日（あと7日）
  await page.evaluate((k, due) => localStorage.setItem(k, JSON.stringify([
    { id: "late-1", text: "遅れた毎週", done: false, createdAt: 1, due, repeat: "weekly" },
  ])), KEY, dayKey(-21));
  await open();
  await page.click('button[aria-label="「遅れた毎週」を完了にする"]');
  await sleep(800);
  const r24 = await rows();
  check("T24", "3週間前が締め切りの毎週を完了にすると、次は今日より後の最初の日になる",
    r24.length === 1 && r24[0].due.includes("あと7日"), JSON.stringify(r24));

  // T24b 編集でくり返しを変える → 元に戻す
  const editBtn = 'button[aria-label="「遅れた毎週」を直す"]';
  await page.click(editBtn);
  await page.waitForSelector('select[aria-label="くり返しを直す"]');
  await page.select('select[aria-label="くり返しを直す"]', "monthly");
  await clickByText("保存");
  await sleep(100);
  const toMonthly = (await rows())[0].due.includes("🔁 毎月");
  await clickByText("元に戻す");
  await sleep(100);
  check("T24b", "編集でくり返しを変えられ、元に戻すと前のくり返しに戻る",
    toMonthly && (await rows())[0].due.includes("🔁 毎週"));

  // T26b レビューの指摘：完了 → （お知らせが消えたあと）完了タブで未完了に戻す → また完了 でも二重にならない
  await page.evaluate((k, due) => localStorage.setItem(k, JSON.stringify([
    { id: "w-1", text: "毎週の用事", done: false, createdAt: 1, due, repeat: "weekly" },
  ])), KEY, dayKey(0));
  await open();
  await page.click('button[aria-label="「毎週の用事」を完了にする"]');
  await sleep(800);
  await tab("完了");
  await sleep(100);
  await page.click("main li button[role=checkbox]"); // 完了タブの1件を未完了に戻す（お知らせの「元に戻す」ではなく ☐ で）
  await sleep(800);
  await tab("未完了");
  await sleep(100);
  const afterUncheck = await rows(); // 手を付けていない次の回は消えて、元の1件だけになる
  await page.evaluate(() => document.querySelectorAll("main li button[role=checkbox]")[0].click()); // 近い順で一番上＝今日の分
  await sleep(800);
  const r26b = await rows();
  check("T26b", "☐ で未完了に戻すと手つかずの次の回は消え、また完了しても次の回は1件だけ",
    afterUncheck.length === 1 && afterUncheck[0].due.includes("今日まで")
      && r26b.length === 1 && r26b[0].due.includes("あと7日"), JSON.stringify({ afterUncheck, r26b }));

  // T26d レビューの指摘：次の回の名前を直してから、元を未完了に戻す → また完了 でも3件目はできない
  await page.click('button[aria-label="「毎週の用事」を直す"]');
  await page.$eval('input[aria-label="やることを直す"]', (i) => i.select());
  await page.type('input[aria-label="やることを直す"]', "毎週の用事（燃える）");
  await page.keyboard.press("Enter");
  await sleep(100);
  await tab("完了");
  await sleep(100);
  await page.click("main li button[role=checkbox]");
  await sleep(800);
  await tab("未完了");
  await sleep(100);
  const kept26d = (await rows()).map((r) => r.text);
  await page.click('button[aria-label="「毎週の用事」を完了にする"]');
  await sleep(800);
  const r26d = (await rows()).map((r) => r.text);
  check("T26d", "直した次の回は、元を未完了に戻しても残り、また完了しても3件目はできない",
    kept26d.length === 2 && JSON.stringify(r26d) === JSON.stringify(["毎週の用事（燃える）"]),
    JSON.stringify({ kept26d, r26d }));

  // T26e 3回目のレビューの指摘：完了したあと元の1件を直してから ☐ で戻しても、手つかずの次の回は消える
  //      ・次の回を直して「元に戻す」で戻したものは、手つかずとして扱う
  await page.evaluate((k, due) => localStorage.setItem(k, JSON.stringify([
    { id: "e-1", text: "水やり", done: false, createdAt: 1, due, repeat: "daily" },
  ])), KEY, dayKey(0));
  await open();
  await page.click('button[aria-label="「水やり」を完了にする"]');
  await sleep(800);
  await tab("完了");
  await sleep(100);
  await page.click('button[aria-label="「水やり」を直す"]');
  await page.$eval('input[aria-label="やることを直す"]', (i) => i.select());
  await page.type('input[aria-label="やることを直す"]', "水やり（ベランダ）");
  await page.keyboard.press("Enter");
  await sleep(100);
  await page.click("main li button[role=checkbox]");
  await sleep(800);
  await tab("未完了");
  await sleep(100);
  const r26e1 = (await rows()).map((r) => r.text);
  // 次の回（あした）を作り、その文を直して「元に戻す」→ 元を ☐ で戻す
  await page.click('button[aria-label="「水やり（ベランダ）」を完了にする"]');
  await sleep(800);
  await page.click('button[aria-label="「水やり（ベランダ）」を直す"]');
  await page.$eval('input[aria-label="やることを直す"]', (i) => i.select());
  await page.type('input[aria-label="やることを直す"]', "一時的に直す");
  await page.keyboard.press("Enter");
  await sleep(100);
  await clickByText("元に戻す");
  await sleep(100);
  await tab("完了");
  await sleep(100);
  await page.click("main li button[role=checkbox]");
  await sleep(800);
  await tab("未完了");
  await sleep(100);
  const r26e2 = (await rows()).map((r) => r.text);
  check("T26e", "元の1件を直してから戻しても、手つかずの次の回は消える・直して元に戻した次の回も手つかず扱い",
    JSON.stringify(r26e1) === JSON.stringify(["水やり（ベランダ）"])
      && JSON.stringify(r26e2) === JSON.stringify(["水やり（ベランダ）"]),
    JSON.stringify({ r26e1, r26e2 }));

  // T26c レビューの指摘：次の回を直してから元の「元に戻す」を押しても、直した次の回は消えない
  await page.evaluate((k, due) => localStorage.setItem(k, JSON.stringify([
    { id: "d-1", text: "毎日の用事", done: false, createdAt: 1, due, repeat: "daily" },
  ])), KEY, dayKey(0));
  await open();
  await page.click('button[aria-label="「毎日の用事」を完了にする"]');
  await sleep(800);
  const undoWhileEditing = await page.evaluate(() => {
    // お知らせの「元に戻す」を先に覚えておき、次の回の文を直したあとで押す
    window.__undo = [...document.querySelectorAll("button")].find((b) => b.innerText.trim() === "元に戻す");
    return Boolean(window.__undo);
  });
  // 別のタブで次の回の文を直したことにする（localStorage を書き換えて storage イベントで反映）
  const page3 = await browser.newPage();
  await open(page3);
  await page3.click('button[aria-label="「毎日の用事」を直す"]');
  await page3.$eval('input[aria-label="やることを直す"]', (i) => i.select());
  await page3.type('input[aria-label="やることを直す"]', "毎日の用事（直した）");
  await page3.keyboard.press("Enter");
  await sleep(200);
  await page3.close();
  await page.bringToFront();
  await sleep(300);
  await page.evaluate(() => window.__undo?.click());
  await sleep(200);
  const r26c = (await rows()).map((r) => r.text);
  check("T26c", "次の回を直したあとで元に戻しても、直した次の回は残り、元の完了だけが戻る",
    undoWhileEditing && r26c.includes("毎日の用事（直した）") && r26c.includes("毎日の用事") && r26c.length === 2,
    JSON.stringify(r26c));

  // T25b レビューの指摘：毎月の31日は、2月の末日（2/28）になったあとも次は 3/31 に戻る
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify([
    { id: "m-1", text: "月末の支払い", done: false, createdAt: 1, due: "2030-02-28", repeat: "monthly", repeatDay: 31 },
  ])), KEY);
  await open();
  await page.click('button[aria-label="「月末の支払い」を完了にする"]');
  await sleep(800);
  const firstNext = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).find((t) => !t.done), KEY);
  check("T25b", "毎月31日の次の回は「もともとの日」を引き継ぐ（短い月のあとも31日に戻せる）",
    firstNext.due === "2030-03-31" && firstNext.repeatDay === 31, JSON.stringify(firstNext));

  // T25c レビューの指摘：9999/12/31 の毎日を完了にしても、保存できない日付の次の回は作らない
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify([
    { id: "y-1", text: "遠い未来", done: false, createdAt: 1, due: "9999-12-31", repeat: "daily" },
  ])), KEY);
  await open();
  await page.click('button[aria-label="「遠い未来」を完了にする"]');
  await sleep(800);
  const saved25c = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  check("T25c", "9999年を超える次の回は作らず、お知らせにも「次は」を出さない",
    saved25c.length === 1 && saved25c[0].done && !(await bodyText()).includes("次は"),
    JSON.stringify(saved25c));

  // ===== 課題3 F10 別の端末に移す =====
  await page.evaluate((k, due) => localStorage.setItem(k, JSON.stringify([
    { id: "t-a", text: "燃えるゴミを出す", done: false, createdAt: 1, due, repeat: "weekly", fromId: "x", edited: true },
    { id: "t-b", text: "家賃を払う", done: false, createdAt: 2, due: "2030-02-28", repeat: "monthly", repeatDay: 31 },
    { id: "t-c", text: "終わったこと", done: true, createdAt: 3 },
    { id: "t-d", text: "日付なしのメモ", done: false, createdAt: 4 },
  ])), KEY, dayKey(3));
  await open();
  // コピーしたリンクを受け取るため、クリップボードへの書き込みを記録だけするにせものに替える
  await page.evaluate(() => {
    Clipboard.prototype.writeText = async function (t) { window.__copied = t; };
  });
  await clickByText("📲 ほかの端末に移す");
  await page.waitForFunction(() =>
    [...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "リンクをコピー" && !b.disabled));
  const panelText = await bodyText();
  await clickByText("リンクをコピー");
  await sleep(200);
  const link = await page.evaluate(() => window.__copied);
  const copiedToast = (await bodyText()).includes("リンクをコピーしました →");

  // 空のブラウザ（別の保存場所）で開く
  const other = await browser.createBrowserContext();
  const p2 = await other.newPage();
  await p2.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p2.goto(link, { waitUntil: "networkidle0" });
  await p2.waitForFunction(() => document.body.innerText.includes("移すリンクから"));
  const banner = await bodyText(p2);
  const beforeAdd = await texts(p2);
  await clickByText("いまのリストに足す", p2);
  await sleep(200);
  const r27 = await rows(p2);
  const saved27 = await p2.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  const url27 = p2.url();
  const a27 = saved27.find((t) => t.id === "t-a");
  const b27 = saved27.find((t) => t.id === "t-b");
  check("T27", "移すリンクを空のブラウザで開いて「足す」→ 未完了だけが日付・くり返しごと入る・URL から # が消える",
    panelText.includes("未完了の 3件") && copiedToast && link.includes("?openExternalBrowser=1#move=")
      && banner.includes("移すリンクから 3件 のやることを読み込みます") && beforeAdd.length === 0
      && saved27.length === 3 && !saved27.some((t) => t.id === "t-c" || t.done)
      && a27.due === dayKey(3) && a27.repeat === "weekly" && !("fromId" in a27) && !("edited" in a27)
      && b27.repeatDay === 31 && r27.some((r) => r.text === "燃えるゴミを出す" && r.due.includes("🔁 毎週"))
      && !url27.includes("#") && !url27.includes("openExternalBrowser")
      && (await bodyText(p2)).includes("3件を追加しました"),
    JSON.stringify({ linkLength: link.length, url27, saved27 }));

  // T28 同じリンクをもう一度開いて「足す」→ 二重に入らない
  await p2.goto(link, { waitUntil: "networkidle0" });
  await p2.waitForFunction(() => document.body.innerText.includes("移すリンクから"));
  await clickByText("いまのリストに足す", p2);
  await sleep(200);
  const saved28 = await p2.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  check("T28", "同じリンクをもう一度開いて「足す」と、二重に入らず「すでにありました」と出る",
    saved28.length === 3 && (await bodyText(p2)).includes("3件とも、すでにありました"),
    JSON.stringify(saved28.map((t) => t.text)));

  // T28b 一部だけ新しいリンク・「元に戻す」で足した分だけ消える
  await page.evaluate((k) => {
    const list = JSON.parse(localStorage.getItem(k));
    localStorage.setItem(k, JSON.stringify([{ id: "t-e", text: "新しい用事", done: false, createdAt: 5 }, ...list]));
  }, KEY);
  await open();
  await page.evaluate(() => {
    Clipboard.prototype.writeText = async function (t) { window.__copied = t; };
  });
  await clickByText("📲 ほかの端末に移す");
  await page.waitForFunction(() =>
    [...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "リンクをコピー" && !b.disabled));
  await clickByText("リンクをコピー");
  await sleep(200);
  const link2 = await page.evaluate(() => window.__copied);
  await p2.goto(link2, { waitUntil: "networkidle0" }); // 開いたままのタブで # だけが変わる（読み直しなし）
  await p2.waitForFunction(() => document.body.innerText.includes("移すリンクから"));
  await clickByText("いまのリストに足す", p2);
  await sleep(200);
  const toast28b = (await bodyText(p2)).includes("1件を追加しました（3件はすでにありました）");
  const count28b = (await texts(p2)).length;
  await clickByText("元に戻す", p2);
  await sleep(200);
  check("T28b", "一部だけ新しいリンクは新しい分だけ足し、「元に戻す」で足した分だけ消える",
    toast28b && count28b === 4 && (await texts(p2)).length === 3 && !(await texts(p2)).includes("新しい用事"));

  // T27b 「送る（LINE など）」はスマホ（指で操作する端末）だけ。パソコンは「リンクをコピー」だけ
  const shareShown = async (mobile) => {
    const ctx = await browser.createBrowserContext(); // ほかのテストの保存場所を書き換えないよう、別にする
    const pg = await ctx.newPage();
    await pg.evaluateOnNewDocument(() => { navigator.share = async () => {}; }); // 共有が使えるブラウザにする
    await pg.setViewport(mobile ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1280, height: 800 });
    await pg.goto(BASE, { waitUntil: "networkidle0" });
    await pg.evaluate((k) => localStorage.setItem(k, JSON.stringify([{ id: "s1", text: "共有のテスト", done: false, createdAt: 1 }])), KEY);
    await pg.goto(BASE, { waitUntil: "networkidle0" });
    await clickByText("📲 ほかの端末に移す", pg);
    await sleep(200);
    const r = await pg.evaluate(() => ({
      share: [...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "送る（LINE など）"),
      copy: [...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "リンクをコピー"),
      coarse: matchMedia("(any-pointer: coarse)").matches,
    }));
    await ctx.close();
    return r;
  };
  const onPhone = await shareShown(true);
  const onPc = await shareShown(false);
  check("T27b", "「送る（LINE など）」はスマホだけに出て、パソコンは「リンクをコピー」だけ",
    onPhone.share && onPhone.copy && !onPc.share && onPc.copy, JSON.stringify({ onPhone, onPc }));

  // T29 途中で切れたリンク・壊れたリンクでも止まらず知らせる
  const cut = link.slice(0, link.length - 12);
  await p2.goto(cut, { waitUntil: "networkidle0" });
  await p2.waitForFunction(() => document.body.innerText.includes("移すリンク"));
  await sleep(200);
  const t29a = await bodyText(p2);
  await clickByText("閉じる", p2);
  await sleep(100);
  await p2.goto(`${BASE}/#move=これは壊れています`, { waitUntil: "networkidle0" });
  await sleep(300);
  const t29b = await bodyText(p2);
  check("T29", "途中で切ったリンク・壊れたリンクを開くと、止まらず「読めませんでした → 〜」が出る",
    t29a.includes("移すリンクが読めませんでした → 元の端末でもう一度リンクを作り")
      && t29b.includes("移すリンクが読めませんでした →") && (await texts(p2)).length === 3,
    JSON.stringify({ cutLen: cut.length }));

  // 移すリンクをブラウザの中で作る（テスト用：同じ番号が2回入ったリンクなど、手で作った中身にする）
  const packLink = (pg, items) => pg.evaluate((items) => {
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 2, items }));
    const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return `${location.origin}/#move=${b64}`;
  }, items);

  // T29b レビューの指摘：同じ番号が2回・空の番号が入ったリンクでも、同じ番号のやることは1件だけ
  await p2.evaluate((k) => localStorage.setItem(k, "[]"), KEY);
  await p2.goto(BASE, { waitUntil: "networkidle0" }); // 空の一覧で開き直す（同じタブの書き換えは storage イベントが来ない）
  const dupLink = await packLink(p2, [{ i: "x", t: "A" }, { i: "x", t: "B" }, { i: "", t: "空の番号" }]);
  await p2.goto(dupLink, { waitUntil: "networkidle0" });
  await p2.waitForFunction(() => document.body.innerText.includes("移すリンクから"));
  await clickByText("いまのリストに足す", p2);
  await sleep(200);
  const saved29b = await p2.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  check("T29b", "同じ番号が2回・空の番号が入ったリンクでも、足すのは番号のある最初の1件だけ",
    saved29b.length === 1 && saved29b[0].id === "x" && saved29b[0].text === "A", JSON.stringify(saved29b));

  // T29d レビューの指摘：開いたままのタブにリンク A → すぐ B を貼っても、B の中身が出る
  const linkA = await packLink(p2, [{ i: "a1", t: "Aの1" }, { i: "a2", t: "Aの2" }]);
  const linkB = await packLink(p2, [{ i: "b1", t: "Bの1" }]);
  await p2.evaluate((a, b) => {
    location.hash = new URL(a).hash;
    location.hash = new URL(b).hash;
  }, linkA, linkB);
  await sleep(500);
  const t29d = await bodyText(p2);
  check("T29d", "リンクを続けて貼ったら、あとのリンクの中身だけが出る",
    t29d.includes("移すリンクから 1件") && t29d.includes("Bの1") && !t29d.includes("Aの1"));
  await clickByText("やめる", p2);

  // T29c 縮めない形に変えたので、CompressionStream の無い古いブラウザでも開いて足せる
  const old = await other.newPage();
  await old.evaluateOnNewDocument(() => {
    delete window.CompressionStream;
    delete window.DecompressionStream;
  });
  await old.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await old.goto(link, { waitUntil: "networkidle0" });
  await old.waitForFunction(() => document.body.innerText.includes("移すリンクから"));
  const t29c = await bodyText(old);
  await clickByText("やめる", old);

  // T29e レビュー2回目：枠が出ているときに、戻るボタンなどで移すリンクでない URL になったら枠を閉じる
  await old.goto(link, { waitUntil: "networkidle0" });
  await old.waitForFunction(() => document.body.innerText.includes("移すリンクから"));
  await old.evaluate(() => { location.hash = "#top"; });
  await sleep(300);
  const t29e = !(await bodyText(old)).includes("移すリンクから");

  // T29f レビュー2回目：コピーの機能が無いページ（https でない など）では、手でコピーする欄を出す
  await old.evaluate((k) => localStorage.setItem(k, JSON.stringify(
    Array.from({ length: 40 }, (_, n) => ({ id: `long-${n}`, text: "あ".repeat(100), done: false, createdAt: n })),
  )), KEY);
  await old.goto(BASE, { waitUntil: "networkidle0" });
  await old.evaluate(() => { Object.defineProperty(navigator, "clipboard", { value: undefined }); });
  await clickByText("📲 ほかの端末に移す", old);
  await sleep(200);
  await clickByText("リンクをコピー", old);
  await sleep(200);
  const t29f = await old.evaluate(() => ({
    box: Boolean(document.querySelector('textarea[aria-label="移すリンク"]')),
    msg: document.body.innerText.includes("コピーできませんでした →"),
    long: document.body.innerText.includes("リンクが長くなっています"),
  }));
  check("T29c", "古いブラウザでも開いて読める・移すリンクでなくなったら枠を閉じる・コピーが無ければ手でコピーする欄・長いリンクは知らせる",
    t29c.includes("移すリンクから 3件") && t29e && t29f.box && t29f.msg && t29f.long, JSON.stringify({ t29e, t29f }));
  await old.close();

  await other.close();
} catch (e) {
  console.error("テストが途中で止まりました：", e.message);
  results.push({ ok: false });
} finally {
  await browser.close();
  fs.rmSync(profile, { recursive: true, force: true });
}

const ng = results.filter((r) => !r.ok).length;
console.log(`\n結果：${results.length - ng}/${results.length} OK`);
process.exit(ng ? 1 : 0);
