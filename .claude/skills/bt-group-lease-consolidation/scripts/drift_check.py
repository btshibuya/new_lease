#!/usr/bin/env python3
"""方針のズレ（禁止事項）を、ソースの文字列から機械的に探す。言語・技術を問わず使える。

使い方:
    python3 drift_check.py <フォルダまたはファイル> [...] [--strict]

- 見つかったものは「候補」。正しい用法（例：「収集用 Excel」、見出しの左の印）もあるので、人が判断する。
- 利用者が認めた例外（references/03-design-decisions.md の E）の行には `drift-ok` と書いておくと、候補から外れる。
- --strict を付けると、「NG」の区分が1件でもあれば終了コード 1 を返す（自動テストに組み込む用）。
- 対象：テキストのファイル（.js .ts .tsx .jsx .vue .svelte .html .css .scss .py .cs .xaml .vb .bas .cls .frm .java .kt .swift .go .rb .php .json .md .txt など）。
"""
import os
import re
import sys

EXTS = {
    '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.html', '.htm', '.css', '.scss', '.less',
    '.py', '.cs', '.xaml', '.vb', '.bas', '.cls', '.frm', '.java', '.kt', '.swift', '.go', '.rb', '.php',
    '.json', '.yaml', '.yml', '.md', '.txt', '.razor', '.cshtml',
}
SKIP_DIRS = {'node_modules', '.git', 'dist', 'build', '__pycache__', '.venv', 'venv', 'bin', 'obj'}
# 禁止を説明している行（例：「innerHTML は使わない」）は候補にしない
EXPLAINS_RULE = re.compile(r'使わない|使用しない|禁止|しないこと|避ける|(?<![A-Za-z])NG(?![A-Za-z])|(?i:\bdo not\b|\bdon\'t\b|\bnever\b)')

# (区分, 名前, 正規表現, 行の条件〈この正規表現に合う行だけ〉, 説明)
RULES = [
    ('NG', '「支払利息」', re.compile(r'支払利息'), None,
     '科目名は「リース負債に係る利息費用」（利用者の指示 2026-11-11）'),
    ('NG', '配色名に製品名', re.compile(r'Word|Outlook|PowerPoint|\bPPT\b|Publisher'), None,
     '配色名はブルー・ライトブルー・グリーン・レッド・ティール（製品名は使わない）'),
    ('NG', '配色名に製品名（Excel）', re.compile(r'Excel'), re.compile(r'配色|パレット|palette|theme|カラー', re.I),
     '配色名に製品名を使わない（収集用 Excel など機能の名前は問題なし）'),
    ('NG', '「ライト」配色', re.compile(r'ライト(?!ブルー)'), re.compile(r'配色|パレット|palette|theme', re.I),
     '「ライト」配色は利用者の指示で廃止'),
    ('NG', 'HTML として挿入', re.compile(r'\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|dangerouslySetInnerHTML|v-html|document\.write\s*\('), None,
     '利用者の入力は文字として表示する（textContent など）'),
    ('NG', '外部のスクリプト・CDN', re.compile(r'https?://(?:[\w.-]*\.)?(?:cdn|unpkg|cdnjs|jsdelivr|googleapis|gstatic|bootstrapcdn|jquery)[\w.-]*/', re.I), None,
     '外部のスクリプト・CDN は使わない（データは端末の中だけ）'),
    ('要確認', '上部のタブ', re.compile(r'role=["\']tablist|\bTabControl\b|<Tab[ >]|class=["\'][^"\']*\btabs\b|\bMultiPage\b'), None,
     '画面の切替えは左のツリーだけ（上部のタブは使わない）'),
    ('要確認', '左の色線', re.compile(r'border-left\s*:\s*[2-9]\d*px\s+solid|border-left-width\s*:\s*[2-9]|BorderThickness\s*=\s*"[2-9]'), None,
     'ボタン・選択中の項目・数値の見出しの左に色の線を置かない（見出し h2 の印・灰色の細い区切り線は例外）'),
    ('要確認', '英語のボタン・見出し', re.compile(r'["\'>](Save|Export|Import|Dashboard|Submit|Cancel|Delete|Settings|Edit|Download|Upload|Loading\.\.\.|Back|Next|Search|Filter)["\'<]'), None,
     '画面の文言は日本語（動作を表す言葉に）'),
    ('要確認', 'マイナスの「-」表示', re.compile(r'toLocaleString\(|Intl\.NumberFormat|ToString\("N0"\)|format\(\s*["\']\{:,'), None,
     '金額のマイナスは「△」。共通の書式の関数を通しているか確かめる'),
]


def iter_files(paths):
    for p in paths:
        if os.path.isfile(p):
            yield p
            continue
        for root, dirs, files in os.walk(p):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS and not d.startswith('.')]
            for f in files:
                if os.path.splitext(f)[1].lower() in EXTS:
                    yield os.path.join(root, f)


def main(argv):
    strict = '--strict' in argv
    paths = [a for a in argv if not a.startswith('--')]
    if not paths:
        print(__doc__)
        return 2
    hits = {}
    for f in iter_files(paths):
        try:
            with open(f, encoding='utf-8') as fh:
                lines = fh.read().splitlines()
        except (UnicodeDecodeError, OSError):
            continue
        for no, line in enumerate(lines, 1):
            if EXPLAINS_RULE.search(line) or 'drift-ok' in line:
                continue
            for kind, name, rx, cond, why in RULES:
                if cond is not None and not cond.search(line):
                    continue
                if rx.search(line):
                    hits.setdefault((kind, name, why), []).append((f, no, line.strip()[:140]))
    if not hits:
        print('禁止事項の候補は見つかりませんでした。')
        return 0
    ng = 0
    for (kind, name, why), rows in sorted(hits.items(), key=lambda x: (x[0][0] != 'NG', x[0][1])):
        if kind == 'NG':
            ng += len(rows)
        print(f'\n[{kind}] {name}：{len(rows)}件　… {why}')
        for f, no, text in rows[:30]:
            print(f'  {f}:{no}  {text}')
        if len(rows) > 30:
            print(f'  ほか {len(rows) - 30}件')
    print(f'\n合計：NG の候補 {ng}件、要確認 {sum(len(r) for (k, _, _), r in hits.items() if k != "NG")}件（候補なので、正しい用法は無視してよい）')
    return 1 if (strict and ng) else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
