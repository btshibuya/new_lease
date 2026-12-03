// デザインの基準（画面の画像と画面の構造）を撮る・比べる。
//
// 使い方：
//   node scripts/screenshots.cjs                   … 基準を作り直す（利用者がデザインの変更を了承したときだけ）
//   node scripts/screenshots.cjs --compare [出力先] … 今の画面を撮り、基準と比べる（基準は書き換えない）
//                                                    出力先（既定：/tmp/newlease-shots）に今の画像・差分画像（変わった画素を赤）・今の構造を保存する
//
// 基準は3種類（docs/screenshots/）：
//   1. 画面の先頭の画像（14枚）：PC 1400×950（倍率1）の9画面＋計算の確認欄＋配色ダーク、スマホ 390×844（倍率2）の3画面。スキルの assets/screenshots/ にも写す
//   2. 画面全体の画像（full/ の9枚）：PC の9画面を下の端まで。画面の下の方のカード・表の変化も見つける（大きいのでスキルには写さない）
//      アプリは画面外のカードの描画を省く（content-visibility: auto）ため、撮るときだけ、すべてのカードを描くように切り替える（アプリは変えない）
//   3. 画面の構造（structure.json）：画面ごとのカードの見出し・表の列の見出し・ボタンの文言・押せる数値の数・グラフの数・左ツリー、
//      カードごとの「表の中身」（表の数・行の数・セルの文字の指紋）と「文字」（カードの全文字の数と指紋。グラフの目盛り・主な数値も含む）、
//      主な部品の色と形（ボタンの角丸、主ボタンの紺、見出しの印、左の色線のある部品の一覧など）。フォントや環境の違いに左右されにくい。スキルにも写す
//      ※画面の側で集計している数値（科目別集計表の右の列など）は計算結果の基準（npm test）では守られないため、ここで守る
//
// 目的：別のセッション・別のアカウントで開発を続けたときに、利用者が了承していない見た目・構成の変更（デザインのズレ）を見つけること。
// 撮影の条件は毎回同じ：保存データを消したサンプルデータ、年度（2028年3月期）、配色ビジネストラスト、時刻 2026-12-03 10:00（日本時間）に固定、言語 ja-JP。
// Playwright と Chromium が必要。ローカルサーバーはこのスクリプトが起動・終了する。
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || '8126';
const BASE = `http://127.0.0.1:${PORT}`;
const BASELINE = path.join(__dirname, '..', 'docs', 'screenshots');
// 基準を作り直したときは、スキルの見本（言語に依存しない「再現すべき見た目」）にも同じもの（先頭の画像と構造）を写す
const SKILL_COPY = path.join(__dirname, '..', '.claude', 'skills', 'bt-group-lease-consolidation', 'assets', 'screenshots');
const compare = process.argv.includes('--compare');
const outArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
const OUT = compare ? path.resolve(outArg || '/tmp/newlease-shots') : BASELINE;

const PAGES = [
  ['01', 'dashboard', '全体の状況'],
  ['02', 'companies', '①会社の設定'],
  ['03', 'policies', '②会計方針'],
  ['04', 'contracts', '③物件登録'],
  ['05', 'journals', '④仕訳'],
  ['06', 'worksheet', '⑤連結精算表・CF・注記'],
  ['07', 'checks', '⑥検算・期間の確定'],
  ['08', 'data', 'データの保存・変更履歴'],
  ['09', 'help', '使い方・設例'],
];
// 撮る画像：[ファイル名, ハッシュ, 説明, 画面幅, 追加の操作]
const SHOTS = [
  ...PAGES.map(([n, h, l]) => [`pc-${n}-${h}`, h, l, 'pc']),
  ['pc-10-calc-panel', 'worksheet', '計算の確認欄（精算表の数値を押した状態）', 'pc', 'panel'],
  ['pc-11-palette-dark', 'dashboard', '配色ダーク', 'pc', 'dark'],
  ['sp-01-dashboard', 'dashboard', 'スマホ：全体の状況', 'sp'],
  ['sp-02-journals', 'journals', 'スマホ：仕訳', 'sp'],
  ['sp-03-worksheet', 'worksheet', 'スマホ：連結精算表', 'sp'],
  ...PAGES.map(([n, h, l]) => [`full/pc-${n}-${h}.full`, h, `画面全体：${l}`, 'pc', 'full']),
];

/** 画面の構造（文字と数で表せるもの）を集める。ブラウザの中で実行する */
function collectStructure() {
  const txt = (e) => (e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const tally = (arr) => { const o = {}; for (const a of arr) if (a) o[a] = (o[a] || 0) + 1; return o; };
  // 文字の指紋（FNV-1a 32bit）。中身が1文字でも変われば値が変わる
  const fp = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
  const tableBody = (c) => {
    const ts = [...c.querySelectorAll('table')];
    if (!ts.length) return '（表なし）';
    const rows = ts.flatMap((t) => [...t.querySelectorAll('tr')]);
    const cells = rows.map((r) => [...r.querySelectorAll('th, td')].map(txt).join('\t')).join('\n');
    return `表${ts.length}・行${rows.length}・指紋 ${fp(cells)}`;
  };
  const main = document.querySelector('#main');
  const cards = [...main.querySelectorAll('section.card')].map((c) => ({
    見出し: txt(c.querySelector('h2')),
    小見出し: [...c.querySelectorAll('h3')].map(txt),
    表の列: tally([...c.querySelectorAll('table')].map((t) => [...(t.tHead || t).querySelectorAll('th')].slice(0, 40).map(txt).join('｜'))),
    ボタン: tally([...c.querySelectorAll('button')].map(txt)),
    切替え: [...c.querySelectorAll('.seg')].map((s) => [...s.querySelectorAll('button')].map(txt).join('｜')),
    入力欄の見出し: [...c.querySelectorAll('label')].map(txt).filter(Boolean).slice(0, 60),
    押せる数値: c.querySelectorAll('.v, .vcell').length,
    グラフ: c.querySelectorAll('svg').length,
    表の中身: tableBody(c),
    文字: (() => { const t = txt(c); return `${t.length}字・指紋 ${fp(t)}`; })(),
  }));
  return {
    手順の見出し: txt(main.querySelector('.step-title, h1')),
    左ツリー: [...document.querySelectorAll('.nav-head')].map(txt),
    この画面内の移動: [...document.querySelectorAll('.nav-sub a')].map(txt),
    カードの数: cards.length,
    カード: cards,
  };
}

/** 主な部品の色と形、左の色線のある部品の一覧（デザインの決まりに関わるもの）。ブラウザの中で実行する */
function collectStyles() {
  const pick = (sel, props) => { const e = document.querySelector(sel); if (!e) return '（この画面にない）'; const s = getComputedStyle(e); return Object.fromEntries(props.map((p) => [p, s[p]])); };
  const gray = (c) => { const m = c.match(/\d+(\.\d+)?/g); if (!m) return true; const [r, g, b, a] = m.map(Number); return a === 0 || (Math.max(r, g, b) - Math.min(r, g, b) < 24); };
  const lines = {};
  for (const e of document.querySelectorAll('body *')) {
    const s = getComputedStyle(e);
    const w = parseFloat(s.borderLeftWidth);
    if (w >= 3 && s.borderLeftStyle !== 'none' && !gray(s.borderLeftColor)) {
      const k = `${e.tagName.toLowerCase()}${[...e.classList].map((c) => `.${c}`).join('')}`;
      lines[k] = (lines[k] || 0) + 1;
    }
  }
  return {
    文字: pick('body', ['fontFamily', 'fontSize', 'color', 'backgroundColor']),
    ヘッダー: pick('.app-header', ['backgroundColor', 'minHeight']),
    ヘッダーの下の線: (() => { const e = document.querySelector('.app-header'); return e ? getComputedStyle(e, '::after').backgroundImage : '（なし）'; })(),
    左ツリーの幅: pick('.sidebar', ['width']),
    選択中の手順: pick('.nav-step.on .nav-head', ['backgroundColor', 'borderTopColor', 'borderLeftWidth', 'borderLeftColor', 'borderRadius', 'boxShadow', 'color', 'fontWeight']),
    ボタン: pick('.btn:not(.btn-primary):not(.btn-link)', ['borderRadius', 'backgroundColor', 'borderTopColor', 'borderLeftWidth', 'boxShadow', 'color']),
    主ボタン: pick('.btn-primary', ['borderRadius', 'backgroundColor', 'borderLeftWidth', 'boxShadow', 'color']),
    カード: pick('section.card', ['borderRadius', 'borderLeftWidth', 'borderTopColor', 'backgroundColor', 'boxShadow']),
    カードの見出し: pick('section.card h2', ['color', 'fontSize', 'borderLeftWidth', 'borderLeftColor']),
    主な数値: pick('.kpi .k', ['borderRadius', 'borderLeftWidth', 'borderTopColor', 'backgroundColor', 'boxShadow']),
    計算の確認欄: pick('.panel', ['width', 'display']),
    左の色線のある部品: lines,
  };
}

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
      if (d > 0) { n++; out.data.set([220, 0, 0, 255], i); } else { const g = (db.data[i] + db.data[i + 1] + db.data[i + 2]) / 3; out.data.set([g, g, g, 60], i); }
    }
    if (!n) return { n: 0, ratio: 0 };
    const c = document.createElement('canvas'); c.width = B.width; c.height = B.height; c.getContext('2d').putImageData(out, 0, 0);
    return { n, ratio: n / (da.data.length / 4), png: c.toDataURL('image/png').split(',')[1] };
  }, [a, b]);
  if (r.png) fs.writeFileSync(diffPath, Buffer.from(r.png, 'base64'));
  return r;
}

/** 構造の差を「どこが・どう変わったか」の一覧にする */
function diffJson(a, b, p = '') {
  const isObj = (v) => v && typeof v === 'object';
  if (isObj(a) && isObj(b) && Array.isArray(a) === Array.isArray(b)) {
    const out = [];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out.push(...diffJson(a[k], b[k], p ? `${p} › ${k}` : k));
    return out;
  }
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [`${p}：基準 ${JSON.stringify(a) ?? '（なし）'} → 今 ${JSON.stringify(b) ?? '（なし）'}`];
}

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { console.error('Playwright がありません（npm i -D playwright などで用意してください）'); process.exit(2); }
  fs.mkdirSync(path.join(OUT, 'full'), { recursive: true });
  const srv = spawn(process.execPath, [path.join(__dirname, 'serve.mjs')], { env: { ...process.env, PORT }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const b = await chromium.launch();
  const errs = [];
  const results = [];
  let changed = 0;
  const structure = { $comment: 'デザインの基準（画面の構造）。作り直しは利用者がデザインの変更を了承したときだけ：node scripts/screenshots.cjs', 条件: 'サンプルデータ・2028年3月期・配色ビジネストラスト・PC 1400×950', 画面: {}, 主な部品: null };
  try {
    // 時刻・地域・言語を固定する（変更履歴の日時やハッシュが撮るたびに変わらないように。別の環境でも同じ表示にするため）
    const common = { locale: 'ja-JP', timezoneId: 'Asia/Tokyo' };
    const ctxs = {
      pc: await b.newContext({ ...common, viewport: { width: 1400, height: 950 }, deviceScaleFactor: 1 }),
      sp: await b.newContext({ ...common, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }),
    };
    const pages = {};
    for (const [k, c] of Object.entries(ctxs)) {
      await c.clock.setFixedTime(new Date('2026-12-03T10:00:00+09:00'));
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
      if (dev === 'pc' && !extra) {
        const label2 = PAGES.find((x) => x[1] === hash)[2];
        structure.画面[label2] = await p.evaluate(collectStructure);
        // 主な部品の色と形は、その部品が最初に出てくる画面の値を記録する。左の色線は画面ごとに記録する
        const st = await p.evaluate(collectStyles);
        structure.画面[label2].左の色線のある部品 = st.左の色線のある部品;
        delete st.左の色線のある部品;
        structure.主な部品 = structure.主な部品 || {};
        for (const [k, v] of Object.entries(st)) if (!structure.主な部品[k] || structure.主な部品[k] === '（この画面にない）') structure.主な部品[k] = v;
      }
      // 画面全体の画像：画面外のカードも描く（撮影のときだけ。アプリの content-visibility: auto を一時的に無効にする）
      // （アプリの CSP はインラインの <style> を禁止しているため、JavaScript から要素の style を直接設定する。撮り終えたら元に戻す）
      if (extra === 'full') { await p.evaluate(() => { for (const e of document.querySelectorAll('body *')) if (getComputedStyle(e).contentVisibility === 'auto') { e.style.setProperty('content-visibility', 'visible', 'important'); e.dataset.shotVisible = '1'; } }); await p.waitForTimeout(500); }
      if (extra === 'panel') structure.計算の確認欄 = await p.evaluate(() => { const e = document.querySelector('.panel'); const s = getComputedStyle(e); return { 幅: s.width, 見出し: [...e.querySelectorAll('h3, b, th')].slice(0, 12).map((x) => x.textContent.trim()) }; });
      const buf = await p.screenshot({ animations: 'disabled', caret: 'hide', fullPage: extra === 'full' });
      if (extra === 'dark') { await p.selectOption('#palette', 'bt'); await p.waitForTimeout(300); }
      if (extra === 'full') await p.evaluate(() => { for (const e of document.querySelectorAll('[data-shot-visible]')) { e.style.removeProperty('content-visibility'); delete e.dataset.shotVisible; } });
      const dest = path.join(OUT, `${file}.png`);
      fs.writeFileSync(dest, buf);
      if (!compare && extra !== 'full' && fs.existsSync(path.dirname(SKILL_COPY))) { fs.mkdirSync(SKILL_COPY, { recursive: true }); fs.writeFileSync(path.join(SKILL_COPY, `${file}.png`), buf); }
      if (compare) {
        const base = path.join(BASELINE, `${file}.png`);
        if (!fs.existsSync(base)) { changed++; results.push(`${label}　基準の画像がありません（${file}.png）`); continue; }
        const r = await diffImages(cmp, base, buf, path.join(OUT, `${file}.diff.png`));
        if (r.size || r.n) changed++;
        results.push(r.size ? `${label}　画像の大きさが違う：${r.size}（画面の高さ・幅が変わった）　← 見比べて確認` : `${label}　変わった画素 ${r.n}（${(r.ratio * 100).toFixed(4)}%）${r.n ? '　← 見比べて確認' : ''}`);
      } else results.push(`${label}　→ docs/screenshots/${file}.png`);
    }
  } finally {
    await b.close();
    srv.kill();
  }
  const sText = `${JSON.stringify(structure, null, 1)}\n`;
  if (compare) {
    fs.writeFileSync(path.join(OUT, 'structure.json'), sText);
    const basePath = path.join(BASELINE, 'structure.json');
    const baseS = fs.existsSync(basePath) ? JSON.parse(fs.readFileSync(basePath, 'utf8')) : null;
    // 「カード › 3」のような番号に、基準でのカードの見出しを添える（どのカードかを分かりやすくする）
    const named = (x) => x.replace(/^画面 › (.+?) › カード › (\d+) › /, (m, pg, i) => { const hd = baseS?.画面?.[pg]?.カード?.[i]?.見出し; return `画面 › ${pg} › カード ${Number(i) + 1}${hd ? `「${hd}」` : ''} › `; });
    const sd = baseS ? diffJson(baseS, JSON.parse(sText)).filter((x) => !x.startsWith('$comment')).map(named) : ['基準の構造（structure.json）がありません'];
    if (sd.length) changed++;
    results.push('', sd.length ? `画面の構造：基準と ${sd.length} か所違う　← 確認\n${sd.slice(0, 60).map((x) => `  ${x}`).join('\n')}${sd.length > 60 ? '\n  …' : ''}` : '画面の構造：基準と一致（見出し・表の列・ボタン・押せる数値の数・表の中身と文字の指紋・主な部品の色と形）');
  } else {
    fs.writeFileSync(path.join(BASELINE, 'structure.json'), sText);
    if (fs.existsSync(path.dirname(SKILL_COPY))) fs.writeFileSync(path.join(SKILL_COPY, 'structure.json'), sText);
    results.push('画面の構造　→ docs/screenshots/structure.json');
  }
  console.log(results.join('\n'));
  if (compare) console.log(`\n${changed ? `基準と違うもの：${changed}件。` : 'すべて基準と一致。'}今の画像・差分画像（赤＝変わった画素）・今の構造：${OUT}\n違いが出たら、基準と見比べ、利用者が了承した変更か（頼まれた範囲だけか）を確かめること。了承のない変更ならコードを直す。`);
  console.log(errs.length ? `\nエラー ${errs.length}件\n${errs.slice(0, 20).join('\n')}` : '\nエラーなし');
  process.exit(errs.length ? 1 : compare && changed ? 3 : 0);
})();
