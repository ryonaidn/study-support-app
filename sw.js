/* Service Worker: オフライン対応（機能29）
   方針: アプリ本体（HTML/CSS/JS）はキャッシュ優先、データJSONは
   ネットワーク優先→失敗時キャッシュ（stale-while-revalidate相当）。
   データ更新時は CACHE_VER を上げることで全キャッシュを入れ替える。 */
const CACHE_VER = "ssa-v2.1.0";
const CORE = [
  "./", "./index.html", "./app.js", "./features.js", "./style.css",
  "./data/catalog.json", "./data/expl-index.json", "./data/drills-index.json",
  "./data/ref-index.json", "./data/universities.json", "./data/exam-schedules.json",
  "./data/enh-index.json", "./data/vocab-uni.json", "./img/dokusuica.png",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE_VER).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VER).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.includes("/data/")) {
    // データ: ネットワーク優先、失敗したらキャッシュ
    e.respondWith(fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE_VER).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request)));
  } else {
    // 本体・画像・読み物: キャッシュ優先、裏で更新
    e.respondWith(caches.match(e.request).then((hit) => {
      const net = fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE_VER).then((c) => c.put(e.request, copy));
        return res;
      }).catch(() => hit);
      return hit || net;
    }));
  }
});
