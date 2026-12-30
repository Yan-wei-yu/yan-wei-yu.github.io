# 慢慢跳

3D 舞蹈練習網頁：慢速、放大手腳、分段重複、鏡像。舞由使用者自己加：YouTube 或 IG 的連結、手邊的影片，或匯入動作檔。影片只在瀏覽器裡處理，只留下動作。

- `src/capture.js`：影片轉 3D（MediaPipe Holistic）、把動作套到人物、讓踩地的腳不滑。
- `src/rig.js`、`src/joints.js`：人物骨架。
- `src/yt.js`：YouTube 嵌入播放器，原曲從 YouTube 播。
- `tools/`：產生人物 `body.bin` 和貼圖。人物是原創角色，沒有對應真人。

打包：

```sh
npm i three esbuild
npm run build
```

改人物外型時才需要（素材是 npm 的 `makehuman-data`）：

```sh
python3 tools/gen-human.py <makehuman-data>/public/data <makehuman-data>/src/json/targets/target-list.json out short02
python3 tools/textures.py <makehuman-data>/public/data out short02
```

`out/body.bin`、`out/*.webp` 複製到這裡，`out/joints.json` 的內容放進 `src/joints.js`。

用到的開源：three.js（MIT）、MediaPipe（Apache-2.0）、MakeHuman 核心素材（CC0）、Archivo Black（OFL）。
