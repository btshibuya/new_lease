// デザインの基準（スクリーンショット）を撮る・比べる。
//
// 使い方：
//   node scripts/screenshots.cjs                 … 基準を撮り直して docs/screenshots/ とスキルの assets/screenshots/ に保存する（利用者がデザインの変更を了承したときだけ）
//   node scripts/screenshots.cjs --compare [出力先] … 今の画面を撮り、docs/screenshots/ の基準と画素で比べる（基準は書き換えない）
//                                                  出力先（既定：/tmp/newlease-shots）に今の画像と差分画像（変わった画素を赤）を保存する
//
// 目的：別のセッション・別のアカウントで開発を続けたときに、利用者が了承していない見た目の変更（デザインのズレ）を見つけること。
// 撮影の条件は毎回同じにする：保存データを消したサンプルデータ、年度（2028年3月期）、配色ビジネストラスト、PC 1400×950（倍率1）、スマホ 390×844（倍率2）。
// Playwright と Chromium が必要。ローカルサーバーはこのスクリプトが起動・終了する。
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || '8126';
const BASE = `http://127.0.0.1:${PORT}`;
const BASELINE = path.join(__dirname, '..', 'docs', 'screenshots');
// 基準を撮り直したときは、スキルの見本（言語に依存しない「再現すべき見た目」）にも同じ画像を写す
const SKILL_COPY = path.join(__dirname, '..', '.claude', 'skills', 'bt-group-lease-consolidation', 'assets', 'screenshots');
const compare = process.argv.includes('--compare');
const outArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
const OUT = compare ? path.resolve(outArg || '/tmp/newlease-shots') : BASELINE;

// 撮る画面：[ファイル名, ハッシュ, 説明, 画面幅, 追加の操作]
const SHOTS = [
  ['pc-01-dashboard', 'dashboard', '全体の状況', 'pc'],
  ['pc-02-companies', 'companies', '①会社の設定', 'pc'],
  ['pc-03-policies', 'policies', '②会計方針', 'pc'],
  ['pc-04-contracts', 'contracts', '③物件登録', 'pc'],
  ['pc-05-journals', 'journals', '④仕訳', 'pc'],
  ['pc-06-worksheet', 'worksheet', '⑤連結精算表', 'pc'],
  ['pc-07-checks', 'checks', '⑥検算', 'pc'],
  ['pc-08-data', 'data', 'データ管理', 'pc'],
  ['pc-09-help', 'help', '使い方', 'pc'],
  ['pc-10-calc-panel', 'worksheet', '計算の確認欄（精算表の数値を押した状態）', 'pc', 'panel'],
  ['pc-11-palette-dark', 'dashboard', '配色ダーク', 'pc', 'dark'],
  ['sp-01-dashboard', 'dashboard', 'スマホ：全体の状況', 'sp'],
  ['sp-02-journals', 'journals', 'スマホ：仕訳', 'sp'],
  ['sp-03-worksheet', 'worksheet', 'スマホ：連結精算表', 'sp'],
];

async function diffImages(page, aPath, bBuf, diffPath) {
  const a = fs.readFileSync(aPath).toString('base64');
  const b = bBuf.toString('base64');
  const r = await page.evaluate(async ([a64, b64]) => {
    const load = (s) => new Promise((ok, ng) => { const im = new Image(); im.onload = () => ok(im); im.onerror = ng; im.src = `data:image/png;base64,${s}`; });
    const [A, B] = await Promise.all([load(a64), load(b64)]);
    if (A.width !== B.width || A.height !== B.height) return { size: `${A.width}×${A.height} → ${B.width}×${B.height}` };
    const cv = (im) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return [c, x.getImageData(0, 0, im.width, im.height)]; };
    const [, da] = cv(A); const [cB, db] = cv(B);
    const out = cB.getContext('2d').createImageData(B.width, B.height);
    let n = 0;
    for (let i = 0; i < da.data.length; i += 4) {
      const d = Math.max(Math.abs(da.data[i] - db.data[i]), Math.abs(da.data[i + 1] - db.data[i + 1]), Math.abs(da.data[i + 2] - db.data[i + 2]));
      if (d > 24) { n++; out.data.set([220, 0, 0, 255], i); } else { const g = (db.data[i] + db.data[i + 1] + db.data[i + 2]) / 3; out.data.set([g, g, g, 60], i); }
    }
    const c = document.createElement('canvas'); c.width = B.width; c.height = B.height; c.getContext('2d').putImageData(out, 0, 0);
    return { ratio: n / (da.data.length / 4), png: c.toDataURL('image/png').split(',')[1] };
  }, [a, b]);
  if (r.png) fs.writeFileSync(diffPath, Buffer.from(r.png, 'base64'));
  return r;
}

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { console.error('Playwright がありません（npm i -D playwright などで用意してください）'); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const srv = spawn(process.execPath, [path.join(__dirname, 'serve.mjs')], { env: { ...process.env, PORT }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const b = await chromium.launch();
  const errs = [];
  const results = [];
  try {
    const ctxs = {
      pc: await b.newContext({ viewport: { width: 1400, height: 950 }, deviceScaleFactor: 1 }),
      sp: await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }),
    };
    const pages = {};
    for (const [k, c] of Object.entries(ctxs)) {
      const p = await c.newPage();
      p.on('pageerror', (e) => errs.push(`画面のエラー: ${e.message}`));
      await p.goto(`${BASE}/#dashboard`);
      await p.evaluate(() => { try { localStorage.clear(); } catch { /* 使えない環境は無視 */ } });
      await p.reload(); await p.waitForTimeout(1200);
      pages[k] = p;
    }
    const cmp = compare ? await ctxs.pc.newPage() : null;
    for (const [file, hash, label, dev, extra] of SHOTS) {
      const p = pages[dev];
      await p.goto(`${BASE}/#${hash}`); await p.waitForTimeout(700);
      if (extra === 'dark') { await p.selectOption('#palette', 'dark'); await p.waitForTimeout(500); }
      if (extra === 'panel') { await p.evaluate(() => document.querySelector('.vcell, .v')?.click()); await p.waitForTimeout(600); }
      await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(200);
      const buf = await p.screenshot({ animations: 'disabled', caret: 'hide' });
      if (extra === 'dark') { await p.selectOption('#palette', 'bt'); await p.waitForTimeout(300); }
      const dest = path.join(OUT, `${file}.png`);
      fs.writeFileSync(dest, buf);
      if (!compare && fs.existsSync(path.dirname(SKILL_COPY))) { fs.mkdirSync(SKILL_COPY, { recursive: true }); fs.writeFileSync(path.join(SKILL_COPY, `${file}.png`), buf); }
      if (compare) {
        const base = path.join(BASELINE, `${file}.png`);
        if (!fs.existsSync(base)) { results.push(`${label.padEnd(18)}　基準の画像がありません（${file}.png）`); continue; }
        const r = await diffImages(cmp, base, buf, path.join(OUT, `${file}.diff.png`));
        results.push(r.size ? `${label}　画像の大きさが違う：${r.size}（画面の高さ・幅が変わった）` : `${label}　変わった画素 ${(r.ratio * 100).toFixed(2)}%${r.ratio > 0.002 ? '　← 見比べて確認' : ''}`);
      } else results.push(`${label}　→ docs/screenshots/${file}.png`);
    }
  } finally {
    await b.close();
    srv.kill();
  }
  console.log(results.join('\n'));
  if (compare) console.log(`\n今の画像と差分画像（赤＝変わった画素）：${OUT}\n変わった画面は、基準の画像と見比べ、利用者が了承した変更かを確かめること。了承のない変更ならコードを直す。`);
  console.log(errs.length ? `\nエラー ${errs.length}件\n${errs.slice(0, 20).join('\n')}` : '\nエラーなし');
  process.exit(errs.length ? 1 : 0);
})();
