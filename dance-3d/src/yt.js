// YouTube 嵌入播放器：原曲和原版影片都從 YouTube 播，這個網頁不存影片也不存歌。
let api = null;
const load = () => (api ||= new Promise((ok, no) => {
  window.onYouTubeIframeAPIReady = () => ok(window.YT);
  const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { api = null; no(new Error('連不上 YouTube，檢查網路再試')); }; document.head.append(s);
}));
export const ytId = (u) => { const m = String(u).trim().match(/(?:youtu\.be\/|\/shorts\/|\/embed\/|\/live\/|[?&]v=)([\w-]{11})(?![\w-])/) || String(u).trim().match(/^([\w-]{11})$/); return m ? m[1] : null; };
export const igId = (u) => { const m = String(u).trim().match(/instagram\.com\/(?:[\w.]+\/)?(?:reels?|p|tv)\/([\w-]{5,})/); return m ? m[1] : null; };
const WHY = { 2: '這個網址打不開', 5: '播放器出錯，重新整理再試', 100: '影片被移除或設成私人', 101: '這支影片不准放在別的網頁播，換一支', 150: '這支影片不准放在別的網頁播，換一支', 153: '這支影片不准放在別的網頁播，換一支' };
export async function player(box, id, start = 0) {
  const YT = await load(), el = document.createElement('div'); box.append(el);
  return new Promise((ok, no) => {
    const p = new YT.Player(el, {
      width: '100%', height: '100%', videoId: id,
      playerVars: { start: Math.floor(start), playsinline: 1, controls: 0, rel: 0, iv_load_policy: 3, cc_load_policy: 0, disablekb: 1 },
      events: { onReady: () => ok(p), onError: (e) => { const x = new Error(WHY[e.data] || '這支影片播不出來'); no(x); p.oops?.(x); } },
    });
  });
}
