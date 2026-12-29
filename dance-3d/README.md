# 慢慢跳

3D 舞蹈練習網頁：慢速、放大手腳、八拍重複、鏡像，還能把影片或正在播的 YouTube 轉成 3D 動作（只在瀏覽器裡處理，只留下動作）。

- `src/dances.js`：三支自編練習舞。每個動作是一個八拍，`k(拍, 姿勢)` 寫關鍵姿勢。
- `src/motion.js`：姿勢之間的補間和反向運動學。
- `src/capture.js`：影片轉 3D（MediaPipe Holistic）。
- `src/yt.js`：YouTube 嵌入播放器，原曲從 YouTube 播。
- `src/gen-body.mjs`：產生人物模型 `body.bin`。

改完重新打包：

```sh
npm i three esbuild
npm run body    # 改人物外型時才需要
npm run build
```

用到的開源：three.js（MIT）、MediaPipe（Apache-2.0）、Archivo Black（OFL）。
