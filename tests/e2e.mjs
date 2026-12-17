// 受け入れテスト（T1〜T13）を、画面に出さない Chrome で自動で行うスクリプト。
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
  const strike = await page.$eval("main li button:nth-of-type(2)", (b) => getComputedStyle(b).textDecorationLine);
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
