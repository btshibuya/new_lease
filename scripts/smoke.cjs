// 画面の確認：全画面 × 年度・四半期・月次を開き、期間を進め、押せる数値をいくつか押して、エラーが出ないかを確かめる。
// 使い方：node scripts/smoke.cjs   （Playwright と Chromium が必要。ローカルサーバーはこのスクリプトが起動・終了する）
// 保存データを消してサンプルデータで確かめる（ブラウザは毎回新しいので、利用者のデータには影響しない）。
// 処理時間の計測は scripts/bench.mjs で行う（ここでは画面の待ち時間が入るため測らない）。
const { spawn } = require('child_process');
const path = require('path');

const PORT = process.env.PORT || '8125';
const BASE = `http://127.0.0.1:${PORT}`;

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { console.error('Playwright がありません（npm i -D playwright などで用意してください）'); process.exit(2); }
  const srv = spawn(process.execPath, [path.join(__dirname, 'serve.mjs')], { env: { ...process.env, PORT }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const b = await chromium.launch();
  const errs = [];
  try {
    const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
    p.on('pageerror', (e) => errs.push(`画面のエラー: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') errs.push(`コンソールのエラー: ${m.text()}`); });
    await p.goto(`${BASE}/#dashboard`);
    await p.evaluate(() => { try { localStorage.clear(); } catch { /* 使えない環境は無視 */ } });
    await p.reload(); await p.waitForTimeout(1000);
    const pages = ['dashboard', 'companies', 'policies', 'contracts', 'journals', 'worksheet', 'checks', 'data', 'help'];
    for (const gran of ['年度', '四半期', '月次']) {
      await p.evaluate((g) => { const x = [...document.querySelectorAll('.seg button')].find((y) => y.textContent === g); if (x) x.click(); }, gran);
      await p.waitForTimeout(400);
      for (const pg of pages) {
        await p.goto(`${BASE}/#${pg}`); await p.waitForTimeout(350);
        for (let k = 0; k < 2; k++) { await p.evaluate(() => { const x = [...document.querySelectorAll('.period-nav button')]; if (x[1] && !x[1].disabled) x[1].click(); }); await p.waitForTimeout(200); }
        const subs = await p.evaluate(() => document.querySelectorAll('.nav-sub a').length);
        console.log(`${gran}　${pg.padEnd(10)}　画面内の移動 ${subs}件`);
      }
    }
    // 計算の確認：各画面の押せる数値をいくつか押す
    for (const pg of ['worksheet', 'journals', 'contracts', 'dashboard']) {
      await p.goto(`${BASE}/#${pg}`); await p.waitForTimeout(500);
      const n = await p.evaluate(() => document.querySelectorAll('.vcell, .v').length);
      for (const i of [0, Math.floor(n / 3), Math.floor((2 * n) / 3)]) { await p.evaluate((j) => document.querySelectorAll('.vcell, .v')[j]?.click(), i); await p.waitForTimeout(150); }
      const opened = await p.evaluate(() => !!document.querySelector('.panel') && getComputedStyle(document.querySelector('.panel')).display !== 'none');
      console.log(`計算の確認　${pg.padEnd(10)}　押せる数値 ${n}件　欄が開いた：${opened ? 'はい' : 'いいえ'}`);
    }
  } finally {
    await b.close();
    srv.kill();
  }
  console.log(errs.length ? `\nエラー ${errs.length}件\n${errs.slice(0, 20).join('\n')}` : '\nエラーなし');
  process.exit(errs.length ? 1 : 0);
})();
