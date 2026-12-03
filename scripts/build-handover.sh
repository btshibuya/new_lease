#!/bin/bash
# 引継ぎフォルダ（別のアカウント・別の環境で開発を続けるための一式）と zip を作る。
#
# 使い方（リポジトリの一番上で）：
#   bash scripts/build-handover.sh <出力先の親フォルダ> [YYYYMMDD]
#   例）bash scripts/build-handover.sh /tmp/out          → /tmp/out/handover_new_lease_<今日>/ と同じ名前の .zip、
#                                                          小さい版 handover_new_lease_<今日>_small.zip（project/ を除く。チャットに添付する大きさの上限に備える。
#                                                          project/ は git clone repo.bundle project で同じ中身を作れる）
#
# 中身（docs/handover.md §12）：
#   00_README_最初に読んでください.md・01_PROMPT_新しいセッションに貼るプロンプト.md（docs/handover-kit/ のひな形から作る）、
#   02_HANDOVER_引き継ぎ書.md（docs/handover.md の写し）、bt-group-lease-consolidation.skill（スキル。evals/ を除く）、
#   project/（作成時のコミットの全ソース。スキルの evals/ を除く）、repo.bundle（履歴）、MANIFEST.txt、SHA256SUMS.txt
#
# 作る前に、未コミットの変更がないことを確かめる。作ったあと、project/ だけで npm test と画面の比較を実行し、
# 基準どおりでなければ止める（基準どおりでないものを引き継がないため）。Playwright がない環境では画面の比較を「未確認」と記録する。
set -euo pipefail

OUTROOT=${1:?出力先の親フォルダを指定してください（例：bash scripts/build-handover.sh /tmp/out）}
DATE8=${2:-$(TZ=Asia/Tokyo date +%Y%m%d)}
DATE10="${DATE8:0:4}-${DATE8:4:2}-${DATE8:6:2}"
NAME=handover_new_lease_${DATE8}
REPO=$(git rev-parse --show-toplevel)
SKILL=bt-group-lease-consolidation
mkdir -p "$OUTROOT"
OUTROOT=$(cd "$OUTROOT" && pwd)
B=$OUTROOT/$NAME
case "$B/" in "$REPO"/*) echo "出力先をリポジトリの外にしてください：$B"; exit 1;; esac

cd "$REPO"
test -z "$(git status --porcelain)" || { echo "未コミットの変更があります。コミットしてから作ってください。"; exit 1; }
BRANCH=$(git rev-parse --abbrev-ref HEAD)
HASH=$(git rev-parse --short HEAD)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

rm -rf "$B" "$OUTROOT/$NAME.zip" "$OUTROOT/${NAME}_small.zip"
mkdir -p "$B/project"

# 1. 全ソース（スキルの試験問題 evals/ は除く：受け取る立場の試験で答えを見せないため。repo.bundle には入っている）
git archive HEAD | tar -x -C "$B/project" --exclude=".claude/skills/*/evals"

# 2. 履歴（今のブランチと、あれば main）
REFS=("$BRANCH"); git show-ref --verify --quiet refs/heads/main && [ "$BRANCH" != main ] && REFS+=(main)
git bundle create "$B/repo.bundle" HEAD "${REFS[@]}" >/dev/null 2>&1

# 3. スキル（.skill はスキルのフォルダの zip。evals/・__pycache__ などは除く）
python3 - "$REPO/.claude/skills/$SKILL" "$B/$SKILL.skill" <<'PY'
import fnmatch, sys, zipfile
from pathlib import Path
src, dest = Path(sys.argv[1]), sys.argv[2]
with zipfile.ZipFile(dest, 'w', zipfile.ZIP_DEFLATED) as z:
    for f in sorted(src.rglob('*')):
        rel = f.relative_to(src.parent)
        parts = rel.parts
        if not f.is_file() or any(p in ('__pycache__', 'node_modules') for p in parts) or (len(parts) > 1 and parts[1] == 'evals') \
           or f.name == '.DS_Store' or fnmatch.fnmatch(f.name, '*.pyc'):
            continue
        z.write(f, str(rel))
PY

# 4. project/ だけで確かめる（基準どおりでなければ止める）
echo "npm test を実行しています（30〜60秒）…"
if (cd "$B/project" && npm test >"$TMP/test.log" 2>&1); then
  TESTS="$(grep -E '^# pass ' "$TMP/test.log" | awk '{print $3}')件すべて成功"
else
  tail -30 "$TMP/test.log"; echo "npm test が失敗しました。引継ぎフォルダは作りません。"; rm -rf "$B"; exit 1
fi
echo "画面の比較を実行しています…"
set +e
(cd "$B/project" && node scripts/screenshots.cjs --compare "$TMP/shots" >"$TMP/shots.log" 2>&1); RC=$?
set -e
NIMG=$(grep -c "変わった画素 0（" "$TMP/shots.log" || true)
case $RC in
  0) SHOTS="画像${NIMG}枚すべて「変わった画素 0」・画面の構造も一致" ;;
  2) SHOTS="未確認（この環境に Playwright がない）" ;;
  *) cat "$TMP/shots.log" | head -60; echo "画面が基準と違います（または撮影でエラー）。引継ぎフォルダは作りません。"; rm -rf "$B"; exit 1 ;;
esac
git clone -q "$B/repo.bundle" "$TMP/clone"
test "$(git -C "$TMP/clone" rev-parse --short HEAD)" = "$HASH" || { echo "repo.bundle から復元した最新のコミットが違います"; rm -rf "$B"; exit 1; }

# 5. 最初に読む文書・プロンプト（ひな形の置き換え）と引き継ぎ書の写し
fill() { sed -e "s/{{DATE}}/$DATE10/g" -e "s/{{COMMIT}}/$HASH/g" -e "s/{{NAME}}/$NAME/g" -e "s/{{TESTS}}/$TESTS/g" -e "s/{{SHOTS}}/$SHOTS/g" "$1" | sed -e '1{/^<!-- ひな形/d}'; }
fill "docs/handover-kit/00_README_最初に読んでください.md" > "$B/00_README_最初に読んでください.md"
fill "docs/handover-kit/01_PROMPT_新しいセッションに貼るプロンプト.md" > "$B/01_PROMPT_新しいセッションに貼るプロンプト.md"
{ echo '> この文書は project/docs/handover.md の写しです（中身は同じ）。直すときは project/ 側（リポジトリ）を直してください。'; echo; cat docs/handover.md; } > "$B/02_HANDOVER_引き継ぎ書.md"
if grep -q "{{" "$B"/0*.md; then echo "置き換えていないひな形の項目があります"; grep -n "{{" "$B"/0*.md; exit 1; fi

cat > "$B/MANIFEST.txt" <<M
引継ぎフォルダ：グループ内リース連結仕訳アプリ
作成日：$DATE10
元のリポジトリ：btshibuya/new_lease
ブランチ：$BRANCH（repo.bundle には ${REFS[*]} を入れている）
作成時のコミット：$(git rev-parse HEAD)
  $(git log -1 --format=%s)
コミット数：$(git rev-list --count HEAD)
project/ のファイル数：$(find "$B/project" -type f | wc -l)（スキルの evals/ は除く。repo.bundle には入っている）

作成時の確認（この project/ だけで実行）：
  npm test：$TESTS
  node scripts/screenshots.cjs --compare：$SHOTS
  git clone repo.bundle：履歴を復元でき、最新のコミットが $HASH であることを確認

基準：
  計算結果 project/tests/golden/sample-results.json（テストデータの17期間）
  画面     project/docs/screenshots/（先頭の画像14枚・画面全体の画像9枚・画面の構造 structure.json）
  どちらも、利用者が変更を了承したときだけ作り直す。
M

# 6. SHA-256 と zip（ファイル名は文字化けしても分かるよう先頭を英字にしている）
(cd "$B" && find . -type f ! -name SHA256SUMS.txt | LC_ALL=C sort | xargs -d '\n' sha256sum > SHA256SUMS.txt)
(cd "$OUTROOT" && python3 - "$NAME" <<'PY'
import os, sys, zipfile
name = sys.argv[1]
# 完全版と小さい版（project/ を除く）
for dest, skip in ((f'{name}.zip', None), (f'{name}_small.zip', os.path.join(name, 'project'))):
    with zipfile.ZipFile(dest, 'w', zipfile.ZIP_DEFLATED) as z:
        for root, dirs, files in os.walk(name):
            if skip and (root == skip or root.startswith(skip + os.sep)):
                continue
            dirs.sort()
            for f in sorted(files):
                p = os.path.join(root, f)
                z.write(p, p)
PY
)
(cd "$B" && sha256sum -c --quiet SHA256SUMS.txt) && echo "SHA256SUMS：すべて一致"
echo "npm test：$TESTS"
echo "画面の比較：$SHOTS"
echo "作成しました：$B"
echo "  完全版：$OUTROOT/$NAME.zip（$(du -h "$OUTROOT/$NAME.zip" | cut -f1)）"
echo "  小さい版（project/ なし）：$OUTROOT/${NAME}_small.zip（$(du -h "$OUTROOT/${NAME}_small.zip" | cut -f1)）"
