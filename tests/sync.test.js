// 写しの一致のテスト：デザインの土台・見本・基準（計算・画面）の写しが、正のファイルと同じであること。
// 写しがずれると、別のセッション・別のアカウントがずれた方を正として作ってしまう（デザイン・仕様のズレの原因）。
// 失敗したら：正のファイル（左側）を確かめ、写し（右側）へ同じ内容を写す。手順はスキルの SKILL.md「このスキルの保守」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const SK = '.claude/skills/bt-group-lease-consolidation/assets/';
const same = (a, b) => {
  assert.ok(existsSync(new URL(b, root)), `写しがありません：${b}`);
  assert.ok(readFileSync(new URL(a, root)).equals(readFileSync(new URL(b, root))), `写しが正と違います：${a}（正）→ ${b}（写し）`);
};

test('デザインの土台・ロゴ・見本の写しが design/ と同じ', () => {
  same('design/style.css', 'app/bt-style.css');
  same('design/style.css', `${SK}web-reference/style.css`);
  same('app/styles.css', `${SK}web-reference/app-styles.css`);
  same('design/bt-logo.png', 'app/bt-logo.png');
  same('design/bt-logo.png', `${SK}web-reference/bt-logo.png`);
  same('design/design-sample.html', `${SK}web-reference/design-sample.html`);
});

test('仕様の基準（計算結果）と画面の基準（スクリーンショット）の写しがスキルにもある', () => {
  same('tests/golden/sample-results.json', `${SK}golden/sample-results.json`);
  same('docs/screenshots/structure.json', `${SK}screenshots/structure.json`);
  const shots = readdirSync(new URL('docs/screenshots/', root)).filter((f) => f.endsWith('.png'));
  assert.ok(shots.length >= 14, `基準のスクリーンショットが足りません（${shots.length}枚）`);
  const full = readdirSync(new URL('docs/screenshots/full/', root)).filter((f) => f.endsWith('.png'));
  assert.ok(full.length >= 9, `画面全体の基準の画像が足りません（${full.length}枚）`);
  for (const f of shots) same(`docs/screenshots/${f}`, `${SK}screenshots/${f}`);
  const extra = readdirSync(new URL(`${SK}screenshots/`, root)).filter((f) => f.endsWith('.png') && !shots.includes(f));
  assert.deepEqual(extra, [], `スキルにだけある古い画像：${extra.join('、')}`);
});
