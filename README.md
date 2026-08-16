# 目押しマスター | Slot Timing Practice

スロット風の目押し（リール停止タイミング）練習サイトです。サーバー不要・HTML/CSS/JSのみで動作します。

## 遊び方

1. **START**（またはスペースキー）でリールをスタート
2. 画面上部の **TARGET** に表示された絵柄を狙う
3. 各リール下のボタン（クリック、またはキーボード `Z` / `X` / `C`）でリールを停止
4. 3リールとも目標の絵柄で止められたら **JACKPOT！**
5. 停止精度に応じて `PERFECT` / `GREAT` / `GOOD` / `MISS` を判定、スコアとコンボを競う

難易度は EASY / NORMAL / HARD / 鬼 の4段階から選択できます。

やり込み要素として実績（87種）・レベル/XP・生涯スタッツを搭載。記録は localStorage と Cookie の二重保存で永続化され、手動バックアップ（JSON書き出し/読み込み）も可能です。

JACKPOT時は光線バーストや紙吹雪などの演出を強めにしていますが、点滅のような光過敏の方に配慮が必要な表現は避け、OS/ブラウザの「視差効果を減らす」設定（`prefers-reduced-motion`）が有効な場合は自動的に演出を控えめにします。

## 更新履歴

サイト内フッターの `v1.x.x · YYYY-MM-DD` バッジをクリックすると、更新履歴（バージョンと日時、変更内容）を確認できます。ソースコード上は `script.js` の `CHANGELOG` / `APP_VERSION` に記録されています。

## 公開ページ

GitHub Pages: https://kaikomziu.github.io/Slot-Sites-AI-GENERETE-/

## ローカルで開く

`index.html` をブラウザで直接開くだけで動作します。
