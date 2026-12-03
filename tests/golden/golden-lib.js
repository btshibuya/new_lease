// 仕様の基準（ゴールデン）：テストデータ（会社7社・契約52件）を既定の会計方針で計算した結果を、
// 期間・仕訳の種類・会社・科目の単位でまとめる。tests/golden.test.js と scripts/update-golden.mjs が使う。
//
// 目的：別のセッション・別のアカウントで開発を続けたときに、利用者が了承していない計算の変更（仕様のズレ）を
// 機械的に見つけること。基準を更新してよいのは、利用者が計算の変更を了承したときだけ（docs/handover.md 参照）。
import { sampleData } from '../../app/src/engine/sample.js';
import { sanitizeData } from '../../app/src/engine/data.js';
import { defaultPolicies } from '../../app/src/engine/policies.js';
import { buildSchedule } from '../../app/src/engine/schedule.js';
import { generateAll, netByAccount } from '../../app/src/engine/elimination.js';
import { runChecks, snapshotNets } from '../../app/src/engine/checks.js';
import { groupNoteAmounts } from '../../app/src/engine/notes.js';
import { buildPeriods, ymToIndex } from '../../app/src/engine/util.js';
import { accountLabel } from '../../app/src/engine/accounts.js';

/** 基準に含める期間（年度・四半期・月次・累計）。範囲を変えると基準も作り直しになる */
function goldenPeriods() {
  const from = ymToIndex('2024-04'), to = ymToIndex('2045-03');
  const pick = (gran, pred) => buildPeriods(from, to, 3, gran).filter(pred);
  const fy = (p, y) => p.fyEnd === ymToIndex(`${y}-03`);
  return [
    ...pick('year', (p) => p.end >= ymToIndex('2028-03') && p.end <= ymToIndex('2033-03')).map((p) => ({ gran: 'year', p })),
    ...pick('quarter', (p) => fy(p, 2030)).map((p) => ({ gran: 'quarter', p })),
    ...pick('quarter_ytd', (p) => fy(p, 2030)).map((p) => ({ gran: 'quarter_ytd', p })),
    ...pick('month', (p) => fy(p, 2030) && p.start <= ymToIndex('2029-06')).map((p) => ({ gran: 'month', p })),
  ];
}

const keyOf = (gran, p) => `${gran}:${p.label}`;
const nz = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** 今のコードでテストデータを計算し、基準の形にまとめる */
export function computeGolden() {
  const pol = defaultPolicies();
  const d = sanitizeData(sampleData()).data;
  const cache = new Map();
  for (const c of d.contracts) cache.set(c.id, buildSchedule(c, pol, { lesseeCompany: d.companies.find((x) => x.code === c.lesseeCo) }));
  const out = {
    $comment: '仕様の基準（ゴールデン）。更新は利用者が計算の変更を了承したときだけ：node scripts/update-golden.mjs',
    data: { companies: d.companies.length, contracts: d.contracts.length },
    periods: {},
  };
  for (const { gran, p } of goldenPeriods()) {
    const gen = generateAll(d, p, pol, { schedCache: cache });
    // 仕訳の種類（C-01 など）× 個社修正／連結修正 × 会社 × 表示科目 の純額（借方＋、貸方−）
    const byTpl = {};
    for (const j of gen.journals) {
      for (const l of j.lines) {
        const k = `${j.tpl}|${j.kind || 'CON'}|${l.co}|${accountLabel(l, pol, {})}`;
        byTpl[k] = (byTpl[k] || 0) + l.amt;
      }
    }
    const checks = runChecks(d, p, pol, gen, {}, { schedCache: cache, lockCache: new Map() });
    const rec = {
      journals: gen.journals.length,
      errors: gen.errors.map((e) => `${e.contractId}:${e.message}`),
      checks: Object.fromEntries(checks.map((c) => [c.id, c.status])),
      byAccount: nz(Object.fromEntries(netByAccount(gen.journals, pol, {}))),
      byTpl: nz(byTpl),
    };
    if (gran === 'year') {
      rec.notes = nz(Object.fromEntries([...groupNoteAmounts(gen, p, pol, d.companies)].map(([k, v]) => [k, v.amount])));
      // 契約別の純額（どの契約で差が出たかを特定するため。年度のみ）
      rec.byContract = Object.fromEntries(Object.entries(snapshotNets(gen, pol, {})).sort(([a], [b]) => (a < b ? -1 : 1)).map(([cid, v]) => [cid, nz(v.nets)]));
    }
    out.periods[keyOf(gran, p)] = rec;
  }
  return out;
}

/** 基準と今の計算の差を「どこが・いくつ→いくつ」の一覧にする */
export function diffGolden(expected, actual, path = '') {
  const diffs = [];
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if (isObj(expected) && isObj(actual)) {
    for (const k of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      if (k === '$comment') continue;
      diffs.push(...diffGolden(expected[k], actual[k], path ? `${path} › ${k}` : k));
    }
  } else if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    diffs.push(`${path}：基準 ${JSON.stringify(expected) ?? '（なし）'} → 今 ${JSON.stringify(actual) ?? '（なし）'}`);
  }
  return diffs;
}
