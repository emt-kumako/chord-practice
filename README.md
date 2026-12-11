# 和弦練習

24 個大小調 × 3 大組（8 組和弦進行）的鍵盤和聲練習網站。純 HTML/JS，不用建置。主要裝置是 iPad Pro 12.9 吋 Safari。

- 本機執行：`python3 -m http.server 8765`，開 http://localhost:8765
- 測試：`npm test`（單元）、`npm run test:e2e`（開電腦上的 Chrome 或 Edge 用模擬的 MIDI 琴彈一遍，要連網）；麥克風判定的準確度：開 `tests/detect.html`，再執行 `tests/bench.js` 的 `run`
- 麥克風只能在 HTTPS 或 localhost 使用；聲音只在裝置上分析，不上傳、不錄音

| 檔案 | 內容 |
|---|---|
| `js/theory.js` | 8 組進行、移調、升降記號（新增進行改這裡） |
| `js/score.js` | 五線譜 |
| `js/audio.js` | 鋼琴聲 |
| `js/mic.js`、`js/detect.js` | 收音、和弦判定 |
| `js/midi.js` | MIDI 琴輸入（Safari 不支援 Web MIDI） |
| `js/beat.js` | 跟拍子的時間表 |
| `js/grade.js` | 錯音計算、熟練度分級 |
| `calibrate.html`、`js/calibrate*.js` | 真琴校正頁：量測麥克風判定真琴的準確度 |
| `js/app.js` | 畫面、練習、模擬考、熟練度 |

判定標準：麥克風看音名、低音、高音旋律；螢幕琴鍵和 MIDI 要完全相同。

手機也能用：直放時琴鍵分高低兩排、譜左右滑；橫放時琴鍵一排。

使用 [VexFlow](https://www.vexflow.com/)（MIT）與 Salamander Grand Piano 取樣（Alexander Holm，CC BY 3.0）。

更新上線時，把 `index.html`、`calibrate.html` 和 `js/*.js` 裡所有的 `?v=` 一起加 1，否則瀏覽器可能混用新舊檔案。
