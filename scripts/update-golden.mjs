// 仕様の基準（tests/golden/sample-results.json）を今の計算結果で作り直す。
// 使い方：node scripts/update-golden.mjs
//
// 注意：これを実行してよいのは、利用者が「計算結果が変わること」を了承したときだけ。
// 了承のない変更でゴールデンテストが失敗したら、基準を作り直すのではなく、コードを直すこと。
// 作り直したら、変わった点（差の一覧）と利用者の了承をコミットメッセージと docs/handover.md に書く。
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { computeGolden, diffGolden } from '../tests/golden/golden-lib.js';

const file = new URL('../tests/golden/sample-results.json', import.meta.url);
const next = computeGolden();
if (existsSync(file)) {
  const diffs = diffGolden(JSON.parse(readFileSync(file, 'utf8')), next);
  console.log(diffs.length ? `基準から変わる点：${diffs.length}件\n${diffs.slice(0, 50).join('\n')}${diffs.length > 50 ? '\n…' : ''}` : '基準からの変更はありません。');
}
const text = `${JSON.stringify(next, null, 1)}\n`;
writeFileSync(file, text);
// スキルにも同じ基準を置く（スキルだけを渡して別の言語で作り直すときの「正解の控え」）
const skillDir = new URL('../.claude/skills/bt-group-lease-consolidation/assets/golden/', import.meta.url);
mkdirSync(skillDir, { recursive: true });
writeFileSync(new URL('sample-results.json', skillDir), text);
console.log(`書き出しました：tests/golden/sample-results.json とスキルの assets/golden/sample-results.json（期間 ${Object.keys(next.periods).length}件）`);
