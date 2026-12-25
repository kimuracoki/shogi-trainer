// 画面の撮影とアクセシビリティ検査。ブラウザで開いた見本（エンジンと Claude は見本の実装）を、
// ライトとダークで一通り操作して撮る。使い方: pnpm dev を起動したまま `pnpm ui-shots`
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";

const URL = process.env.UI_URL ?? "http://localhost:1420";
const OUT = "ui-shots";
mkdirSync(OUT, { recursive: true });

// 手元に入っている Chromium を使えるよう、場所を環境変数で渡せるようにする
const browser = await chromium.launch({ executablePath: process.env.UI_CHROMIUM || undefined });
const violations = [];

async function audit(page, name) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  for (const v of result.violations) violations.push(`${name}: ${v.id} (${v.nodes.length}) ${v.help}`);
}

async function shot(page, theme, name) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${theme}-${name}.png` });
  await audit(page, `${theme}-${name}`);
}

/** 押して離す（ドラッグ）で指す */
async function drag(page, from, to) {
  await page.getByText("あなたの番").waitFor({ timeout: 10_000 });
  const a = await page.getByRole("button", { name: new RegExp(`^${from} `) }).boundingBox();
  const b = await page.getByRole("button", { name: new RegExp(`^${to} `) }).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
}

async function move(page, from, to) {
  await page.getByText("あなたの番").waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: new RegExp(`^${from} `) }).click();
  await page.getByRole("button", { name: new RegExp(`^${to} `) }).click();
}

for (const theme of ["light", "dark"]) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 820 },
    colorScheme: theme,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  await page.goto(URL);
  await page.getByText("新しい対局").waitFor();
  await shot(page, theme, "01-setup");

  await page.getByRole("button", { name: "対局を始める" }).click();
  for (const [from, to] of [
    ["7七", "7六"],
    ["2七", "2六"],
    ["6七", "6六"],
  ])
    await move(page, from, to);
  await drag(page, "2六", "2五");
  // ドラッグで指せていれば、2五に先手の歩がある
  await page.getByRole("button", { name: /^2五 先手の歩/ }).waitFor({ timeout: 10_000 });
  await page.getByText("あなたの番").waitFor();
  await page.waitForTimeout(800);
  await page
    .getByRole("button", { name: /の解説を聞く$/ })
    .last()
    .click();
  await page.waitForTimeout(1500);
  await shot(page, theme, "02-playing");

  for (let i = 0; i < 3; i++) {
    await page.getByRole("button", { name: /ヒント/ }).click();
    await page.waitForTimeout(600);
  }
  await shot(page, theme, "03-hint");

  await page.getByRole("button", { name: "投了" }).click();
  await shot(page, theme, "04-resign-dialog");
  await page.getByRole("button", { name: "投了する" }).click();
  await page.getByRole("button", { name: "振り返る" }).and(page.locator(":enabled")).waitFor({ timeout: 20_000 });
  await shot(page, theme, "05-finished");

  await page.getByRole("button", { name: "振り返る" }).click();
  await page.getByText("良かったところ").waitFor();
  await shot(page, theme, "06-review-summary");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await shot(page, theme, "07-review-move");

  await page.getByRole("button", { name: "記録" }).first().click();
  await page.getByText("コーチのメモ").waitFor();
  await shot(page, theme, "08-history");

  await page.getByRole("button", { name: "設定" }).click();
  await shot(page, theme, "09-settings");
  await context.close();
}

await browser.close();
console.log(violations.length ? `axe の違反 ${violations.length} 件:\n${violations.join("\n")}` : "axe の違反 0 件");
process.exit(violations.length ? 1 : 0);
