// 仕様の基準（ゴールデン）テスト：テストデータの計算結果（仕訳・検算・注記）が、了承済みの基準と一致すること。
// 失敗したら：利用者が了承していない計算の変更（仕様のズレ）なのでコードを直す。
// 利用者が変更を了承したときだけ node scripts/update-golden.mjs で基準を作り直す。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeGolden, diffGolden } from './golden/golden-lib.js';

test('テストデータの計算結果が、了承済みの基準（tests/golden/sample-results.json）と一致する', () => {
  const expected = JSON.parse(readFileSync(new URL('./golden/sample-results.json', import.meta.url), 'utf8'));
  const diffs = diffGolden(expected, computeGolden());
  assert.equal(diffs.length, 0, `計算結果が基準と ${diffs.length} か所違います（了承のない仕様の変更の可能性）。\n${diffs.slice(0, 30).join('\n')}${diffs.length > 30 ? '\n…' : ''}`);
});
