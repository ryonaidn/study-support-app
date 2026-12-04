"use strict";
/* ============ 新機能 v1.6（features.js） ============ */
const F = {};
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const pad2 = (n) => String(n).padStart(2, "0");
const dateStr = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const todayStr = () => dateStr(new Date());
const addDaysStr = (s, n) => { const p = s.split("-").map(Number); const d = new Date(p[0], p[1] - 1, p[2] + n); return dateStr(d); };
const INTERVALS = [1, 3, 7, 14];
const CAUSES = ["知識不足", "計算ミス", "時間不足", "読み間違い"];

/* ---------- 記録ストア ---------- */
const queueGet = () => lsGet("ghReviewQueue.v1", {});
const queueSet = (q) => lsSet("ghReviewQueue.v1", q);
const statsGet = () => lsGet("ghTopicStats.v1", {});
const tagsGet = () => lsGet("ghCauseTags.v1", {});
const reviewLogPush = (ok) => { const l = lsGet("ghReviewLog.v1", []); l.push({ date: todayStr(), ok: !!ok }); lsSet("ghReviewLog.v1", l.slice(-2000)); };
function recordStat(uni, subject, topic, ok) {
  if (!subject) return;
  const st = statsGet();
  const key = `${uni || "両方"}|${subject}|${topic || "その他"}`;
  st[key] = st[key] || { c: 0, t: 0 };
  st[key].t++; if (ok) st[key].c++;
  lsSet("ghTopicStats.v1", st);
}
function queueAddWrong(e) {
  const q = queueGet();
  const key = e.src === "ck" ? `ck:${e.setId}:${e.no}` : `drill:${e.drillId}:${e.idx}`;
  const prev = q[key];
  q[key] = Object.assign({}, e, { key, stage: 0, due: addDaysStr(todayStr(), 1), lastWrong: todayStr(), graduated: false, prevStage: prev ? prev.stage : 0 });
  queueSet(q);
  return key;
}
function queueAdvance(key, ok) {
  const q = queueGet(); const it = q[key]; if (!it) return;
  if (ok) {
    if (it.stage >= INTERVALS.length - 1) { it.graduated = true; it.due = "9999-12-31"; }
    else { it.stage++; it.due = addDaysStr(todayStr(), INTERVALS[it.stage]); }
  } else { it.stage = 0; it.due = addDaysStr(todayStr(), 1); it.lastWrong = todayStr(); }
  queueSet(q);
}
const queueDue = () => Object.values(queueGet()).filter((i) => !i.graduated && i.due <= todayStr());
const queueTodayWrong = (ds) => Object.values(queueGet()).filter((i) => i.lastWrong === ds);
function masteryOf(stage, graduated) { if (graduated || stage >= 2) return 2; return 1; }
const MASTERY_TXT = ["未学習", "学習中", "定着"];
function setTag(key, tag) { const t = tagsGet(); if (tag) t[key] = tag; else delete t[key]; lsSet("ghCauseTags.v1", t); }

/* ---------- 音声（機能10） ---------- */
let curUtter = null;
let speakGen = 0;
let lastSpeakError = null;
function speak(text, lang, onErr) {
  if (!("speechSynthesis" in window)) { alert("このブラウザは音声読み上げに対応していません"); return; }
  const gen = ++speakGen;
  const wasActive = !!(speechSynthesis.speaking || speechSynthesis.pending);
  if (wasActive) speechSynthesis.cancel();
  if (speechSynthesis.resume) speechSynthesis.resume(); // Android Chrome の paused 固着対策
  const start = () => {
    if (gen !== speakGen) return; // 停止または次の発話に上書き済み
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang || "en-US"; u.rate = 1;
    // 音声の固定はローカル音声のときだけにする。未ダウンロード／ネットワーク音声を
    // 固定すると Android で無音になることがあるため、それ以外は lang 指定でエンジンに任せる。
    const vs = speechSynthesis.getVoices().filter((v) => v.lang && String(v.lang).replace("_", "-").indexOf(u.lang.slice(0, 2)) === 0);
    const local = vs.find((v) => v.localService);
    if (local) u.voice = local;
    u.onerror = (e) => { lastSpeakError = (e && e.error) || "unknown"; if (typeof onErr === "function") onErr(lastSpeakError); };
    curUtter = u; speechSynthesis.speak(u);
  };
  // cancel 直後の speak は Android Chrome で発話が落ちることがあるため少し遅らせる
  if (wasActive) setTimeout(start, 60); else start();
}
function speakStop() { speakGen++; if ("speechSynthesis" in window) speechSynthesis.cancel(); }
const speakBtn = (text, lang, label) => `<button type="button" class="speak-btn" data-speak="${esc(text)}" data-lang="${lang || "en-US"}">${label || "🔊 音声"}</button>`;
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-speak]");
  if (b) { e.stopPropagation(); speak(b.dataset.speak, b.dataset.lang); }
});

/* ---------- カード状態（機能5） ---------- */
const cardStateGet = () => lsGet("ghCardState.v1", {});
function cardStateSet(deckId, cardKey, val) {
  const s = cardStateGet(); s[deckId] = s[deckId] || {};
  if (val) s[deckId][cardKey] = val; else delete s[deckId][cardKey];
  lsSet("ghCardState.v1", s);
}
const cardKeyOf = (c) => String(c.en || c.front || "");
function unknownCards() {
  const s = cardStateGet(); const out = [];
  Object.keys(s).forEach((deck) => Object.keys(s[deck] || {}).forEach((k) => { if (s[deck][k] === "unknown") out.push({ deck, key: k }); }));
  return out;
}

/* ---------- 汎用セッションプレイヤー（機能1・20・27・31） ---------- */
let drillCache = {}, keyCache = {}, explMetaBySet = {};
async function getDrill(id) { if (!drillCache[id]) drillCache[id] = await loadJson("data/drills/" + id + ".json"); return drillCache[id]; }
async function getKey(id) { if (!keyCache[id]) keyCache[id] = await loadJson("data/keys/" + id + ".json"); return keyCache[id]; }
async function resolveQItem(desc) {
  if (desc.src === "drill") {
    const meta = (drillsIndex || []).find((d) => d.id === desc.drillId);
    const data = await getDrill(desc.drillId);
    const items = data.items || data.drills || [];
    const it = items[desc.idx]; if (!it) return null;
    return { kind: "q", desc, title: meta ? meta.title : desc.drillId,
      passage: it.passage || "", sentence: it.sentence || "", words: it.words || null,
      qtext: it.question || it.sentence || "", choices: it.choices || null,
      answer: it.answer, explanation: it.explanation || it.reason || "",
      uni: desc.uni, subject: desc.subject, topic: desc.topic };
  }
  const meta = (catalog || []).find((c) => c.id === desc.setId);
  const key = await getKey(desc.setId);
  const a = (key.answers || []).find((x) => String(x.no) === String(desc.no)); if (!a) return null;
  const em = (explIndex || []).find((e) => e.setId === desc.setId);
  return { kind: "q", desc, title: meta ? `${meta.uni} ${meta.examType || ""} ${meta.subject}` : desc.setId,
    qtext: "", inputMode: true, no: desc.no, answer: a.answer, explanation: "",
    uni: desc.uni, subject: desc.subject, topic: desc.topic, explId: em ? em.id : null };
}
let session = null;
async function startSession(descriptors, title) {
  if (!descriptors.length) { alert("対象の問題がありません"); return; }
  gotoTab("review");
  const host = $("#review-play"); host.classList.remove("hidden");
  host.innerHTML = `<div class="card"><h2>${esc(title)}</h2><p class="muted">準備中…</p></div>`;
  const items = [];
  for (const d of descriptors) {
    if (d.kind === "card") { items.push(d); continue; }
    const r = await resolveQItem(d); if (r) items.push(r);
  }
  if (!items.length) { host.innerHTML = `<div class="card"><h2>${esc(title)}</h2><p class="muted">問題を読み込めませんでした。</p></div>`; return; }
  session = { items, idx: 0, title, okCount: 0, done: false };
  saveResumeSession();
  renderSessionItem();
  host.scrollIntoView({ behavior: "smooth" });
}
function saveResumeSession() {
  if (!session || session.done) return;
  const r = lsGet("ghResume.v1", {});
  r.review = { title: session.title, idx: session.idx, items: session.items.map((it) => it.kind === "card" ? it : it.desc) };
  lsSet("ghResume.v1", r);
}
function renderSessionItem() {
  const host = $("#review-play"); if (!session) return;
  const it = session.items[session.idx];
  const head = `<p class="muted">${esc(session.title)} ・ ${session.idx + 1} / ${session.items.length} 問 ・ 正解 ${session.okCount}</p>`;
  if (it.kind === "card") {
    host.innerHTML = `<div class="card"><h2>🃏 カード復習</h2>${head}
      <div class="flashcard" id="ss-fc"><div class="fc-main">${esc(it.front)}</div><div class="fc-sub">（タップで答え）</div></div>
      <div id="ss-card-btns" class="btn-row hidden">
        <button class="big-btn" id="ss-known">覚えた</button><button class="big-btn sub" id="ss-unknown">まだ</button>
      </div>
      <div class="btn-row"><button class="big-btn sub" id="ss-quit">やめる</button></div></div>`;
    let flipped = false;
    $("#ss-fc").addEventListener("click", () => {
      if (flipped) return; flipped = true;
      $("#ss-fc").innerHTML = `<div class="fc-main">${esc(it.front)}</div><div class="fc-sub">${esc(it.back)}</div>`;
      $("#ss-card-btns").classList.remove("hidden");
    });
    const done = (known) => { cardStateSet(it.deck, it.key, known ? "known" : "unknown"); reviewLogPush(known); if (known) session.okCount++; sessionNext(); };
    $("#ss-known").addEventListener("click", () => done(true));
    $("#ss-unknown").addEventListener("click", () => done(false));
    $("#ss-quit").addEventListener("click", endSession);
    return;
  }
  const q = it;
  let body = "";
  if (q.passage) body += `<div class="passage">${esc(q.passage)}</div>`;
  if (q.words) body += `<div class="words">${q.words.map((w) => `<span class="word">${esc(w)}</span>`).join("")}</div>`;
  if (q.inputMode) {
    body += `<div class="q-text"><b>${esc(q.title)}</b> の問題 <b>${esc(q.no)}</b><br>過去問の問題用紙を見ながら、答えを入力してください。</div>
      <div class="ck-cell" style="max-width:140px;margin:8px auto"><span class="no">${esc(q.no)}</span><input id="ss-input" autocomplete="off"></div>`;
  } else {
    body += `<div class="q-text">${esc(q.qtext)}</div>`;
    if (q.choices) body += `<ol class="choices">${q.choices.map((c) => `<li><button data-c="${esc(c)}">${esc(c)}</button></li>`).join("")}</ol>`;
    else body += `<div class="ck-cell" style="max-width:200px;margin:8px auto"><input id="ss-input" autocomplete="off" placeholder="答えを入力"></div>`;
    if (q.subject === "英語" && (q.sentence || q.passage)) body += `<div class="btn-row">${speakBtn(q.sentence || q.passage)}</div>`;
  }
  host.innerHTML = `<div class="card"><h2>🔁 復習</h2>${head}<div class="src">${esc(q.title || "")} ${esc(q.topic || "")}</div>${body}
    <div class="feedback" id="ss-fb"></div><div id="ss-after"></div>
    <div class="btn-row"><button class="big-btn sub" id="ss-quit">やめる</button></div></div>`;
  const judge = (val) => {
    const ok = norm(val) !== "" && norm(val) === norm(q.answer);
    finishQ(ok, q);
  };
  $$("#review-play [data-c]").forEach((b) => b.addEventListener("click", () => judge(b.dataset.c)));
  const inp = $("#ss-input");
  if (inp) { const btn = document.createElement("button"); btn.className = "big-btn"; btn.textContent = "答え合わせ"; btn.addEventListener("click", () => judge(inp.value)); $("#ss-after").appendChild(btn); }
  $("#ss-quit").addEventListener("click", endSession);
}
function finishQ(ok, q) {
  const fb = $("#ss-fb"); if (!fb) return;
  const key = q.desc.src === "ck" ? `ck:${q.desc.setId}:${q.desc.no}` : `drill:${q.desc.drillId}:${q.desc.idx}`;
  const inQueue = !!queueGet()[key];
  if (inQueue) queueAdvance(key, ok);
  else if (!ok) queueAddWrong(q.desc);
  recordStat(q.uni, q.subject, q.topic, ok);
  reviewLogPush(ok);
  if (ok) session.okCount++;
  let extra = "";
  if (q.explId) extra += `<button class="big-btn sub" id="ss-expl">解説で確認</button> `;
  fb.innerHTML = ok ? `<span class="mark-ok">○ 正解！</span> ${esc(q.explanation || "")}` : `<span class="mark-ng">× 正解は「${esc(q.answer)}」</span> ${esc(q.explanation || "")}`;
  const after = $("#ss-after");
  after.innerHTML = "";
  if (!ok) {
    const tagRow = document.createElement("div"); tagRow.className = "wrong-tag-row";
    tagRow.innerHTML = `<span>間違いの原因（任意）：</span>` + CAUSES.map((c) => `<button type="button" class="chip-btn" data-cause="${c}">${c}</button>`).join("");
    after.appendChild(tagRow);
    $$("[data-cause]", tagRow).forEach((b) => b.addEventListener("click", () => { setTag(key, b.dataset.cause); $$("[data-cause]", tagRow).forEach((x) => x.classList.toggle("on", x === b)); drawRadar(); }));
    const sim = similarDrillBtn(q.topic, q.subject);
    if (sim) after.appendChild(sim);
  }
  if (q.explId) { const b = document.createElement("button"); b.className = "big-btn sub"; b.textContent = "解説で確認"; b.addEventListener("click", () => { gotoTab("expl"); openExpl(q.explId, [q.no]); }); after.appendChild(b); }
  const nx = document.createElement("button"); nx.className = "big-btn"; nx.textContent = session.idx + 1 < session.items.length ? "次の問題 →" : "結果を見る";
  nx.addEventListener("click", sessionNext); after.appendChild(nx);
}
function sessionNext() { if (!session) return; session.idx++; if (session.idx >= session.items.length) { endSession(); return; } saveResumeSession(); renderSessionItem(); }
function endSession() {
  const host = $("#review-play"); if (!host) return;
  const r = lsGet("ghResume.v1", {}); delete r.review; lsSet("ghResume.v1", r);
  if (session) {
    host.innerHTML = `<div class="card"><h2>🎉 復習おつかれさま</h2><div class="score-box"><div class="big">${session.okCount} / ${session.items.length} 問 正解・定着</div>
      <p class="muted">間違えた問題は明日また出てきます。正解した問題は間隔が空いて再登場します。</p>
      <button class="big-btn" id="ss-close">閉じる</button></div></div>`;
    session.done = true;
    $("#ss-close").addEventListener("click", () => { host.classList.add("hidden"); host.innerHTML = ""; drawReviewHome(); drawAlert(); drawMorning(); });
  } else host.classList.add("hidden");
  drawBadges();
}
function similarDrillBtn(topic, subject) {
  const map = F.topicDrills || {};
  let target = topic && map[topic] ? map[topic][0] : null;
  if (!target) { const bySubj = { "数学": "math-basic-drills", "英語": "eng-basic-grammar", "化学": "chem-drills", "国語": "jpn-drills" }; target = bySubj[subject] || null; }
  if (!target) return null;
  const b = document.createElement("button"); b.className = "big-btn sub"; b.textContent = "類題に挑戦";
  b.addEventListener("click", () => { gotoTab("study"); openDrill(target); });
  return b;
}

/* ---------- 学習タブ：復習サマリー・定着度（機能1・22） ---------- */
function masterySummary() {
  const q = Object.values(queueGet());
  let m1 = q.length, m2 = q.filter((i) => i.graduated || i.stage >= 2).length;
  const cs = cardStateGet(); let known = 0, unknown = 0;
  Object.values(cs).forEach((deck) => Object.values(deck || {}).forEach((v) => { if (v === "known") known++; else if (v === "unknown") unknown++; }));
  return { queueTotal: q.length, queueMastered: m2, queueLearning: m1 - m2, known, unknown };
}
function drawReviewHome() {
  const due = queueDue();
  const sum = $("#review-summary");
  if (sum) sum.innerHTML = due.length
    ? `<p><b>今日の復習は ${due.length} 件</b>です（期限を過ぎた分も含みます）。</p>`
    : `<p class="muted">今日の復習はありません。チェッカーやドリルで間違えると、ここに自動でたまります。</p>`;
  const ms = $("#mastery-summary");
  if (ms) {
    const s = masterySummary();
    ms.innerHTML = `<p class="muted">定着度：復習キュー <span class="mastery m1">学習中 ${s.queueLearning}</span> <span class="mastery m2">定着 ${s.queueMastered}</span> ／ カード <span class="mastery m1">学習中（まだ） ${s.unknown}</span> <span class="mastery m2">定着（覚えた） ${s.known}</span></p>`;
  }
}
function startDueReview() {
  const due = queueDue().map((i) => ({ src: i.src, setId: i.setId, drillId: i.drillId, idx: i.idx, no: i.no, uni: i.uni, subject: i.subject, topic: i.topic }));
  startSession(due, "今日の復習");
}
function unknownCardDescriptors(limit, includeNew) {
  const s = cardStateGet(); const out = [];
  const decks = Object.keys(s);
  for (const deck of decks) {
    if (out.length >= limit) break;
    const data = deck === "mycards" ? null : drillCache[deck];
    for (const k of Object.keys(s[deck] || {})) {
      if (s[deck][k] !== "unknown" || out.length >= limit) break;
      if (deck === "mycards") {
        const mc = lsGet("ghMyCards.v1", []).find((c) => c.id === k);
        if (mc) out.push({ kind: "card", deck, key: k, front: mc.front, back: mc.back });
      } else if (data && data.cards) {
        const c = data.cards.find((x) => cardKeyOf(x) === k);
        if (c) out.push({ kind: "card", deck, key: k, front: c.en || c.front || "", back: c.ja || c.back || "" });
      }
    }
  }
  if (includeNew && out.length < limit) {
    // まだ状態のない（未学習の）カードも材料にする（ワンタップ5問用）
    for (const deck of ["vocab-cards", "vocab-cards-ippan", "vocab-cards-extra", "chem-cards"]) {
      if (out.length >= limit) break;
      const data = drillCache[deck]; if (!data || !data.cards) continue;
      for (const c of data.cards) {
        if (out.length >= limit) break;
        const k = cardKeyOf(c);
        if ((s[deck] || {})[k]) continue;
        out.push({ kind: "card", deck, key: k, front: c.en || c.front || "", back: c.ja || c.back || "" });
      }
    }
  }
  return out;
}
async function preloadCardDecks() {
  for (const id of ["vocab-cards", "vocab-cards-ippan", "vocab-cards-extra", "chem-cards"]) { try { await getDrill(id); } catch (e) {} }
}

/* ---------- 弱点レーダー＋原因タグ集計（機能2・9） ---------- */
let radarMode = "all";
function drawRadar() {
  const host = $("#radar-view"); if (!host) return;
  const st = statsGet();
  const agg = {};
  Object.keys(st).forEach((k) => {
    const [uni, subject, topic] = k.split("|");
    if (radarMode === "sel" && !(uni === "両方" || uniOn(uni))) return;
    const key = `${subject}|${topic}`;
    agg[key] = agg[key] || { c: 0, t: 0, subject, topic };
    agg[key].c += st[k].c; agg[key].t += st[k].t;
  });
  const rows = Object.values(agg).sort((a, b) => (a.c / a.t) - (b.c / b.t) || b.t - a.t);
  if (!rows.length) { host.innerHTML = `<p class="muted">まだ記録がありません。ドリルやチェッカーで解くと、単元ごとの正答率がここに出ます。</p>`; }
  else host.innerHTML = rows.map((r) => {
    const pct = Math.round((r.c / r.t) * 100);
    const cls = pct < 50 ? "low" : pct < 80 ? "mid" : "high";
    return `<div class="radar-row"><span class="r-name">${esc(r.subject)}：${esc(r.topic)}</span>
      <span class="bar-wrap"><span class="bar-fill ${cls}" style="display:block;width:${pct}%"></span></span>
      <span class="r-num">${pct}%（${r.c}/${r.t}問）</span>
      <button class="chip-btn" data-radar-drill="${esc(r.topic)}" data-radar-subj="${esc(r.subject)}">類題ドリル</button>
      <button class="chip-btn" data-radar-trend="1">頻出まとめ</button></div>`;
  }).join("");
  $$("[data-radar-drill]", host).forEach((b) => b.addEventListener("click", () => { const s = similarDrillBtn(b.dataset.radarDrill, b.dataset.radarSubj); if (s) s.click(); }));
  $$("[data-radar-trend]", host).forEach((b) => b.addEventListener("click", () => gotoTab("trend")));
  const cv = $("#cause-view");
  if (cv) {
    const tags = Object.values(tagsGet());
    if (!tags.length) { cv.innerHTML = `<p class="muted">間違いの原因タグはまだありません（任意で付けられます）。</p>`; return; }
    const cnt = {}; tags.forEach((t) => cnt[t] = (cnt[t] || 0) + 1);
    cv.innerHTML = `<h3 class="group-title">間違いの原因（全${tags.length}件）</h3>` + CAUSES.filter((c) => cnt[c]).map((c) =>
      `<div class="radar-row"><span class="r-name">${esc(c)}</span><span class="bar-wrap"><span class="bar-fill mid" style="display:block;width:${Math.round(cnt[c] / tags.length * 100)}%"></span></span><span class="r-num">${cnt[c]}件（${Math.round(cnt[c] / tags.length * 100)}%）</span></div>`).join("");
  }
}

/* ---------- 忘却アラート・朝のまとめ・昨日の振り返り（機能19・32・33） ---------- */
function drawAlert() {
  const host = $("#alert-view"); if (!host) return;
  const due = queueDue().length;
  const unk = unknownCards().length;
  const total = due + unk;
  host.innerHTML = total
    ? `<p><b>今日忘れかけの ${total} 件</b>があります（復習期限の問題 ${due} 件 ・ 「まだ」のカード ${unk} 件）。</p>
       <div class="btn-row">${due ? `<button class="big-btn" id="alert-review">問題の復習をはじめる</button>` : ""}${unk ? `<button class="big-btn sub" id="alert-cards">カードの復習をはじめる</button>` : ""}</div>`
    : `<p class="muted">今日の復習期限分はありません。この調子！</p>`;
  const r = $("#alert-review"); if (r) r.addEventListener("click", startDueReview);
  const c = $("#alert-cards"); if (c) c.addEventListener("click", async () => { await preloadCardDecks(); startSession(unknownCardDescriptors(10), "カード復習（まだのカード）"); });
}
function streakInfo() {
  const dates = new Set();
  timerLog().forEach((r) => dates.add(r.date));
  Object.values(drillRecord()).forEach((r) => { if (r && r.date) dates.add(r.date); });
  try { JSON.parse(localStorage.getItem("ghCkHistory.v1") || "[]").forEach((h) => dates.add(h.date)); } catch (e) {}
  lsGet("ghReviewLog.v1", []).forEach((r) => dates.add(r.date));
  let streak = 0; let cur = todayStr();
  if (!dates.has(cur)) cur = addDaysStr(cur, -1);
  while (dates.has(cur)) { streak++; cur = addDaysStr(cur, -1); }
  let longest = 0, run = 0; const sorted = [...dates].sort();
  let prev = null;
  sorted.forEach((d) => { run = (prev && addDaysStr(prev, 1) === d) ? run + 1 : 1; longest = Math.max(longest, run); prev = d; });
  return { streak, longest, totalDays: dates.size, dates };
}
function drawMorning() {
  const mv = $("#morning-view"), yv = $("#yesterday-view");
  if (!mv) return;
  const shown = lsGet("ghMorning.v1", {});
  const collapsed = shown.date === todayStr() && shown.closed;
  const st = streakInfo();
  const due = queueDue().length;
  let top = [];
  if (schedulesData) schedulesData.universities.forEach((u) => {
    if (!uniOn(u.name)) return;
    u.rounds.forEach((r) => { const k = roundKey(r); if (k) top.push({ uni: u.name, name: r.name, days: k.days, label: k.label }); });
  });
  top.sort((a, b) => a.days - b.days); top = top.slice(0, 3);
  if (collapsed) {
    mv.innerHTML = `<p class="muted">今日の締切 ${top.length ? esc(top[0].uni + " " + top[0].name + "（" + top[0].label + " あと" + top[0].days + "日）") : "なし"} ・ 復習 ${due} 件 ・ 連続 ${st.streak} 日</p>
      <button class="big-btn sub" id="morning-open">朝のまとめを開く</button>`;
    $("#morning-open").addEventListener("click", () => { lsSet("ghMorning.v1", { date: todayStr(), closed: false }); drawMorning(); });
  } else {
    mv.innerHTML = `<p><b>今日の締切・試験</b>：${top.length ? top.map((t) => `${esc(t.uni)} ${esc(t.name)}（${t.label} あと${t.days}日）`).join(" ／ ") : "直近の予定はありません"}</p>
      <p><b>今日の復習</b>：${due} 件 ／ <b>連続記録</b>：${st.streak} 日（最長 ${st.longest} 日）</p>
      <div id="morning-plan"></div>`;
    const mp = $("#morning-plan"); if (mp) mp.innerHTML = planTodayHtml();
  }
  if (yv) {
    const y = addDaysStr(todayStr(), -1);
    const mins = timerLog().filter((r) => r.date === y).reduce((a, r) => a + r.min, 0);
    let ck = []; try { ck = JSON.parse(localStorage.getItem("ghCkHistory.v1") || "[]").filter((h) => h.date === y); } catch (e) {}
    const avg = ck.length ? Math.round(ck.reduce((a, h) => a + h.pct, 0) / ck.length) : null;
    const dr = Object.values(drillRecord()).filter((r) => r && r.date === y).length;
    yv.innerHTML = `<p class="muted">昨日の振り返り：勉強 ${mins} 分 ・ チェッカー ${ck.length} セット${avg != null ? `（平均 ${avg}%）` : ""} ・ ドリル ${dr} 件。この調子で今日の計画へ進もう。</p>`;
  }
}
function drawStreak() {
  const host = $("#streak-view"); if (!host) return;
  const st = streakInfo();
  host.innerHTML = `<p><b>現在の連続記録：${st.streak} 日</b>（最長 ${st.longest} 日 ・ 勉強した日は合計 ${st.totalDays} 日）</p>
    <p class="muted">タイマー記録・ドリル記録・チェッカー・復習のどれかがあった日を「勉強した日」として数えています。</p>`;
}

/* ---------- 逆算プラン（機能13） ---------- */
function weakTopics(limit) {
  const st = statsGet(); const agg = {};
  Object.keys(st).forEach((k) => { const [, subject, topic] = k.split("|"); const key = `${subject}|${topic}`; agg[key] = agg[key] || { c: 0, t: 0, subject, topic }; agg[key].c += st[k].c; agg[key].t += st[k].t; });
  return Object.values(agg).filter((r) => r.t >= 2).sort((a, b) => (a.c / a.t) - (b.c / b.t)).slice(0, limit || 5);
}
function planData() {
  if (!schedulesData) return null;
  let nearest = null;
  schedulesData.universities.forEach((u) => {
    if (!uniOn(u.name)) return;
    u.rounds.forEach((r) => (r.exams || []).forEach((e) => { const d = daysToStr(e); if (d >= 0 && (!nearest || d < nearest.days)) nearest = { uni: u.name, round: r.name, date: e, days: d }; }));
  });
  if (!nearest) return null;
  const weak = weakTopics(5);
  const rotation = ["数学", "英語", "化学", "数学", "英語", "化学", "国語"];
  const days = [];
  for (let i = 0; i < Math.min(7, nearest.days + 1); i++) {
    const ds = addDaysStr(todayStr(), i);
    const subj = rotation[i % rotation.length];
    const w = weak[i % Math.max(1, weak.length)];
    days.push({ date: ds, subject: subj, weakTopic: weak.length ? w : null, exam: i === nearest.days });
  }
  return { nearest, weak, days };
}
function planTodayHtml() {
  const p = planData(); if (!p) return `<p class="muted">計画を作るには、大学の日程データと大学の選択が必要です。</p>`;
  const t = p.days[0];
  return `<p><b>今日の計画</b>（${esc(p.nearest.uni)} ${esc(p.nearest.round)}まで あと${p.nearest.days}日）</p>
    <ol class="today"><li>${esc(t.subject)}を中心に進める${t.weakTopic ? `（弱点：${esc(t.weakTopic.subject)}「${esc(t.weakTopic.topic)}」正答率 ${Math.round(t.weakTopic.c / t.weakTopic.t * 100)}%）` : ""}</li>
    <li>過去問を1セット（${esc(p.nearest.uni)}）</li><li>今日の復習 ${queueDue().length} 件を片付ける</li></ol>`;
}
function drawPlan() {
  const host = $("#plan-view"); if (!host) return;
  const p = planData();
  if (!p) { host.innerHTML = `<p class="muted">表示できる日程がありません。「大学を選ぶ」でチェックしてください。</p>`; return; }
  host.innerHTML = `<p>一番近い試験：<b>${esc(p.nearest.uni)} ${esc(p.nearest.round)}（${fmtDate(p.nearest.date)}）まで あと ${p.nearest.days} 日</b></p>
    ${p.weak.length ? `<p class="muted">弱い単元：${p.weak.map((w) => `${esc(w.subject)}「${esc(w.topic)}」${Math.round(w.c / w.t * 100)}%`).join(" ／ ")}</p>` : `<p class="muted">弱点データはまだ少ないので、科目ローテーション中心の計画です。</p>`}
    ${p.days.map((d) => `<div class="plan-day"><span class="pd-date">${fmtDate(d.date)}${d.exam ? " 🎯試験日" : ""}</span> ${esc(d.subject)}中心 ${d.weakTopic ? `＋ 弱点「${esc(d.weakTopic.topic)}」` : ""} ＋ 過去問1セット</div>`).join("")}`;
}

/* ---------- 出願チェックリスト（機能6・50） ---------- */
const CHECK_ITEMS = ["出願期間を確認した", "必要書類をそろえた", "写真を用意した", "出願した", "受験票を確認した"];
function drawChecklist() {
  const host = $("#app-checklist"); if (!host || !schedulesData) return;
  const state = lsGet("ghAppChecklist.v1", {});
  const groups = [];
  schedulesData.universities.forEach((u) => {
    if (!uniOn(u.name)) return;
    u.rounds.forEach((r) => {
      const k = roundKey(r); if (!k && !r.enroll) return;
      groups.push({ uni: u.name, r });
    });
  });
  if (!groups.length) { host.innerHTML = `<p class="muted">表示できる日程がありません。</p>`; return; }
  host.innerHTML = groups.slice(0, 12).map((g, gi) => {
    const r = g.r;
    const items = CHECK_ITEMS.map((label, i) => ({ label, key: `${g.uni}|${r.name}|${i}`, sub: i === 3 && r.appEnd ? `締切 ${fmtDate(r.appEnd)}` : i === 4 && r.exams && r.exams.length ? `試験 ${fmtDate(r.exams[0])}` : "" }));
    if (r.enroll) items.push({ label: "入学手続きをする", key: `${g.uni}|${r.name}|enroll`, sub: `期限 ${fmtDate(r.enroll)}` });
    return `<div class="item"><span class="term">${esc(g.uni)} ${esc(r.name)}</span>` + items.map((it) =>
      `<label class="check-row"><input type="checkbox" data-ck="${esc(it.key)}"${state[it.key] ? " checked" : ""}><span>${esc(it.label)}${it.sub ? ` <span class="deadline">${esc(it.sub)}</span>` : ""}</span></label>`).join("") + "</div>";
  }).join("");
  $$("[data-ck]", host).forEach((cb) => cb.addEventListener("change", () => { const s = lsGet("ghAppChecklist.v1", {}); s[cb.dataset.ck] = cb.checked; lsSet("ghAppChecklist.v1", s); }));
}

/* ---------- 併願カレンダー（機能7・50） ---------- */
let calCursor = null;
function calEvents() {
  const map = {};
  if (!schedulesData) return map;
  const push = (date, ev) => { if (!date) return; (map[date] = map[date] || []).push(ev); };
  schedulesData.universities.forEach((u) => {
    if (!uniOn(u.name)) return;
    u.rounds.forEach((r) => {
      push(r.appStart, { cls: "start", label: `${u.name} ${r.name} 出願開始` });
      push(r.appEnd, { cls: "due", label: `${u.name} ${r.name} 締切` });
      (r.exams || []).forEach((e) => push(e, { cls: "exam", label: `${u.name} ${r.name} 試験`, uni: u.name }));
      push(r.result, { cls: "result", label: `${u.name} ${r.name} 発表` });
      push(r.enroll, { cls: "result", label: `${u.name} ${r.name} 手続き期限` });
    });
  });
  return map;
}
function drawCalendar() {
  const host = $("#calendar-view"); if (!host) return;
  if (!calCursor) {
    const evs0 = calEvents(); const now = new Date();
    const future = Object.keys(evs0).filter((d) => daysToStr(d) >= 0).sort();
    if (future.length) { const p = future[0].split("-").map(Number); calCursor = { y: p[0], m: p[1] - 1 }; }
    else calCursor = { y: now.getFullYear(), m: now.getMonth() };
  }
  const { y, m } = calCursor;
  $("#cal-title").textContent = `${y}年 ${m + 1}月`;
  const evs = calEvents();
  const first = new Date(y, m, 1); const startDay = first.getDay();
  const lastDate = new Date(y, m + 1, 0).getDate();
  let cells = "";
  for (let i = 0; i < startDay; i++) cells += "<td></td>";
  for (let d = 1; d <= lastDate; d++) {
    const ds = `${y}-${pad2(m + 1)}-${pad2(d)}`;
    const list = evs[ds] || [];
    const examUnis = new Set(list.filter((e) => e.cls === "exam").map((e) => e.uni));
    const overlap = examUnis.size >= 2;
    cells += `<td class="${overlap ? "overlap" : ""}"><div class="dnum">${d}</div>${overlap ? `<div class="overlap-badge">⚠ 試験が重なり</div>` : ""}${list.map((e) => `<div class="ev ${e.cls}">${esc(e.label)}</div>`).join("")}</td>`;
    if ((startDay + d) % 7 === 0) cells += "</tr><tr>";
  }
  host.innerHTML = `<table class="cal"><tr><th>日</th><th>月</th><th>火</th><th>水</th><th>木</th><th>金</th><th>土</th></tr><tr>${cells}</tr></table>`;
}

/* ---------- 受験料シミュレーター（機能15） ---------- */
function feeFor(uni, roundName) {
  const f = (F.fees || {})[uni]; if (!f) return null;
  const items = f.items || [];
  const hit = items.find((i) => roundName && (i.label.includes(roundName) || roundName.includes(i.label.replace(/（.*?）/g, ""))));
  if (hit) return hit.fee;
  if (items.length === 1) return items[0].fee;
  const gen = items.find((i) => /一般/.test(i.label));
  return gen ? gen.fee : null;
}
function drawFees() {
  const host = $("#fees-view"); if (!host || !schedulesData) return;
  const checked = lsGet("ghFeePlan.v1", {});
  let total = 0, unknown = 0; const rows = [];
  schedulesData.universities.forEach((u) => {
    if (!uniOn(u.name)) return;
    u.rounds.forEach((r) => {
      const key = `${u.name}|${r.name}`;
      const fee = feeFor(u.name, r.name);
      const on = !!checked[key];
      if (on) { if (fee != null) total += fee; else unknown++; }
      rows.push({ key, uni: u.name, name: r.name, fee, on, exams: r.exams });
    });
  });
  if (!rows.length) { host.innerHTML = `<p class="muted">表示できる日程がありません。</p>`; return; }
  host.innerHTML = rows.map((r) => `<label class="check-row"><input type="checkbox" data-fee="${esc(r.key)}"${r.on ? " checked" : ""}>
    <span>${esc(r.uni)} ${esc(r.name)}${r.exams && r.exams.length ? `（試験 ${fmtDate(r.exams[0])}）` : ""} … <b>${r.fee != null ? r.fee.toLocaleString() + "円" : "未確認"}</b></span></label>`).join("")
    + `<p>合計：<span class="fee-total">${total.toLocaleString()} 円</span>${unknown ? ` <span class="muted">（＋未確認 ${unknown} 件：公式で検定料を確認してください）</span>` : ""}</p>
       <p class="muted">検定料は各大学の公式情報（2027年度入試要項等）で確認した分だけを表示しています。併願割引等で実際の金額と異なる場合があります。</p>`;
  $$("[data-fee]", host).forEach((cb) => cb.addEventListener("change", () => { const s = lsGet("ghFeePlan.v1", {}); s[cb.dataset.fee] = cb.checked; lsSet("ghFeePlan.v1", s); drawFees(); }));
}

/* ---------- 目標点プランナー（機能4・12） ---------- */
function drawPlanner() {
  const host = $("#planner-view"); if (!host || !catalog || !pointsData) return;
  const goals = lsGet("ghGoalPlan.v1", {});
  const unis = ALL_UNIS.filter(uniOn);
  if (!unis.length) { host.innerHTML = NO_UNI_MSG; return; }
  host.innerHTML = unis.map((uni) => {
    const bySubj = {};
    catalog.filter((c) => c.uni === uni && c.pointsKey).sort((a, b) => String(b.examDate || b.year).localeCompare(String(a.examDate || a.year))).forEach((c) => {
      if (!bySubj[c.subject] && pointsData[c.pointsKey]) bySubj[c.subject] = pointsData[c.pointsKey].total;
    });
    const subs = Object.keys(bySubj);
    if (!subs.length) return `<div class="item"><span class="term">${esc(uni)}</span><div class="muted">配点データがないため、プランナーは使えません。</div></div>`;
    const full = subs.reduce((a, s) => a + bySubj[s], 0);
    const goal = goals[uni];
    const pd = (F.passData || {})[uni];
    let dist = "";
    if (goal) dist = `<div>${subs.map((s) => `${esc(s)}：<b>${Math.round(goal * bySubj[s] / full)}点</b>／${bySubj[s]}点`).join(" ・ ")}</div>`;
    return `<div class="item"><span class="term">${esc(uni)}</span>
      <div class="muted">満点 ${full} 点（${subs.map((s) => `${esc(s)} ${bySubj[s]}点`).join(" ・ ")}）</div>
      ${pd && pd.minScore ? `<div class="muted">参考（公式）：${esc(pd.year || "")} 合格最低点 ${esc(pd.minScore)}${pd.minScoreNote ? "（" + esc(pd.minScoreNote) + "）" : ""} 出典：大学公式</div>` : ""}
      <div class="btn-row"><input type="number" min="0" max="${full}" value="${goal || ""}" placeholder="目標の合計点" data-goal="${esc(uni)}" style="font-family:inherit;font-size:1rem;padding:6px 10px;border:2px solid var(--line);border-radius:10px;width:150px"><span class="muted">点を目標にする</span></div>${dist}</div>`;
  }).join("");
  $$("[data-goal]", host).forEach((inp) => inp.addEventListener("change", () => { const g = lsGet("ghGoalPlan.v1", {}); const v = parseInt(inp.value, 10); if (v > 0) g[inp.dataset.goal] = v; else delete g[inp.dataset.goal]; lsSet("ghGoalPlan.v1", g); drawPlanner(); }));
}

/* ---------- 横断検索（機能8） ---------- */
let searchIndex = null;
async function doSearch() {
  const q = $("#search-q").value.trim();
  const status = $("#search-status"), host = $("#search-results");
  if (!q) { status.textContent = "キーワードを入力してください。"; return; }
  if (!searchIndex) { status.textContent = "検索データを読み込み中…（初回のみ少し時間がかかります）"; searchIndex = await loadJson("data/search-index.json"); }
  const terms = q.split(/[\s　]+/).filter(Boolean).map((t) => t.toLowerCase());
  const hits = [];
  for (const e of searchIndex) {
    const hay = (e.text + " " + (e.label || "")).toLowerCase();
    if (terms.every((t) => hay.includes(t))) hits.push(e);
    if (hits.length >= 60) break;
  }
  status.textContent = hits.length ? `${hits.length} 件見つかりました（最大60件まで表示）` : "見つかりませんでした。";
  host.innerHTML = hits.map((e, i) => {
    const pos = Math.max(0, e.text.toLowerCase().indexOf(terms[0]) - 40);
    let snip = esc(e.text.slice(pos, pos + 140));
    terms.forEach((t) => { snip = snip.replace(new RegExp(esc(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `<mark>${m}</mark>`); });
    const kind = e.t === "expl" ? "解説" : e.t === "drill" ? "ドリル" : e.freq ? "頻出まとめ" : "参考資料";
    return `<div class="search-hit"><span class="src">${kind} ・ ${esc(e.label || "")}${e.no ? " ・ " + esc(e.no) : ""}</span>
      <div class="snip">${snip}…</div><button class="chip-btn" data-hit="${i}">開く</button></div>`;
  }).join("");
  $$("[data-hit]", host).forEach((b) => b.addEventListener("click", () => {
    const e = hits[+b.dataset.hit];
    if (e.t === "expl") { gotoTab("expl"); openExpl(e.id, [e.no]); }
    else if (e.t === "drill") { gotoTab("study"); openDrill(e.id); }
    else if (e.freq) { gotoTab("trend"); openRef(e.id, "#trend-view"); }
    else { gotoTab("print"); openRef(e.id, "#ref-view"); }
  }));
}

/* ---------- 頻出まとめクイズ（機能18） ---------- */
let fqState = null;
async function startFreqQuiz() {
  const subj = $("#fq-subject").value;
  const refs = (refIndex || []).filter((r) => r.freq && (!r.uni || uniOn(r.uni)));
  const subjOf = (r) => r.id.includes("math") ? "数学" : r.id.includes("eng") ? "英語" : r.id.includes("chem") ? "化学" : r.id.includes("phys") ? "物理" : r.id.includes("bio") ? "生物" : "";
  const pool = [];
  for (const r of refs) {
    if (subj && subjOf(r) !== subj) continue;
    const data = await loadJson("data/ref/" + r.id + ".json");
    data.sections.forEach((s) => s.items.forEach((it) => pool.push({ title: r.title, heading: s.heading, term: it.term, body: it.body })));
  }
  if (!pool.length) { $("#fq-play").innerHTML = `<p class="muted">対象の頻出まとめがありません。</p>`; return; }
  pool.sort(() => Math.random() - 0.5);
  fqState = { pool: pool.slice(0, 10), idx: 0, known: 0 };
  renderFqItem();
}
function renderFqItem() {
  const host = $("#fq-play"); const it = fqState.pool[fqState.idx];
  host.innerHTML = `<div class="q"><span class="q-no">${fqState.idx + 1} / ${fqState.pool.length}</span> <span class="src">${esc(it.title)} ・ ${esc(it.heading)}</span>
    <div class="q-text">${esc(it.body)}</div>
    <p class="muted">↑ この説明に当てはまる用語・要点は何でしょう？</p>
    <div id="fq-ans"></div>
    <div class="btn-row"><button class="big-btn" id="fq-reveal">答えを見る</button></div></div>`;
  $("#fq-reveal").addEventListener("click", () => {
    $("#fq-ans").innerHTML = `<div class="ans-body" style="background:#f4f8ff;border-radius:12px;padding:8px 12px"><b>${esc(it.term)}</b></div>
      <div class="btn-row"><button class="big-btn" id="fq-known">覚えてた</button><button class="big-btn sub" id="fq-unknown">まだ</button></div>`;
    $("#fq-known").addEventListener("click", () => { fqState.known++; fqNext(); });
    $("#fq-unknown").addEventListener("click", fqNext);
  });
}
function fqNext() { fqState.idx++; if (fqState.idx >= fqState.pool.length) { $("#fq-play").innerHTML = `<div class="score-box"><div class="big">${fqState.known} / ${fqState.pool.length} 問 覚えてた</div><p class="muted">「まだ」の項目は傾向タブの頻出まとめで確認しよう。</p></div>`; return; } renderFqItem(); }

/* ---------- ディクテーション（機能25） ---------- */
let dictPool = null, dictCur = null;
async function initDictation() {
  const host = $("#dict-view"); if (!host) return;
  host.innerHTML = `<div class="btn-row"><button class="big-btn" id="dict-next">問題を出す</button></div><div id="dict-body"></div>`;
  $("#dict-next").addEventListener("click", nextDictation);
}
async function nextDictation() {
  if (!dictPool) {
    const pool = [];
    try { const d = await getDrill("cloze-drills-oit"); (d.drills || []).forEach((x) => { if (x.answer && x.answer.split(" ").length >= 4 && x.answer.split(" ").length <= 16) pool.push(x.answer); }); } catch (e) {}
    try { const v = await getDrill("vocab-cards"); (v.cards || []).forEach((c) => { if (c.example) { const en = c.example.split("（")[0].trim(); if (en.split(" ").length >= 4) pool.push(en); } }); } catch (e) {}
    dictPool = pool;
  }
  if (!dictPool.length) { $("#dict-body").innerHTML = `<p class="muted">文のデータを読み込めませんでした。</p>`; return; }
  dictCur = dictPool[Math.floor(Math.random() * dictPool.length)];
  $("#dict-body").innerHTML = `<div class="btn-row"><button class="big-btn" id="dict-play">🔊 読み上げを聞く</button><span class="muted">何度聞いてもOK</span></div>
    <input class="dict-input" id="dict-input" placeholder="聞き取った英文を入力" autocomplete="off">
    <div class="btn-row"><button class="big-btn" id="dict-check">照合する</button></div><div class="feedback" id="dict-fb"></div>`;
  $("#dict-play").addEventListener("click", () => speak(dictCur, "en-US"));
  $("#dict-check").addEventListener("click", () => {
    const normT = (s) => s.toLowerCase().replace(/[.,!?;:"'’]/g, "").replace(/\s+/g, " ").trim();
    const ok = normT($("#dict-input").value) === normT(dictCur);
    $("#dict-fb").innerHTML = ok ? `<span class="mark-ok">○ 正解！</span>` : `<span class="mark-ng">× 正解は「${esc(dictCur)}」</span>`;
    recordStat("両方", "英語", "ディクテーション", ok);
    if (!ok) queueAddWrong({ src: "drill", drillId: "cloze-drills-oit", idx: 0, uni: "両方", subject: "英語", topic: "ディクテーション" });
  });
}

/* ---------- 聞き流し（機能28） ---------- */
let listenTimer = null, listenItems = [], listenIdx = 0, listenPlaying = false;
async function buildListenItems(src) {
  const items = [];
  if (src === "vocab") {
    for (const id of ["vocab-cards", "vocab-cards-ippan", "vocab-cards-extra"]) {
      try { const d = await getDrill(id); (d.cards || []).forEach((c) => items.push({ main: c.en, sub: c.ja, mainLang: "en-US", subLang: "ja-JP" })); } catch (e) {}
    }
  } else if (src === "idioms") {
    const d = await loadJson("data/ref/ref-jpn-idioms.json");
    d.sections.forEach((s) => s.items.forEach((it) => items.push({ main: it.term, sub: it.body, mainLang: "ja-JP", subLang: "ja-JP" })));
  } else {
    const refs = (refIndex || []).filter((r) => r.freq && (!r.uni || uniOn(r.uni)));
    for (const r of refs.slice(0, 6)) { const d = await loadJson("data/ref/" + r.id + ".json"); d.sections.forEach((s) => s.items.forEach((it) => items.push({ main: it.term, sub: it.body, mainLang: "ja-JP", subLang: "ja-JP" }))); }
  }
  return items;
}
let listenKeepAlive = null;
function listenSpeak(text, lang) {
  speak(text, lang, (err) => {
    // 日本語音声そのものが端末で使えない場合は、無音のまま進めず理由を表示して止める
    if (err === "language-unavailable" || err === "voice-unavailable") {
      stopListen();
      const n = $("#listen-now");
      if (n) n.textContent = "⚠ この端末では日本語の音声読み上げが使えないようです。端末の設定（テキスト読み上げ／音声合成）に日本語音声があるか確認してみてください。";
    }
  });
}
function listenStep() {
  if (!listenPlaying || listenIdx >= listenItems.length) { stopListen(); return; }
  if (!listenKeepAlive) listenKeepAlive = setInterval(() => { if (listenPlaying && "speechSynthesis" in window && speechSynthesis.resume) speechSynthesis.resume(); }, 10000); // 長時間再生で固まる Android Chrome 対策
  const it = listenItems[listenIdx];
  $("#listen-now").textContent = `${listenIdx + 1} / ${listenItems.length}：${it.main}`;
  listenSpeak(it.main, it.mainLang);
  // 意味（sub）までの待ちは「見出しの読み上げ時間」だけで見積もる（sub 自身の長さを含めない）
  const est = Math.min(7000, Math.max(1500, it.main.length * 175));
  listenTimer = setTimeout(() => {
    if (!listenPlaying) return;
    if (it.sub) listenSpeak(it.sub, it.subLang);
    listenTimer = setTimeout(() => { listenIdx++; listenStep(); }, Math.min(9000, Math.max(1300, (it.sub || "").length * 85)));
  }, est);
}
function stopListen() { listenPlaying = false; if (listenTimer) clearTimeout(listenTimer); if (listenKeepAlive) { clearInterval(listenKeepAlive); listenKeepAlive = null; } speakStop(); const n = $("#listen-now"); if (n && !listenPlaying) n.textContent = n.textContent || ""; }

/* ---------- シャドーイング（機能43） ---------- */
let shadowTimer = null, shadowPlaying = false;
async function startShadowing() {
  stopShadowing();
  const host = $("#shadow-view");
  let sents = [];
  try { const d = await getDrill("reading-drills-oit"); const p = (d.drills || []).find((x) => x.passage); if (p) sents = p.passage.split(/(?<=[.!?])\s+/).filter((s) => s.length > 10); } catch (e) {}
  if (!sents.length) { host.innerHTML = `<p class="muted">長文データを読み込めませんでした。</p>`; return; }
  shadowPlaying = true; let i = 0;
  const step = () => {
    if (!shadowPlaying || i >= sents.length) { host.innerHTML = `<p class="muted">シャドーイング終了。おつかれさま！</p>`; shadowPlaying = false; return; }
    host.innerHTML = sents.map((s, j) => `<p style="${j === i ? "font-weight:700;background:#fff8ec;border-radius:8px;padding:4px 8px" : "color:var(--muted)"}">${esc(s)}</p>`).join("");
    speak(sents[i], "en-US");
    const wait = Math.max(2600, sents[i].split(" ").length * 620);
    i++; shadowTimer = setTimeout(step, wait);
  };
  step();
}
function stopShadowing() { shadowPlaying = false; if (shadowTimer) clearTimeout(shadowTimer); speakStop(); }

/* ---------- 計算ドリル自動生成（機能42） ---------- */
const CALC_KINDS = {
  "数学": ["二次方程式（整数解）", "因数分解", "等差数列の和", "ベクトルの内積", "対数計算"],
  "化学": ["物質量（質量→mol）", "質量パーセント濃度", "モル濃度", "pH（強酸）", "中和滴定"],
};
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function calcGen(subject, kind) {
  // 生成と同時に正答を計算する（=全問検算済み）方式
  if (kind === "二次方程式（整数解）") { const r1 = rnd(-9, 9), r2 = rnd(-9, 9); const b = -(r1 + r2), c = r1 * r2; return { q: `x² ${b >= 0 ? "+" : "−"} ${Math.abs(b)}x ${c >= 0 ? "+" : "−"} ${Math.abs(c)} = 0 の解は？`, a: `x = ${Math.min(r1, r2)}, ${Math.max(r1, r2)}`, topic: "二次方程式" }; }
  if (kind === "因数分解") { const a = rnd(2, 9), b = rnd(2, 9); return { q: `x² + ${a + b}x + ${a * b} を因数分解すると？`, a: `(x + ${a})(x + ${b})`, topic: "因数分解" }; }
  if (kind === "等差数列の和") { const a1 = rnd(1, 20), d = rnd(2, 9), n = pick([10, 12, 15, 20]); const s = n * (2 * a1 + (n - 1) * d) / 2; return { q: `初項 ${a1}、公差 ${d} の等差数列の初項から第 ${n} 項までの和は？`, a: String(s), topic: "数列" }; }
  if (kind === "ベクトルの内積") { const a = [rnd(-4, 5), rnd(-4, 5)], b = [rnd(-4, 5), rnd(-4, 5)]; return { q: `a=(${a[0]}, ${a[1]})、b=(${b[0]}, ${b[1]}) のとき内積 a・b は？`, a: String(a[0] * b[0] + a[1] * b[1]), topic: "ベクトル" }; }
  if (kind === "対数計算") { const base = pick([2, 3, 5, 10]), k = rnd(2, 4); return { q: `log${base === 10 ? "" : "_" + base} ${Math.pow(base, k)} の値は？（底は${base}）`, a: String(k), topic: "指数・対数" }; }
  if (kind === "物質量（質量→mol）") { const mols = { "水 H₂O（モル質量18）": 18, "二酸化炭素 CO₂（モル質量44）": 44, "水酸化ナトリウム NaOH（モル質量40）": 40, "塩化ナトリウム NaCl（モル質量58.5）": 58.5 }; const name = pick(Object.keys(mols)); const mol = pick([0.25, 0.5, 1.5, 2, 2.5, 3]); return { q: `${name} が ${mols[name] * mol} g ある。物質量は何 mol か？`, a: mol + " mol", topic: "物質量" }; }
  if (kind === "質量パーセント濃度") { const solute = pick([10, 20, 25, 40, 50]), water = pick([90, 80, 75, 160, 150]); const pct = solute / (solute + water) * 100; return { q: `溶質 ${solute} g を水 ${water} g に溶かした水溶液の質量パーセント濃度は？`, a: pct + " %", topic: "濃度" }; }
  if (kind === "モル濃度") { const mol = pick([0.1, 0.2, 0.25, 0.5, 1]), L = pick([0.5, 1, 2]); return { q: `${mol} mol の溶質を水に溶かして ${L} L にした水溶液のモル濃度は？`, a: (mol / L) + " mol/L", topic: "濃度" }; }
  if (kind === "pH（強酸）") { const k = rnd(1, 5); return { q: `水素イオン濃度が 1.0×10^-${k} mol/L の強酸性水溶液の pH は？`, a: String(k), topic: "酸と塩基" }; }
  if (kind === "中和滴定") { const c1 = pick([0.1, 0.2]), v1 = pick([10, 20, 25]), c2 = pick([0.1, 0.25, 0.5]); const v2 = c1 * v1 / c2; return { q: `${c1} mol/L の塩酸 ${v1} mL を中和するのに ${c2} mol/L の水酸化ナトリウム水溶液は何 mL 必要か？`, a: v2 + " mL", topic: "酸と塩基" }; }
  return null;
}
function drawCalc() {
  const subject = $("#calc-subject").value, kind = $("#calc-kind").value;
  const g = calcGen(subject, kind); if (!g) return;
  const host = $("#calc-view");
  host.innerHTML = `<div class="q"><span class="q-no">${esc(kind)}</span><div class="q-text">${esc(g.q)}</div>
    <div class="btn-row"><button class="big-btn sub" id="calc-show">答えを見る</button><button class="big-btn" id="calc-next">次の問題</button></div>
    <div class="feedback" id="calc-fb"></div></div>`;
  $("#calc-show").addEventListener("click", () => { $("#calc-fb").innerHTML = `<b>答え：${esc(g.a)}</b>　自分で計算した答えと比べてみよう。`; recordStat("両方", subject, g.topic, true); });
  $("#calc-next").addEventListener("click", drawCalc);
}

/* ---------- マイカード（機能21） ---------- */
function drawMyCards() {
  const host = $("#mycard-list"); if (!host) return;
  const cards = lsGet("ghMyCards.v1", []);
  const st = (cardStateGet()["mycards"] || {});
  if (!cards.length) { host.innerHTML = `<p class="muted">まだカードがありません。下のフォームから追加できます。</p>`; return; }
  host.innerHTML = cards.map((c) => `<div class="mycard-row"><span><b>${esc(c.front)}</b> → ${esc(c.back)}</span>
    <span class="mastery ${st[c.id] === "known" ? "m2" : st[c.id] === "unknown" ? "m1" : "m0"}">${st[c.id] === "known" ? "定着" : st[c.id] === "unknown" ? "学習中" : "未学習"}</span>
    <button class="chip-btn" data-mydel="${esc(c.id)}">削除</button></div>`).join("");
  $$("[data-mydel]", host).forEach((b) => b.addEventListener("click", () => { lsSet("ghMyCards.v1", lsGet("ghMyCards.v1", []).filter((c) => c.id !== b.dataset.mydel)); drawMyCards(); }));
}
function studyMyCards(reviewFirst) {
  const cards = lsGet("ghMyCards.v1", []);
  if (!cards.length) { alert("マイカードがまだありません"); return; }
  const st = cardStateGet()["mycards"] || {};
  const sorted = cards.slice().sort((a, b) => ((st[a.id] === "unknown" ? 0 : st[a.id] ? 2 : 1) - (st[b.id] === "unknown" ? 0 : st[b.id] ? 2 : 1)));
  startSession(sorted.map((c) => ({ kind: "card", deck: "mycards", key: c.id, front: c.front, back: c.back })), "マイカード学習");
}

/* ---------- ブックマーク（機能17） ---------- */
const bmGet = () => lsGet("ghBookmarks.v1", { sets: [], drills: [] });
function bmToggle(kind, id) { const b = bmGet(); const arr = b[kind]; const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1); else arr.push(id); lsSet("ghBookmarks.v1", b); drawBookmarks(); }
function drawBookmarks() {
  const host = $("#bookmark-list"); if (!host) return;
  const b = bmGet();
  if (!b.sets.length && !b.drills.length) { host.innerHTML = `<p class="muted">ブックマークはまだありません。チェッカーのセットやドリルの「🔖 あとで解く」で追加できます。</p>`; return; }
  host.innerHTML =
    b.sets.map((id) => { const m = (catalog || []).find((c) => c.id === id); return m ? `<div class="mycard-row"><span>📝 ${esc(m.uni)} ${esc(m.examType || "")} ${esc(m.subject)}</span><button class="chip-btn" data-bmset="${id}">開く</button><button class="chip-btn" data-bmdel-set="${id}">外す</button></div>` : ""; }).join("") +
    b.drills.map((id) => { const m = (drillsIndex || []).find((d) => d.id === id); return m ? `<div class="mycard-row"><span>📚 ${esc(m.title)}</span><button class="chip-btn" data-bmdrill="${id}">開く</button><button class="chip-btn" data-bmdel-drill="${id}">外す</button></div>` : ""; }).join("");
  $$("[data-bmset]", host).forEach((x) => x.addEventListener("click", () => { gotoTab("checker"); openSet(x.dataset.bmset); }));
  $$("[data-bmdrill]", host).forEach((x) => x.addEventListener("click", () => { gotoTab("study"); openDrill(x.dataset.bmdrill); }));
  $$("[data-bmdel-set]", host).forEach((x) => x.addEventListener("click", () => bmToggle("sets", x.dataset.bmdelSet)));
  $$("[data-bmdel-drill]", host).forEach((x) => x.addEventListener("click", () => bmToggle("drills", x.dataset.bmdelDrill)));
}

/* ---------- 直前まとめ冊子（機能11） ---------- */
async function makeBooklet() {
  const host = $("#booklet-view");
  const refs = (refIndex || []).filter((r) => r.freq && (!r.uni || uniOn(r.uni)));
  if (!refs.length) { host.innerHTML = `<p class="muted">対象の頻出まとめがありません。</p>`; return; }
  host.innerHTML = `<p class="muted">読み込み中…</p>`;
  let html = `<div class="card"><h2>📕 直前まとめ冊子（${refs.length} 本）</h2><p class="muted">選んだ大学の頻出まとめを束ねました。「印刷する」ボタンで冊子だけを印刷できます。</p></div>`;
  for (const r of refs) {
    const d = await loadJson("data/ref/" + r.id + ".json");
    html += `<div class="card booklet-sec"><h2>${esc(d.title)}</h2>` + d.sections.map((s) => `<section class="blk"><h2>${esc(s.heading)}</h2>${s.items.map((it) => `<div class="item"><span class="term">${esc(it.term)}</span><div>${esc(it.body)}</div>${it.why ? `<div class="point-line">💡 なぜ：${esc(it.why)}</div>` : ""}</div>`).join("")}</section>`).join("") + "</div>";
  }
  host.innerHTML = html;
}

/* ---------- スコア推移グラフ（機能14） ---------- */
function drawGraph() {
  const sel = $("#graph-uni"); const host = $("#graph-view"); if (!sel || !host) return;
  const uni = sel.value;
  let hist = []; try { hist = JSON.parse(localStorage.getItem("ghCkHistory.v1") || "[]"); } catch (e) {}
  const setUni = {}; (catalog || []).forEach((c) => setUni[c.id] = c.uni);
  const pts = hist.filter((h) => setUni[h.setId] === uni);
  if (pts.length < 2) { host.innerHTML = `<p class="muted">${esc(uni)} の記録が ${pts.length} 件です。2件以上たまるとグラフが出ます。</p>`; return; }
  const W = 640, H = 220, P = 34;
  const xs = (i) => P + (W - 2 * P) * (pts.length === 1 ? 0.5 : i / (pts.length - 1));
  const ys = (v) => H - P - (H - 2 * P) * v / 100;
  const line = pts.map((h, i) => `${xs(i)},${ys(h.pct)}`).join(" ");
  host.innerHTML = `<div class="graph-wrap"><svg width="${W}" height="${H}" style="max-width:100%">
    ${[0, 50, 100].map((v) => `<line x1="${P}" y1="${ys(v)}" x2="${W - P}" y2="${ys(v)}" stroke="#f0e3cd" stroke-width="1.5"/><text x="2" y="${ys(v) + 4}" font-size="11" fill="#7a7264">${v}%</text>`).join("")}
    <polyline points="${line}" fill="none" stroke="#ff9f1c" stroke-width="2.5"/>
    ${pts.map((h, i) => `<circle cx="${xs(i)}" cy="${ys(h.pct)}" r="4" fill="#e2543e"><title>${esc(h.date)} ${h.pct}%${h.mode === "honban" ? "（本番モード）" : ""}</title></circle>`).join("")}
    <text x="${P}" y="${H - 8}" font-size="11" fill="#7a7264">${esc(pts[0].date)}</text>
    <text x="${W - P - 70}" y="${H - 8}" font-size="11" fill="#7a7264">${esc(pts[pts.length - 1].date)}</text></svg></div>
    <p class="muted">最新 ${pts[pts.length - 1].pct}% ・ 最高 ${Math.max(...pts.map((h) => h.pct))}% ・ 実施 ${pts.length} セット</p>`;
}

/* ---------- 週間レポート（機能26） ---------- */
function drawWeekly() {
  const host = $("#weekly-view"); if (!host) return;
  const now = new Date(); const dow = (now.getDay() + 6) % 7;
  const mon = dateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow));
  const inWeek = (d) => d >= mon && d <= todayStr();
  const mins = timerLog().filter((r) => inWeek(r.date)).reduce((a, r) => a + r.min, 0);
  let ck = []; try { ck = JSON.parse(localStorage.getItem("ghCkHistory.v1") || "[]").filter((h) => inWeek(h.date)); } catch (e) {}
  const avg = ck.length ? Math.round(ck.reduce((a, h) => a + h.pct, 0) / ck.length) : null;
  const rl = lsGet("ghReviewLog.v1", []).filter((r) => inWeek(r.date));
  const rlOk = rl.filter((r) => r.ok).length;
  const dr = Object.values(drillRecord()).filter((r) => r && inWeek(r.date)).length;
  const st = streakInfo();
  const cell = (label, val) => `<div class="weekly-cell"><div class="wv">${val}</div><div class="muted">${label}</div></div>`;
  host.innerHTML = `<p class="muted">${fmtDate(mon)}（月）〜 今日までの集計です。</p><div class="weekly-grid">
    ${cell("勉強時間", mins + " 分")}${cell("チェッカー", ck.length + " セット")}${cell("平均得点率", avg != null ? avg + "%" : "—")}
    ${cell("復習の消化", rl.length + " 件")}${cell("復習の正解率", rl.length ? Math.round(rlOk / rl.length * 100) + "%" : "—")}
    ${cell("ドリル実施", dr + " 件")}${cell("連続記録", st.streak + " 日")}</div>`;
}

/* ---------- ポモドーロ（機能16） ---------- */
let pomo = { sec: 25 * 60, phase: "focus", timer: null, running: false };
function pomoDraw() { $("#pomo-face").textContent = fmt(pomo.sec); $("#pomo-state").textContent = pomo.phase === "focus" ? "集中 25分" : "休憩 5分"; $("#pomo-toggle").textContent = pomo.running ? "一時停止" : "スタート"; }
function pomoTick() {
  pomo.sec--;
  if (pomo.sec <= 0) {
    if (pomo.phase === "focus") {
      const log = timerLog(); log.push({ date: todayStr(), subject: $("#timer-subject").value + "（ポモドーロ）", min: 25 });
      localStorage.setItem("ghTimerLog.v1", JSON.stringify(log)); drawTimerLog(); drawStreak(); drawWeekly();
      pomo.phase = "break"; pomo.sec = 5 * 60; alert("集中おつかれさま！5分休憩しよう。");
    } else { pomo.phase = "focus"; pomo.sec = 25 * 60; alert("休憩おわり。次の25分をはじめよう。"); }
  }
  pomoDraw();
}

/* ---------- バッジ（機能39） ---------- */
function drawBadges() {
  const host = $("#badge-view"); if (!host) return;
  let hist = []; try { hist = JSON.parse(localStorage.getItem("ghCkHistory.v1") || "[]"); } catch (e) {}
  const st = streakInfo();
  const rl = lsGet("ghReviewLog.v1", []);
  const known = masterySummary().known;
  const badges = [
    { name: "初満点", cond: hist.some((h) => h.pct === 100), desc: "チェッカーで100%を取る" },
    { name: "7日連続", cond: st.streak >= 7 || st.longest >= 7, desc: "7日連続で勉強する" },
    { name: "30日連続", cond: st.longest >= 30, desc: "30日連続で勉強する" },
    { name: "復習100件", cond: rl.length >= 100, desc: "復習を100件こなす" },
    { name: "チェッカー50セット", cond: new Set(hist.map((h) => h.setId)).size >= 50, desc: "50セットに挑戦する" },
    { name: "本番モード完走", cond: hist.some((h) => h.mode === "honban"), desc: "本番モードで1セット解く" },
    { name: "単語マスター", cond: known >= 200, desc: "カード200枚を「覚えた」にする" },
    { name: "ドリル10種", cond: Object.keys(drillRecord()).length >= 10, desc: "10種類のドリルに取り組む" },
  ];
  host.innerHTML = `<div class="cards">` + badges.map((b) => `<div class="card-link" style="cursor:default;${b.cond ? "" : "opacity:.45"}">
    <div class="t">${b.cond ? "🏅" : "🔒"} ${esc(b.name)}</div><div class="m">${esc(b.desc)}</div>
    ${b.cond ? `<img src="img/doku-laughing.png" alt="" style="width:52px;object-fit:contain">` : ""}</div>`).join("") + "</div>";
}

/* ---------- 目標宣言（機能40） ---------- */
function drawGoalDecl() {
  const host = $("#goal-decl-view"); if (!host) return;
  const g = lsGet("ghGoalDecl.v1", {});
  host.innerHTML = g.uni || g.word
    ? `<div class="score-box"><div class="big">${esc(g.uni || "")}</div><div style="font-size:1.1rem;font-weight:700">${esc(g.word || "")}</div></div>`
    : `<p class="muted">志望校と決意の一言を書くと、ここに固定表示されます。</p>`;
  const u = $("#goal-uni"), w = $("#goal-word");
  if (u && g.uni) u.value = g.uni; if (w && g.word) w.value = g.word;
}

/* ---------- 試験当日モード（機能38） ---------- */
const EXAMDAY_ITEMS = ["受験票", "筆記用具（鉛筆・消しゴム）", "時計", "学生証・身分証", "昼食・飲み物", "交通費・ICカード", "ハンカチ・ティッシュ", "前日に荷物を準備した"];
function drawExamDay() {
  const host = $("#examday-view"); if (!host || !schedulesData) return;
  const info = lsGet("ghExamDay.v1", {});
  const checks = lsGet("ghExamDayChecks.v1", {});
  let next = null;
  schedulesData.universities.forEach((u) => { if (!uniOn(u.name)) return; u.rounds.forEach((r) => (r.exams || []).forEach((e) => { const d = daysToStr(e); if (d >= -1 && (!next || d < next.days)) next = { uni: u.name, round: r.name, date: e, days: d }; })); });
  host.innerHTML = `${next ? `<p>次の試験：<b>${esc(next.uni)} ${esc(next.round)}（${fmtDate(next.date)}）</b>${next.days >= 0 ? ` あと ${next.days} 日` : "（今日）"}</p>` : `<p class="muted">直近の試験日程がありません。</p>`}
    <div class="mycard-form"><input id="ed-venue" placeholder="会場（例：○○大学 ○○キャンパス）" value="${esc(info.venue || "")}">
    <input id="ed-meet" placeholder="集合時間（例：9:00）" value="${esc(info.meet || "")}" style="max-width:140px">
    <button class="big-btn sub" id="ed-save">保存</button></div>
    ${EXAMDAY_ITEMS.map((label, i) => `<label class="check-row"><input type="checkbox" data-ed="${i}"${checks[i] ? " checked" : ""}><span>${esc(label)}</span></label>`).join("")}`;
  $("#ed-save").addEventListener("click", () => { lsSet("ghExamDay.v1", { venue: $("#ed-venue").value, meet: $("#ed-meet").value }); alert("保存しました"); });
  $$("[data-ed]", host).forEach((cb) => cb.addEventListener("change", () => { const s = lsGet("ghExamDayChecks.v1", {}); s[cb.dataset.ed] = cb.checked; lsSet("ghExamDayChecks.v1", s); }));
}

/* ---------- 続きから再開（機能30） ---------- */
function drawResume() {
  const host = $("#resume-area"); if (!host) return;
  const r = lsGet("ghResume.v1", {});
  const btns = [];
  if (r.review) btns.push(`<button class="resume-btn" id="resume-review">🔁 復習の続き（${esc(r.review.title || "復習")} ・ ${r.review.idx + 1}問目から）</button>`);
  if (r.drill) btns.push(`<button class="resume-btn" id="resume-drill">📚 ドリルの続き（${esc(r.drill.title || "")}）</button>`);
  if (r.exam) btns.push(`<button class="resume-btn" id="resume-exam">⏱ 本番モードの続き（残り ${Math.floor(r.exam.remainSec / 60)} 分）</button>`);
  host.innerHTML = btns.length ? `<p class="muted" style="margin-top:10px">前回の続き：</p>` + btns.join("") : "";
  const rv = $("#resume-review"); if (rv) rv.addEventListener("click", async () => { session = null; const items = []; for (const d of r.review.items.slice(r.review.idx)) { if (d.kind === "card") items.push(d); else { const q = await resolveQItem(d); if (q) items.push(q); } } session = { items, idx: 0, title: r.review.title || "復習の続き", okCount: 0, done: false }; gotoTab("review"); $("#review-play").classList.remove("hidden"); renderSessionItem(); });
  const rd = $("#resume-drill"); if (rd) rd.addEventListener("click", () => { gotoTab("study"); openDrill(r.drill.id, r.drill); });
  const re = $("#resume-exam"); if (re) re.addEventListener("click", () => { gotoTab("checker"); openSet(r.exam.setId, r.exam); });
}

/* ============ 既存関数へのフック（ラップ） ============ */
const daimonTopic = (no) => { const s = String(no); const m = s.match(/^([IVX]+)/); if (m) return "大問" + m[1]; const m2 = s.match(/^(\d+)[-(（]/); if (m2) return "大問" + m2[1]; return "その他"; };

/* チェッカー採点後：記録・原因タグ・類題・本番モード集計 */
const _origCheckSet = checkSet;
checkSet = function () {
  const wasExam = !!(F.exam && F.exam.active);
  _origCheckSet();
  if (!curSet || !curKey) return;
  const wrong = [];
  curKey.answers.forEach((a, i) => {
    const inp = $(`#ck-play input[data-i="${i}"]`);
    const ok = inp && norm(inp.value) !== "" && norm(inp.value) === norm(a.answer);
    recordStat(curSet.uni, curSet.subject, daimonTopic(a.no), !!ok);
    if (!ok) { queueAddWrong({ src: "ck", setId: curSet.id, no: a.no, uni: curSet.uni, subject: curSet.subject, topic: daimonTopic(a.no) }); wrong.push(a.no); }
  });
  const res = $("#ck-result");
  if (res && wrong.length) {
    const tags = tagsGet();
    const tagHtml = wrong.map((no) => { const key = `ck:${curSet.id}:${no}`; return `<div class="wrong-tag-row"><span>問 ${esc(no)} の原因：</span><select class="tag-sel" data-tagfor="${esc(key)}"><option value="">（任意）</option>${CAUSES.map((c) => `<option ${tags[key] === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>`; }).join("");
    const wrap = document.createElement("div");
    wrap.innerHTML = `<h3 class="group-title">間違いの原因タグ（任意）</h3>` + tagHtml;
    res.appendChild(wrap);
    $$("[data-tagfor]", wrap).forEach((sel) => sel.addEventListener("change", () => { setTag(sel.dataset.tagfor, sel.value); drawRadar(); }));
    const sim = similarDrillBtn(null, curSet.subject);
    if (sim) { sim.textContent = `${curSet.subject}の類題ドリルに挑戦`; res.appendChild(sim); }
  }
  if (wasExam) {
    try { const h = JSON.parse(localStorage.getItem("ghCkHistory.v1") || "[]"); if (h.length) { h[h.length - 1].mode = "honban"; localStorage.setItem("ghCkHistory.v1", JSON.stringify(h)); } } catch (e) {}
    const alloc = examAllocationHtml();
    if (alloc && res) { const d = document.createElement("div"); d.innerHTML = alloc; res.appendChild(d); }
    stopExamTimer();
    const r = lsGet("ghResume.v1", {}); delete r.exam; lsSet("ghResume.v1", r);
  }
  drawReviewHome(); drawAlert(); drawBadges(); drawGraph(); drawWeekly(); drawExamMap();
};

/* 本番モード（機能3）・見直しフラグ（34）・マークシート（35）・時間配分（37） */
F.exam = null;
function examAllocationHtml() {
  if (!F.exam || !curKey) return "";
  const totalSec = F.exam.totalSec;
  const groups = {};
  curKey.answers.forEach((a, i) => { const g = daimonTopic(a.no); groups[g] = groups[g] || { n: 0, last: 0 }; groups[g].n++; const t = F.exam.touches[i]; if (t && t > (groups[g].last || 0)) groups[g].last = t; });
  const rows = Object.keys(groups).map((g) => {
    const target = Math.round(totalSec * groups[g].n / curKey.answers.length / 60 * 10) / 10;
    const actual = groups[g].last ? Math.round((groups[g].last - F.exam.startAt) / 600) / 10 : 0;
    return `<tr><td>${esc(g)}</td><td>${target} 分</td><td>${actual} 分</td><td>${actual > target ? "⚠ 超過" : "○"}</td></tr>`;
  }).join("");
  return `<h3 class="group-title">⏱ 時間配分（目標と実績）</h3><table class="log"><tr><th>単元</th><th>目標</th><th>実績（最後に触れた時刻まで）</th><th></th></tr>${rows}</table><p class="muted">実績は「その単元の問題を最後に入力した時刻」からの概算です。</p>`;
}
function stopExamTimer() { if (F.exam && F.exam.intId) clearInterval(F.exam.intId); if (F.exam) F.exam.active = false; const bar = $("#exam-bar"); if (bar) bar.remove(); }
function injectExamControls(resume) {
  const card = $("#ck-play .card"); if (!card || $("#exam-controls")) return;
  const estMin = Math.max(10, Math.round(curSet.count * 1.5));
  const bar = document.createElement("div");
  bar.id = "exam-controls";
  bar.innerHTML = `<div class="btn-row">
    <button class="big-btn" id="exam-start">⏱ 本番モードで解く（目安 ${estMin} 分）</button>
    <button class="big-btn sub" id="mark-toggle">✏ マークシート練習</button>
    <button class="big-btn sub" id="set-bookmark">${bmGet().sets.includes(curSet.id) ? "🔖 登録済み" : "🔖 あとで解く"}</button></div>
    <p class="muted">本番モード：制限時間つきで通しで解きます。所要時間はデータがないため「1問あたり約1.5分」の目安です。マークシート練習：塗りつぶし形式で解答します。</p>`;
  card.insertBefore(bar, card.children[1] || null);
  $("#set-bookmark").addEventListener("click", (e) => { bmToggle("sets", curSet.id); e.target.textContent = bmGet().sets.includes(curSet.id) ? "🔖 登録済み" : "🔖 あとで解く"; });
  $("#mark-toggle").addEventListener("click", toggleMarkMode);
  $("#exam-start").addEventListener("click", () => startExam(estMin * 60));
  if (resume && resume.values) {
    Object.keys(resume.values).forEach((i) => { const inp = $(`#ck-play input[data-i="${i}"]`); if (inp) inp.value = resume.values[i]; });
    if (resume.remainSec) startExam(resume.remainSec);
  }
  $("#ck-play").addEventListener("input", onCkInput);
}
function onCkInput(e) {
  const inp = e.target.closest("input[data-i]"); if (!inp) return;
  if (F.exam && F.exam.active) {
    F.exam.touches[+inp.dataset.i] = Date.now();
    const values = {}; $$("#ck-play input[data-i]").forEach((x) => { if (x.value) values[x.dataset.i] = x.value; });
    const r = lsGet("ghResume.v1", {}); r.exam = { setId: curSet.id, values, remainSec: F.exam.remain }; lsSet("ghResume.v1", r);
  }
}
function startExam(sec) {
  stopExamTimer();
  F.exam = { active: true, remain: sec, totalSec: sec, startAt: Date.now(), touches: {}, flags: new Set(), intId: null };
  const bar = document.createElement("div"); bar.id = "exam-bar"; bar.className = "exam-bar";
  $("#ck-play .card").insertBefore(bar, $("#exam-controls").nextSibling);
  const draw = () => { bar.innerHTML = `⏱ 本番モード 残り <span class="remain">${fmt(F.exam.remain)}</span> ／ 見直しフラグ：${F.exam.flags.size ? [...F.exam.flags].map((i) => `<button class="chip-btn" data-flagjump="${i}">問${esc(curKey.answers[i].no)}</button>`).join(" ") : "なし"}`;
    $$("[data-flagjump]", bar).forEach((b) => b.addEventListener("click", () => { const c = $("#cell-" + b.dataset.flagjump); if (c) c.scrollIntoView({ behavior: "smooth", block: "center" }); })); };
  draw(); F.exam.drawBar = draw;
  $$("#ck-play .ck-cell").forEach((cell, i) => {
    if (cell.querySelector(".flag-btn")) return;
    const f = document.createElement("button"); f.type = "button"; f.className = "flag-btn"; f.textContent = "🚩"; f.title = "後で見直す";
    f.style.cssText = "border:none;background:transparent;cursor:pointer;font-size:.8rem;padding:0";
    f.addEventListener("click", () => { if (F.exam.flags.has(i)) { F.exam.flags.delete(i); cell.style.outline = ""; } else { F.exam.flags.add(i); cell.style.outline = "3px solid var(--accent)"; } draw(); });
    cell.appendChild(f);
  });
  F.exam.intId = setInterval(() => {
    F.exam.remain--;
    if (F.exam.remain <= 0) { stopExamTimer(); alert("時間切れです。自動で答え合わせをします。"); const b = $("#ck-check"); if (b) b.click(); return; }
    draw();
  }, 1000);
}
function toggleMarkMode() {
  const grid = $("#ck-play .ck-grid"); if (!grid) return;
  const toks = $$("#ck-play [data-tok]").map((b) => b.dataset.tok);
  if (!toks.length) { alert("このセットはマークシート形式にできない形式です（自由入力の答え）"); return; }
  const on = grid.classList.toggle("mark-mode");
  $$("#ck-play .ck-cell").forEach((cell, i) => {
    const inp = cell.querySelector("input");
    let wrap = cell.querySelector(".marks");
    if (on && !wrap) {
      wrap = document.createElement("div"); wrap.className = "marks";
      wrap.innerHTML = toks.map((t) => `<button type="button" class="mark-o" data-v="${esc(t)}">${esc(t)}</button>`).join("");
      cell.appendChild(wrap);
      $$(".mark-o", wrap).forEach((o) => o.addEventListener("click", () => { inp.value = o.dataset.v; $$(".mark-o", wrap).forEach((x) => x.classList.toggle("filled", x === o)); inp.dispatchEvent(new Event("input", { bubbles: true })); }));
      inp.style.display = "none";
    } else if (!on && wrap) { wrap.remove(); inp.style.display = ""; }
    else if (on && wrap) { inp.style.display = "none"; }
  });
}

/* セットを開いたら本番モード等のコントロールを注入 */
const _origOpenSet = openSet;
openSet = function (id, resume) { const p = _origOpenSet(id); Promise.resolve(p).then(() => setTimeout(() => injectExamControls(resume), 50)); return p; };

/* セット一覧・ドリル一覧にブックマークボタン */
const _origFillSets = fillSets;
fillSets = function () { _origFillSets(); const b = bmGet(); $$("#ck-sets [data-set]").forEach((btn) => { const t = document.createElement("button"); t.className = "chip-btn"; t.textContent = b.sets.includes(btn.dataset.set) ? "🔖 登録済み" : "🔖 あとで解く"; t.addEventListener("click", () => { bmToggle("sets", btn.dataset.set); fillSets(); }); btn.after(t); }); };
const _origDrawStudyList = drawStudyList;
drawStudyList = function () { _origDrawStudyList(); const b = bmGet(); $$("#study-list [data-drill]").forEach((btn) => { const t = document.createElement("button"); t.className = "chip-btn"; t.textContent = b.drills.includes(btn.dataset.drill) ? "🔖 登録済み" : "🔖 あとで解く"; t.addEventListener("click", (e) => { e.stopPropagation(); bmToggle("drills", btn.dataset.drill); drawStudyList(); }); btn.after(t); }); };

/* ドリル回答フック（記録・復習キュー・レジューム） */
function hookDrillAnswers(meta, items, isReveal) {
  const answered = new Set();
  $$("#study-play button[data-q]").forEach((b) => b.addEventListener("click", () => {
    const i = +b.dataset.q; const it = items[i]; if (!it) return;
    const ok = b.dataset.c === it.answer;
    if (answered.has(i)) return; answered.add(i);
    const topic = it.topic || (meta.subject === "英語" ? "英語ドリル" : "その他");
    recordStat(meta.uni, meta.subject, topic, ok);
    if (!ok) queueAddWrong({ src: "drill", drillId: meta.id, idx: i, uni: meta.uni, subject: meta.subject, topic });
    const fb = $("#fb-" + i);
    if (fb && !ok && !fb.querySelector(".sim-btn")) { const s = similarDrillBtn(topic, meta.subject); if (s) { s.classList.add("sim-btn"); fb.appendChild(s); } }
    drawReviewHome(); drawAlert();
  }));
}
const _origOpenDrill = openDrill;
openDrill = async function (id) {
  await _origOpenDrill(id);
  const meta = (drillsIndex || []).find((d) => d.id === id);
  const r = lsGet("ghResume.v1", {});
  r.drill = { id, title: meta ? `${meta.uni || ""} ${meta.subject || ""} ${meta.title || ""}`.trim() : id };
  lsSet("ghResume.v1", r);
  drawResume();
};
const _origRenderQuiz = renderQuiz;
renderQuiz = function (host, meta, items, back) { _origRenderQuiz(host, meta, items, back); hookDrillAnswers(meta, items, false); };
const _origRenderReveal = renderReveal;
renderReveal = function (host, meta, drills, back) {
  _origRenderReveal(host, meta, drills, back); hookDrillAnswers(meta, drills, true);
  if (meta.subject === "英語") $$("#study-play .q").forEach((q, i) => { const d = drills[i]; const txt = d.sentence || d.passage || ""; if (txt) { const w = document.createElement("div"); w.innerHTML = speakBtn(txt); q.appendChild(w); } });
};

/* カード：間隔反復つき実装で差し替え（機能5・10・22） */
renderCards = function (host, meta, cards, back) {
  const deckId = meta.id;
  let reviewMode = false, idx = 0, flipped = false, order = cards.map((c, i) => i);
  const state = () => cardStateGet()[deckId] || {};
  function ordered() { if (!reviewMode) return order; const st = state(); return order.slice().sort((a, b) => { const rank = (i) => st[cardKeyOf(cards[i])] === "unknown" ? 0 : st[cardKeyOf(cards[i])] === "known" ? 2 : 1; return rank(a) - rank(b); }); }
  function draw() {
    const ord = ordered(); const ci = ord[Math.min(idx, ord.length - 1)]; const c = cards[ci];
    const st = state(); const mySt = st[cardKeyOf(c)];
    const known = Object.values(st).filter((v) => v === "known").length, unknown = Object.values(st).filter((v) => v === "unknown").length;
    const main = c.en || c.front || "", sub = c.ja || c.back || "";
    host.innerHTML = `<div class="card"><h2>${esc(meta.title)}</h2>
      <p class="muted">${idx + 1} / ${cards.length} ・ 覚えた ${known} ・ まだ ${unknown} ・ 未判定 ${cards.length - known - unknown}${reviewMode ? " ・ 🔁 復習モード（まだ優先）" : ""} ${c.tag ? "・ " + esc(c.tag) : ""}</p>
      <div class="flashcard" id="fc"><div class="fc-main">${esc(main)}</div>
      ${flipped ? `<div class="fc-sub">${esc(sub)}${c.example ? "\n" + esc(c.example) : ""}</div>` : `<div class="fc-sub">（タップで答え）</div>`}</div>
      <div class="btn-row">
        ${c.en ? speakBtn(c.en) : ""}${flipped && c.example ? speakBtn(c.example.split("（")[0], "en-US", "🔊 例文") : ""}
        <span class="mastery ${mySt === "known" ? "m2" : mySt === "unknown" ? "m1" : "m0"}">${mySt === "known" ? "定着" : mySt === "unknown" ? "学習中" : "未学習"}</span>
      </div>
      <div class="btn-row"><button class="big-btn" id="fc-known">覚えた</button><button class="big-btn sub" id="fc-unknown">まだ</button></div>
      <div class="btn-row"><button class="big-btn sub" id="fc-prev">← 前へ</button>
      <button class="big-btn" id="fc-next">次へ →</button>
      <button class="big-btn sub" id="fc-shuffle">シャッフル</button>
      <button class="big-btn sub" id="fc-mode">${reviewMode ? "通常モードへ" : "🔁 復習モード"}</button></div>${back}</div>`;
    $("#fc").addEventListener("click", () => { flipped = !flipped; draw(); });
    $("#fc-known").addEventListener("click", () => { cardStateSet(deckId, cardKeyOf(c), "known"); idx = Math.min(idx + 1, cards.length - 1); flipped = false; draw(); drawReviewHome(); drawAlert(); });
    $("#fc-unknown").addEventListener("click", () => { cardStateSet(deckId, cardKeyOf(c), "unknown"); idx = Math.min(idx + 1, cards.length - 1); flipped = false; draw(); drawReviewHome(); drawAlert(); });
    $("#fc-prev").addEventListener("click", () => { idx = (idx - 1 + cards.length) % cards.length; flipped = false; draw(); });
    $("#fc-next").addEventListener("click", () => { idx = (idx + 1) % cards.length; flipped = false; draw(); });
    $("#fc-shuffle").addEventListener("click", () => { order.sort(() => Math.random() - 0.5); idx = 0; flipped = false; draw(); });
    $("#fc-mode").addEventListener("click", () => { reviewMode = !reviewMode; idx = 0; flipped = false; draw(); });
    const bk = $("#drill-back"); if (bk) bk.addEventListener("click", () => { host.classList.add("hidden"); host.innerHTML = ""; $("#study-list").classList.remove("hidden"); drawStudyList(); });
  }
  draw();
};

/* 解説：段階ヒント（機能23）・自己採点（機能36） */
let selfScoreMode = false;
const _origOpenExpl = openExpl;
openExpl = function (id, highlightNos) {
  if (selfScoreMode) { renderSelfScore(id); return; }
  const p = _origOpenExpl(id, highlightNos);
  Promise.resolve(p).then(() => setTimeout(() => stageHints(id), 60));
  return p;
};
function stageHints(id) {
  const host = $("#ex-view"); if (!host) return;
  const card = host.querySelector(".card"); if (!card) return;
  if (!$("#expl-mode-btn")) {
    const b = document.createElement("button"); b.id = "expl-mode-btn"; b.className = "big-btn sub"; b.textContent = "自己採点モードに切り替え";
    b.addEventListener("click", () => { selfScoreMode = true; openExpl(id); });
    card.insertBefore(b, card.children[1] || null);
  }
  $$(".item", host).forEach((item) => {
    const divs = Array.from(item.querySelectorAll(":scope > div"));
    const explDiv = divs.find((d) => !d.classList.contains("point-line"));
    if (!explDiv || explDiv.textContent.includes("解説準備中")) return;
    const pointEl = item.querySelector(".point-line");
    const full = explDiv.textContent.trim();
    const sents = full.split(/(?<=。)/).filter(Boolean);
    const hint = pointEl ? pointEl.textContent.replace(/^💡\s*/, "") : (sents[0] || full);
    const mid = sents.slice(0, Math.max(1, Math.ceil(sents.length / 2))).join("");
    if (pointEl) pointEl.style.display = "none";
    explDiv.style.display = "none";
    const stage = document.createElement("div");
    stage.innerHTML = `<div class="btn-row"><button class="chip-btn" data-st="1">① ヒント</button><button class="chip-btn" data-st="2">② 考え方</button><button class="chip-btn" data-st="3">③ 全解説</button></div><div class="stage-body" style="background:#f4f8ff;border-radius:12px;padding:8px 12px;display:none"></div>`;
    item.appendChild(stage);
    const body = stage.querySelector(".stage-body");
    $$("[data-st]", stage).forEach((btn) => btn.addEventListener("click", () => {
      const lv = +btn.dataset.st; body.style.display = "";
      body.textContent = lv === 1 ? "💡 " + hint : lv === 2 ? mid : full;
      $$("[data-st]", stage).forEach((x) => x.classList.toggle("on", +x.dataset.st <= lv));
    }));
  });
}
async function renderSelfScore(id) {
  const meta = explIndex.find((e) => e.id === id);
  const data = await loadJson("data/expl/" + id + ".json");
  const host = $("#ex-view");
  const scores = lsGet("ghSelfScore.v1", {}); const mine = scores[id] || {};
  const total = data.items.reduce((a, it) => a + (mine[it.no] || 0), 0);
  host.innerHTML = `<div class="card"><h2>自己採点：${esc(meta.uni)} ${esc(meta.examType || "")} ${esc(meta.subject)}</h2>
    <p class="muted">まず自分で解いてから「模範解答を見る」で見比べ、自己採点してください。合計：<b>${total} / ${data.items.length} 点</b></p>
    <button class="big-btn sub" id="ssm-off">通常の解説表示に戻る</button>` +
    data.items.map((it) => `<div class="item"><span class="ans-chip">${esc(it.no)}</span>
      <button class="chip-btn" data-reveal="${esc(it.no)}">模範解答を見る</button>
      <span data-btns="${esc(it.no)}">${[["できた", 1], ["部分的に", 0.5], ["できなかった", 0]].map(([label, v]) => `<button class="chip-btn ${mine[it.no] === v ? "on" : ""}" data-score="${esc(it.no)}:${v}">${label}</button>`).join(" ")}</span>
      <div data-ans="${esc(it.no)}" class="hidden"><b>答え：${esc(it.answer)}</b><div>${it.explanation ? esc(it.explanation) : "解説準備中"}</div></div></div>`).join("") + "</div>";
  $("#ssm-off").addEventListener("click", () => { selfScoreMode = false; openExpl(id); });
  $$("[data-reveal]", host).forEach((b) => b.addEventListener("click", () => { const d = $(`[data-ans="${CSS.escape(b.dataset.reveal)}"]`, host); if (d) d.classList.remove("hidden"); }));
  $$("[data-score]", host).forEach((b) => b.addEventListener("click", () => { const [no, v] = b.dataset.score.split(":"); const s = lsGet("ghSelfScore.v1", {}); s[id] = s[id] || {}; s[id][no] = parseFloat(v); lsSet("ghSelfScore.v1", s); renderSelfScore(id); }));
  host.scrollIntoView({ behavior: "smooth" });
}

/* 大学まとめに合格最低点・学費・OC情報を追加（機能12・49・51） */
const _origDrawUnis = drawUnis;
drawUnis = function () {
  _origDrawUnis();
  const host = $("#unis-list"); if (!host || !unisData) return;
  const items = $$(".item", host);
  unisData.forEach((u, i) => {
    const el = items[i]; if (!el) return;
    const pd = (F.passData || {})[u.name];
    let extra = "";
    if (pd && (pd.minScore || pd.ratio)) extra += `<div>合格最低点・倍率（公式）：${pd.minScore ? `合格最低点 ${esc(pd.minScore)}${pd.minScoreNote ? "（" + esc(pd.minScoreNote) + "）" : ""}` : ""}${pd.minScore && pd.ratio ? " ・ " : ""}${pd.ratio ? `倍率 ${esc(pd.ratio)}${pd.ratioNote ? "（" + esc(pd.ratioNote) + "）" : ""}` : ""}（${esc(pd.year || "")}、出典：大学公式）</div>`;
    else extra += `<div>合格最低点・倍率：未公表（大学公式で公表されていません）</div>`;
    const info = (F.uniInfo || {})[u.name];
    if (info) {
      if (info.tuition) extra += `<div>学費（公式）：${esc(info.tuition.amount)}（${esc(info.tuition.year || "")}、出典：大学公式）</div>`;
      if (info.openCampus) extra += `<div>オープンキャンパス：<a href="${esc(info.openCampus.url)}" target="_blank" rel="noopener">公式ページ</a>${info.openCampus.dates ? "（" + esc(info.openCampus.dates) + "）" : ""}</div>`;
    }
    if (extra) { const d = document.createElement("div"); d.innerHTML = extra; el.appendChild(d); }
  });
};

/* 参考資料に「なぜ」を表示（機能44） */
const _origRenderRef = renderRefInto;
renderRefInto = function (host, data) {
  _origRenderRef(host, data);
  const flat = []; data.sections.forEach((s) => s.items.forEach((it) => flat.push(it)));
  const items = $$(".item", host);
  flat.forEach((it, i) => { if (it.why && items[i]) { const d = document.createElement("div"); d.className = "point-line"; d.textContent = "💡 なぜ：" + it.why; items[i].appendChild(d); } });
};

/* 大学チェック変更時の追加リフレッシュ */
const _origRefresh = refreshUniDependent;
refreshUniDependent = function () { _origRefresh(); drawChecklist(); drawPlan(); drawCalendar(); drawFees(); drawPlanner(); drawAlert(); drawMorning(); drawExamDay(); };

/* ---------- セッション編成（機能20・27・31） ---------- */
async function quick5() {
  const items = [];
  queueDue().slice(0, 3).forEach((i) => items.push({ src: i.src, setId: i.setId, drillId: i.drillId, idx: i.idx, no: i.no, uni: i.uni, subject: i.subject, topic: i.topic }));
  if (items.length < 5) { await preloadCardDecks(); unknownCardDescriptors(5 - items.length, true).forEach((c) => items.push(c)); }
  if (items.length < 5) {
    const quiz = (drillsIndex || []).filter((d) => d.mode === "quiz");
    while (items.length < 5 && quiz.length) {
      const m = pick(quiz); const data = await getDrill(m.id); const idx = rnd(0, data.items.length - 1);
      items.push({ src: "drill", drillId: m.id, idx, uni: m.uni, subject: m.subject, topic: (data.items[idx] || {}).topic || "その他" });
    }
  }
  startSession(items.slice(0, 5), "ワンタップ5問");
}
async function bedtime() {
  const items = [];
  queueTodayWrong(todayStr()).forEach((i) => items.push({ src: i.src, setId: i.setId, drillId: i.drillId, idx: i.idx, no: i.no, uni: i.uni, subject: i.subject, topic: i.topic }));
  await preloadCardDecks();
  unknownCardDescriptors(10).forEach((c) => items.push(c));
  if (!items.length) { alert("今日間違えた問題と「まだ」のカードはありません。おつかれさま！"); return; }
  startSession(items.slice(0, 15), "🌙 寝る前5分モード");
}
async function morningTest() {
  const items = [];
  queueTodayWrong(addDaysStr(todayStr(), -1)).forEach((i) => items.push({ src: i.src, setId: i.setId, drillId: i.drillId, idx: i.idx, no: i.no, uni: i.uni, subject: i.subject, topic: i.topic }));
  queueDue().forEach((i) => { if (items.length < 10) items.push({ src: i.src, setId: i.setId, drillId: i.drillId, idx: i.idx, no: i.no, uni: i.uni, subject: i.subject, topic: i.topic }); });
  if (!items.length) { alert("朝イチ確認テストの材料がありません（昨日の間違い・今日の復習期限分なし）"); return; }
  startSession(items.slice(0, 10), "☀️ 朝イチ確認テスト");
}

/* ---------- 表示設定・バックアップ（機能45〜48） ---------- */
function applyUiSettings() {
  const theme = lsGet("ghUiTheme.v1", "light");
  document.body.classList.toggle("dark", theme === "dark");
  const font = lsGet("ghUiFont.v1", "m");
  document.documentElement.dataset.font = font;
  const fb = $("#ui-font"); if (fb) fb.textContent = "文字サイズ：" + ({ s: "小", m: "中", l: "大" })[font];
  document.body.classList.toggle("onehand", !!lsGet("ghUiHand.v1", false));
}
function initSettings() {
  applyUiSettings();
  const d = $("#ui-dark"); if (d) d.addEventListener("click", () => { lsSet("ghUiTheme.v1", document.body.classList.contains("dark") ? "light" : "dark"); applyUiSettings(); });
  const f = $("#ui-font"); if (f) f.addEventListener("click", () => { const order = ["s", "m", "l"]; const cur = lsGet("ghUiFont.v1", "m"); lsSet("ghUiFont.v1", order[(order.indexOf(cur) + 1) % 3]); applyUiSettings(); });
  const h = $("#ui-hand"); if (h) h.addEventListener("click", () => { lsSet("ghUiHand.v1", !lsGet("ghUiHand.v1", false)); applyUiSettings(); });
  const ex = $("#backup-export");
  if (ex) ex.addEventListener("click", () => {
    const data = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf("gh") === 0) data[k] = localStorage.getItem(k); }
    const blob = new Blob([JSON.stringify({ app: "study-support", ver: 1, exported: todayStr(), data }, null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "study-support-backup.json"; a.click();
    $("#backup-msg").textContent = "バックアップを書き出しました。";
  });
  const im = $("#backup-import");
  if (im) im.addEventListener("change", () => {
    const file = im.files[0]; if (!file) return;
    file.text().then((t) => { try { const j = JSON.parse(t); Object.keys(j.data || {}).forEach((k) => localStorage.setItem(k, j.data[k])); $("#backup-msg").textContent = "記録を復元しました。再読み込みします。"; setTimeout(() => location.reload(), 800); } catch (e) { $("#backup-msg").textContent = "読み込みに失敗しました（ファイル形式が違います）。"; } });
  });
}

/* ---------- 入学手続き期限のマージ（機能50） ---------- */
function mergeEnroll() {
  if (!schedulesData || !F.uniInfo) return;
  Object.keys(F.uniInfo).forEach((name) => {
    const info = F.uniInfo[name]; if (!info || !info.enrollDeadline) return;
    const u = schedulesData.universities.find((x) => x.name === name); if (!u) return;
    (info.enrollDeadline.rounds || []).forEach((rd) => {
      const hit = u.rounds.find((r) => r.name === rd.name || r.name.includes(rd.name) || rd.name.includes(r.name));
      if (hit) hit.enroll = rd.deadline;
      else u.rounds.push({ name: rd.name, appStart: null, appEnd: null, exams: [], result: null, enroll: rd.deadline, note: "入学手続き期限（公式確認）" });
    });
  });
}
const _origRoundKey = roundKey;
roundKey = function (r) {
  const k = _origRoundKey(r);
  if (k) return k;
  if (r.enroll && daysToStr(r.enroll) >= 0) return { days: daysToStr(r.enroll), label: "入学手続き締切まで" };
  return null;
};

/* ---------- 初期化 ---------- */
(async () => {
  try {
    const [td, pd, fees, ui] = await Promise.all([
      loadJson("data/topic-drills.json").catch(() => ({})),
      loadJson("data/pass-data.json").catch(() => ({})),
      loadJson("data/fees.json").catch(() => ({})),
      loadJson("data/uni-info.json").catch(() => ({})),
    ]);
    F.topicDrills = td; F.passData = pd; F.fees = fees; F.uniInfo = ui;
  } catch (e) {}
  initSettings();
  const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
  on("#review-start", "click", startDueReview);
  on("#bedtime-start", "click", bedtime);
  on("#quick5-start", "click", quick5);
  on("#morning-test-start", "click", morningTest);
  on("#morning-hide", "click", () => { lsSet("ghMorning.v1", { date: todayStr(), closed: true }); drawMorning(); });
  on("#radar-all", "click", () => { radarMode = "all"; drawRadar(); });
  on("#radar-sel", "click", () => { radarMode = "sel"; drawRadar(); });
  on("#fq-start", "click", startFreqQuiz);
  on("#search-btn", "click", doSearch);
  on("#search-q", "keydown", (e) => { if (e.key === "Enter") doSearch(); });
  on("#booklet-make", "click", makeBooklet);
  on("#booklet-print", "click", () => { document.body.classList.add("printing-booklet"); window.print(); setTimeout(() => document.body.classList.remove("printing-booklet"), 500); });
  on("#cal-prev", "click", () => { calCursor.m--; if (calCursor.m < 0) { calCursor.m = 11; calCursor.y--; } drawCalendar(); });
  on("#cal-next", "click", () => { calCursor.m++; if (calCursor.m > 11) { calCursor.m = 0; calCursor.y++; } drawCalendar(); });
  on("#calc-subject", "change", () => { const s = $("#calc-subject").value; $("#calc-kind").innerHTML = CALC_KINDS[s].map((k) => `<option>${k}</option>`).join(""); });
  on("#calc-make", "click", drawCalc);
  on("#mycard-add", "click", () => { const fr = $("#mycard-front").value.trim(), bk = $("#mycard-back").value.trim(); if (!fr || !bk) { alert("表と裏の両方を入力してください"); return; } const cards = lsGet("ghMyCards.v1", []); cards.push({ id: "mc" + Date.now(), front: fr, back: bk }); lsSet("ghMyCards.v1", cards); $("#mycard-front").value = ""; $("#mycard-back").value = ""; drawMyCards(); });
  on("#mycard-study", "click", () => studyMyCards());
  on("#listen-play", "click", async () => { stopListen(); listenItems = await buildListenItems($("#listen-src").value); listenIdx = 0; listenPlaying = true; listenStep(); });
  on("#listen-stop", "click", stopListen);
  on("#shadow-start", "click", startShadowing);
  on("#shadow-stop", "click", stopShadowing);
  on("#pomo-toggle", "click", () => { if (pomo.running) { clearInterval(pomo.timer); pomo.running = false; } else { pomo.timer = setInterval(pomoTick, 1000); pomo.running = true; } pomoDraw(); });
  on("#pomo-reset", "click", () => { clearInterval(pomo.timer); pomo = { sec: 25 * 60, phase: "focus", timer: null, running: false }; pomoDraw(); });
  on("#goal-save", "click", () => { lsSet("ghGoalDecl.v1", { uni: $("#goal-uni").value.trim(), word: $("#goal-word").value.trim() }); drawGoalDecl(); });
  const ck = $("#calc-kind"); if (ck) ck.innerHTML = CALC_KINDS["数学"].map((k) => `<option>${k}</option>`).join("");
  initDictation();
  // 本体データの読み込み完了を待って描画
  const wait = setInterval(() => {
    if (catalog && drillsIndex && refIndex && schedulesData) {
      clearInterval(wait);
      mergeEnroll();
      if (!pointsData) loadJson("data/points.json").then((d) => { pointsData = d; drawPlanner(); }).catch(() => {});
      const gsel = $("#graph-uni");
      if (gsel) { const unis = [...new Set(catalog.map((c) => c.uni))]; gsel.innerHTML = unis.map((u) => `<option>${esc(u)}</option>`).join(""); gsel.addEventListener("change", drawGraph); }
      drawReviewHome(); drawRadar(); drawAlert(); drawMorning(); drawStreak(); drawPlan(); drawChecklist(); drawCalendar(); drawFees(); drawPlanner(); drawGraph(); drawWeekly(); drawBadges(); drawGoalDecl(); drawExamDay(); drawBookmarks(); drawMyCards(); drawResume(); pomoDraw();
      if (unisData) drawUnis();
    }
  }, 300);
  setTimeout(() => clearInterval(wait), 15000);
  if ("serviceWorker" in navigator && location.protocol === "https:") { navigator.serviceWorker.register("sw.js").catch(() => {}); }
})();

/* ---------- タブ再編（10タブ・目的別） ---------- */
const TABMAP = { home: ["home"], study: ["study"], review: ["review"], checker: ["checker", "expl"], timer: ["timer"], plan: ["plan"], unis: ["unis", "trend"], print: ["print"], rest: ["rest", "buddy"], search: ["search"] };
const TABREV = { expl: "checker", trend: "unis", buddy: "rest" };
gotoTab = function (name) {
  const tab = TABREV[name] || name;
  const panes = TABMAP[tab] || [tab];
  $$(".pane").forEach((p) => p.classList.add("hidden"));
  panes.forEach((p) => { const el = $("#pane-" + p); if (el) el.classList.remove("hidden"); });
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  window.scrollTo(0, 0);
};

/* ---------- 大学別 単語テスト（覚えているかチェック） ---------- */
let vtData = null, vtState = null, vtCardMap = null;
const vtResults = () => lsGet("ghVocabTest.v1", {});
async function vtLoad() {
  if (!vtData) { try { vtData = await loadJson("data/vocab-uni.json"); } catch (e) { vtData = { universities: {} }; } }
  return vtData;
}
async function vtCardLookup() {
  // 単語→収録カードデッキ（deckId）の対応表。テストで間違えた単語をカード側の「まだ」に反映するため
  if (vtCardMap) return vtCardMap;
  vtCardMap = {};
  const metas = (drillsIndex || []).filter((d) => d.mode === "cards");
  for (const m of metas) {
    try {
      const data = await getDrill(m.id);
      (data.cards || []).forEach((c) => {
        const k = cardKeyOf(c);
        if (k) (vtCardMap[k.toLowerCase()] = vtCardMap[k.toLowerCase()] || []).push(m.id);
      });
    } catch (e) {}
  }
  return vtCardMap;
}
async function drawVtHome() {
  const host = $("#vt-home"); if (!host) return;
  await vtLoad();
  const all = vtData.universities || {};
  const names = Object.keys(all);
  if (!names.length) { host.innerHTML = `<p class="muted">単語リストを読み込めませんでした。</p>`; return; }
  const res = vtResults();
  const prevSel = vtState && vtState.uni;
  const def = prevSel && names.includes(prevSel) ? prevSel
    : names.find((u) => uniOn(u) && all[u].testable >= 4) || names.find((u) => all[u].testable >= 4) || names[0];
  host.innerHTML = `
    <div class="filters">
      <label>大学 <select id="vt-uni">${names.map((u) => `<option value="${esc(u)}"${u === def ? " selected" : ""}>${esc(u)}（全${all[u].total}語）</option>`).join("")}</select></label>
      <button class="big-btn" id="vt-start">テストをはじめる（10問）</button>
    </div>
    <div id="vt-uni-info"></div>
    <div id="vt-summary"></div>`;
  const drawInfo = () => {
    const u = $("#vt-uni").value; const e = all[u]; if (!e) return;
    const info = $("#vt-uni-info"), btn = $("#vt-start");
    if (e.testable < 4) {
      info.innerHTML = `<p class="muted">${esc(u)}のリストは${e.total}語（収録データから抽出）。${esc(e.note || "材料が少ないため、テストはまだ作れません。")}</p>`;
      btn.disabled = true;
    } else {
      info.innerHTML = `<p class="muted">${esc(u)}のリストは全${e.total}語（収録データから抽出）。意味を問える単語${e.testable}語から${Math.min(10, e.testable)}問出題します。</p>`;
      btn.disabled = false;
    }
    const r = res[u];
    const sum = $("#vt-summary");
    if (r) {
      const wrongEns = Object.keys(r.wrong || {});
      sum.innerHTML = `<p class="muted">${esc(u)}の記録：${r.plays}回実施 ・ 前回 ${r.last.score}/${r.last.total}問（${esc(r.last.date)}） ・ ベスト ${r.best}/${r.last.total}問 ・ 覚えていない単語 ${wrongEns.length}語</p>`
        + (wrongEns.length ? `<div class="btn-row"><button class="big-btn sub" id="vt-wrong-toggle">覚えていない単語を見る</button></div><div id="vt-wrong-list" class="hidden"></div>` : "");
      const tg = $("#vt-wrong-toggle");
      if (tg) tg.addEventListener("click", () => {
        const box = $("#vt-wrong-list");
        box.classList.toggle("hidden");
        if (!box.innerHTML) {
          const byEn = {}; e.words.forEach((x) => byEn[x.en.toLowerCase()] = x);
          box.innerHTML = wrongEns.sort((a, b) => (r.wrong[b] || 0) - (r.wrong[a] || 0)).slice(0, 40).map((en) => {
            const wd = byEn[en.toLowerCase()];
            return `<div class="item"><span class="term">${esc(wd ? wd.en : en)}</span> ${esc(wd ? (wd.ja || "") : "")} <span class="muted">（${r.wrong[en]}回ミス）</span></div>`;
          }).join("");
        }
      });
    } else {
      sum.innerHTML = `<p class="muted">${esc(u)}のテスト記録はまだありません。</p>`;
    }
  };
  $("#vt-uni").addEventListener("change", drawInfo);
  $("#vt-start").addEventListener("click", () => startVocabTest($("#vt-uni").value));
  drawInfo();
}
function startVocabTest(uni) {
  const e = (vtData.universities || {})[uni];
  if (!e || e.testable < 4) return;
  const res = vtResults(); const saved = (res[uni] && res[uni].wrong) || {};
  const pool = e.words.filter((x) => x.ja);
  const wrongFirst = pool.filter((x) => saved[x.en.toLowerCase()]);
  const rest = pool.filter((x) => !saved[x.en.toLowerCase()]);
  rest.sort(() => Math.random() - 0.5);
  const qs = wrongFirst.concat(rest).slice(0, Math.min(10, pool.length)).map((wd) => {
    const others = [];
    const seen = new Set([wd.ja]);
    const shuffled = pool.slice().sort(() => Math.random() - 0.5);
    for (const o of shuffled) { if (others.length >= 3) break; if (!seen.has(o.ja)) { seen.add(o.ja); others.push(o.ja); } }
    const choices = others.concat([wd.ja]).sort(() => Math.random() - 0.5);
    return { wd, choices };
  });
  vtState = { uni, qs, idx: 0, score: 0, missed: [] };
  renderVtQ();
}
function renderVtQ() {
  const host = $("#vt-play"); if (!host || !vtState) return;
  const q = vtState.qs[vtState.idx]; const wd = q.wd;
  host.innerHTML = `<div class="q"><span class="q-no">${vtState.idx + 1} / ${vtState.qs.length}</span> <span class="src">${esc(vtState.uni)} ・ 出典：${esc(wd.src)}</span>
    <div class="q-text" style="font-size:1.5rem;font-weight:700">${esc(wd.en)}</div>
    <div class="btn-row">${speakBtn(wd.en)}</div>
    <ol class="choices">${q.choices.map((c) => `<li><button data-vt="${esc(c)}">${esc(c)}</button></li>`).join("")}</ol>
    <div class="feedback" id="vt-fb"></div><div id="vt-after"></div></div>`;
  $$("[data-vt]", host).forEach((b) => b.addEventListener("click", () => {
    if (vtState.answered) return; vtState.answered = true;
    const ok = b.dataset.vt === wd.ja;
    $$("[data-vt]", host).forEach((x) => { x.disabled = true; if (x.dataset.vt === wd.ja) x.classList.add("on"); });
    if (ok) vtState.score++; else vtState.missed.push(wd);
    recordStat(vtState.uni, "英語", "単語テスト", ok);
    // 結果を保存（間違えた単語は記録し、正解した単語は「覚えていない」から外す）
    const res = vtResults(); const r = res[vtState.uni] || { plays: 0, best: 0, last: null, wrong: {} };
    r.wrong = r.wrong || {};
    if (ok) delete r.wrong[wd.en.toLowerCase()]; else r.wrong[wd.en.toLowerCase()] = (r.wrong[wd.en.toLowerCase()] || 0) + 1;
    res[vtState.uni] = r; lsSet("ghVocabTest.v1", res);
    $("#vt-fb").innerHTML = ok ? `<span class="mark-ok">○ 正解！</span>` : `<span class="mark-ng">× 正解は「${esc(wd.ja)}」</span>`;
    if (wd.ex) $("#vt-fb").innerHTML += `<div class="muted">${esc(wd.ex)}</div>`;
    const nx = document.createElement("button"); nx.className = "big-btn";
    nx.textContent = vtState.idx + 1 < vtState.qs.length ? "次の単語 →" : "結果を見る";
    nx.addEventListener("click", () => { vtState.idx++; vtState.answered = false; if (vtState.idx >= vtState.qs.length) finishVocabTest(); else renderVtQ(); });
    $("#vt-after").appendChild(nx);
  }));
}
async function finishVocabTest() {
  const host = $("#vt-play"); if (!host || !vtState) return;
  const { uni, qs, score, missed } = vtState;
  const res = vtResults(); const r = res[uni] || { plays: 0, best: 0, last: null, wrong: {} };
  r.plays = (r.plays || 0) + 1;
  r.last = { score, total: qs.length, date: todayStr() };
  r.best = Math.max(r.best || 0, score);
  res[uni] = r; lsSet("ghVocabTest.v1", res);
  // 間違えた単語は、収録カードデッキ側でも「まだ」にして復習対象へ混ぜる
  if (missed.length) {
    const map = await vtCardLookup();
    missed.forEach((wd) => { (map[wd.en.toLowerCase()] || []).forEach((deckId) => cardStateSet(deckId, wd.en, "unknown")); });
    drawReviewHome(); drawAlert();
  }
  host.innerHTML = `<div class="score-box"><div class="big">${score} / ${qs.length} 問 正解</div>
    <p class="muted">${esc(uni)}の単語テスト結果を保存しました。${missed.length ? "間違えた単語は「覚えていない単語」に残し、単語カードの復習対象にも入れました。" : "全問正解！この調子。"}</p>
    ${missed.length ? `<div>${missed.map((wd) => `<div class="item"><span class="term">${esc(wd.en)}</span> ${esc(wd.ja)}</div>`).join("")}</div>` : ""}
    <div class="btn-row"><button class="big-btn" id="vt-again">もう一度</button><button class="big-btn sub" id="vt-back">大学を選び直す</button></div></div>`;
  $("#vt-again").addEventListener("click", () => startVocabTest(uni));
  $("#vt-back").addEventListener("click", () => { host.innerHTML = ""; drawVtHome(); });
  vtState = { uni };
  drawVtHome();
}
/* 大学チェック変更時に単語テストの表示も更新 */
const _origRefreshVt = refreshUniDependent;
refreshUniDependent = function () { _origRefreshVt(); drawVtHome(); };
/* 単語テストの初期描画（本体データの読み込みを待つ） */
const vtWait = setInterval(() => {
  if (drillsIndex && $("#vt-home")) { clearInterval(vtWait); drawVtHome(); }
}, 400);
setTimeout(() => clearInterval(vtWait), 20000);

/* ---------- 模試の結果記録と志望校までの距離（おすすめ13） ---------- */
const MOCK_SUBJECTS = ["英語", "数学", "化学", "物理", "生物", "国語"];
const mockGet = () => lsGet("ghMockResults.v1", []);
function mockFullTotals(r) {
  let t = 0, m = 0, any = false;
  MOCK_SUBJECTS.forEach((s) => { const v = (r.subjects || {})[s]; if (v && typeof v.score === "number" && v.max > 0) { t += v.score; m += v.max; any = true; } });
  return any ? { total: t, max: m } : null;
}
function mockScoreTotal(r) {
  let t = 0, any = false;
  MOCK_SUBJECTS.forEach((s) => { const v = (r.subjects || {})[s]; if (v && typeof v.score === "number") { t += v.score; any = true; } });
  return any ? t : null;
}
function parseMinScore(pd) {
  if (!pd || !pd.minScore) return null;
  const m = String(pd.minScore).match(/([\d.]+)\s*点\s*／\s*([\d.]+)\s*点/);
  return m ? { min: parseFloat(m[1]), full: parseFloat(m[2]) } : null;
}
function latestFullMock() {
  const list = mockGet().filter((r) => mockFullTotals(r));
  if (!list.length) return null;
  return list.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id))).slice(-1)[0];
}
function mockLowSubjects() {
  const agg = {};
  mockGet().forEach((r) => MOCK_SUBJECTS.forEach((s) => { const v = (r.subjects || {})[s]; if (v && typeof v.score === "number" && v.max > 0) { agg[s] = agg[s] || { sc: 0, mx: 0 }; agg[s].sc += v.score; agg[s].mx += v.max; } }));
  return Object.keys(agg).filter((s) => agg[s].mx > 0 && agg[s].sc / agg[s].mx < 0.6).map((s) => ({ subject: s, rate: agg[s].sc / agg[s].mx }));
}
function drawMock() {
  const host = $("#mock-view"); if (!host) return;
  const list = mockGet().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)));
  let html = "";
  /* 距離表示 */
  const latest = latestFullMock();
  html += `<h3 class="group-title">🎯 志望校までの距離（目安）</h3>`;
  if (!latest) {
    html += `<p class="muted">科目ごとの得点と<b>満点</b>を入力した模試を記録すると、ここに選んだ大学の合格最低点までの距離（目安）が出ます。</p>`;
  } else {
    const ft = mockFullTotals(latest);
    const rate = ft.total / ft.max;
    html += `<p class="muted">最新の模試「${esc(latest.name)}」（${esc(latest.date)}、満点を入れた科目の合計 ${ft.total}／${ft.max} 点＝得点率 ${Math.round(rate * 100)}%）をもとに、本番の合格最低点へ単純換算した目安です。模試と本番は難しさも配点も違うので、ピッタリの予測ではありません。</p>`;
    ALL_UNIS.filter(uniOn).forEach((uni) => {
      const pd = (F.passData || {})[uni];
      const parsed = parseMinScore(pd);
      if (parsed) {
        const equiv = Math.round(rate * parsed.full);
        const diff = equiv - parsed.min;
        html += `<div class="mock-dist"><b>${esc(uni)}</b>：合格最低点 ${parsed.min}点／${parsed.full}点（${esc(pd.year || "")}・大学公式）に対して、換算すると約 <b>${equiv} 点</b> 相当 → ${diff >= 0 ? `<b>約${diff}点 上回っている</b>（目安）` : `<b>あと約${-diff}点</b>（目安）`}</div>`;
      } else if (pd) {
        html += `<div class="mock-dist"><b>${esc(uni)}</b>：合格最低点が点数形式で公表されていないため、距離は表示できません（大学まとめに公式の公表内容があります）。</div>`;
      } else {
        html += `<div class="mock-dist"><b>${esc(uni)}</b>：合格最低点データがありません。</div>`;
      }
    });
  }
  /* 推移グラフ（得点率） */
  const gpts = mockGet().filter((r) => mockFullTotals(r)).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
  if (gpts.length >= 2) {
    const W = 640, H = 200, P = 34;
    const xs = (i) => P + (W - 2 * P) * i / (gpts.length - 1);
    const ys = (v) => H - P - (H - 2 * P) * v / 100;
    const line = gpts.map((r, i) => { const t = mockFullTotals(r); return `${xs(i)},${ys(Math.round(t.total / t.max * 100))}`; }).join(" ");
    html += `<h3 class="group-title">📈 模試の得点率の推移</h3><div class="graph-wrap"><svg width="${W}" height="${H}" style="max-width:100%">
      ${[0, 50, 100].map((v) => `<line x1="${P}" y1="${ys(v)}" x2="${W - P}" y2="${ys(v)}" stroke="#f0e3cd" stroke-width="1.5"/><text x="2" y="${ys(v) + 4}" font-size="11" fill="#7a7264">${v}%</text>`).join("")}
      <polyline points="${line}" fill="none" stroke="#33526b" stroke-width="2.5"/>
      ${gpts.map((r, i) => { const t = mockFullTotals(r); const pct = Math.round(t.total / t.max * 100); return `<circle cx="${xs(i)}" cy="${ys(pct)}" r="4" fill="#a8503c"><title>${esc(r.date)} ${esc(r.name)} ${pct}%</title></circle>`; }).join("")}
      <text x="${P}" y="${H - 8}" font-size="11" fill="#7a7264">${esc(gpts[0].date)}</text>
      <text x="${W - P - 70}" y="${H - 8}" font-size="11" fill="#7a7264">${esc(gpts[gpts.length - 1].date)}</text></svg></div>`;
  }
  /* 記録フォーム */
  html += `<h3 class="group-title">✏️ 模試の結果を記録する</h3>
  <div class="mock-form">
    <div class="filters" style="margin:0">
      <label>日付 <input type="date" id="mock-date" value="${todayStr()}"></label>
      <label>模試名 <input type="text" id="mock-name" placeholder="例：第3回 全統共通テスト模試"></label>
      <label>偏差値（任意） <input type="number" id="mock-dev" step="0.1" min="0" max="100" style="width:90px"></label>
      <label>志望校判定（任意） <select id="mock-judge"><option value="">未入力</option><option>A</option><option>B</option><option>C</option><option>D</option><option>E</option></select></label>
    </div>
    <div class="mock-subj-grid">
      ${MOCK_SUBJECTS.map((s) => `<div class="mock-subj"><b>${s}</b><div class="row"><input type="number" min="0" data-mock-score="${s}" placeholder="得点"> ／ <input type="number" min="0" data-mock-max="${s}" placeholder="満点"> 点</div></div>`).join("")}
    </div>
    <div class="btn-row"><button class="big-btn" id="mock-save">模試の結果を保存</button></div>
    <p class="muted">科目は受けた分だけでOKです。距離の目安を出すには満点も入れてください。</p>
  </div>`;
  /* 記録一覧 */
  html += `<h3 class="group-title">🗂 これまでの模試（${list.length}件）</h3>`;
  if (!list.length) html += `<p class="muted">まだ記録がありません。</p>`;
  html += list.map((r) => {
    const ft = mockFullTotals(r), st = mockScoreTotal(r);
    const subs = MOCK_SUBJECTS.filter((s) => r.subjects && r.subjects[s] && typeof r.subjects[s].score === "number")
      .map((s) => `${s} ${r.subjects[s].score}${r.subjects[s].max ? "／" + r.subjects[s].max : ""}`).join(" ・ ");
    return `<div class="mock-row"><span class="grow"><b>${esc(r.date)} ${esc(r.name)}</b><br><span class="muted">${esc(subs)}${st != null ? ` ／ 合計 ${st} 点` : ""}${ft ? `（満点つき科目 ${ft.total}／${ft.max}＝${Math.round(ft.total / ft.max * 100)}%）` : ""}${r.deviation != null ? ` ／ 偏差値 ${r.deviation}` : ""}${r.judge ? ` ／ 判定 ${esc(r.judge)}` : ""}</span></span><button class="chip-btn" data-mockdel="${esc(r.id)}">削除</button></div>`;
  }).join("");
  host.innerHTML = html;
  const save = $("#mock-save");
  if (save) save.addEventListener("click", () => {
    const subjects = {};
    let any = false;
    MOCK_SUBJECTS.forEach((s) => {
      const scEl = $(`[data-mock-score="${s}"]`, host), mxEl = $(`[data-mock-max="${s}"]`, host);
      const sc = scEl && scEl.value !== "" ? parseFloat(scEl.value) : null;
      const mx = mxEl && mxEl.value !== "" ? parseFloat(mxEl.value) : null;
      if (sc != null && !isNaN(sc)) { subjects[s] = { score: sc, max: mx != null && !isNaN(mx) && mx > 0 ? mx : null }; any = true; }
    });
    if (!any) { alert("少なくとも1科目の得点を入力してください"); return; }
    const dev = parseFloat($("#mock-dev").value);
    const rec = { id: "mk" + Date.now(), date: $("#mock-date").value || todayStr(), name: $("#mock-name").value.trim() || "模試", subjects, deviation: isNaN(dev) ? null : dev, judge: $("#mock-judge").value || null };
    const all = mockGet(); all.push(rec); lsSet("ghMockResults.v1", all);
    drawMock(); drawWeakDrillInfo();
  });
  $$("[data-mockdel]", host).forEach((b) => b.addEventListener("click", () => { lsSet("ghMockResults.v1", mockGet().filter((r) => r.id !== b.dataset.mockdel)); drawMock(); drawWeakDrillInfo(); }));
}

/* ---------- 弱点ドリルの自動生成（おすすめ14） ---------- */
const weakDrillsGet = () => lsGet("ghWeakDrills.v1", []);
const CALC_BY_TOPIC = {
  "数と式": ["因数分解", "二次方程式（整数解）"], "因数分解": ["因数分解"], "二次関数": ["二次方程式（整数解）"],
  "数列": ["等差数列の和"], "ベクトル": ["ベクトルの内積"], "指数・対数": ["対数計算"], "指数対数": ["対数計算"],
  "物質量": ["物質量（質量→mol）"], "濃度": ["質量パーセント濃度", "モル濃度"], "酸と塩基": ["pH（強酸）", "中和滴定"],
};
function weakTopicRows() {
  const st = statsGet(); const agg = {};
  Object.keys(st).forEach((k) => { const [, subject, topic] = k.split("|"); if (!subject || !topic) return; const key = subject + "|" + topic; agg[key] = agg[key] || { c: 0, t: 0, subject, topic }; agg[key].c += st[k].c; agg[key].t += st[k].t; });
  return Object.values(agg).filter((r) => r.t >= 2).sort((a, b) => (a.c / a.t) - (b.c / b.t) || b.t - a.t);
}
/* レジューム時などに読み込めない問題（自動生成ドリル等）は静かに外す */
const _origResolveQItem = resolveQItem;
resolveQItem = async function (desc) { try { return await _origResolveQItem(desc); } catch (e) { return null; } };
function drawWeakDrillInfo() {
  const view = $("#weakdrill-view"); if (!view) return;
  const weak = weakTopicRows().filter((r) => r.c / r.t < 0.8).slice(0, 5);
  const low = mockLowSubjects();
  const res = vtResults(); let wrongWords = 0;
  Object.values(res).forEach((r) => { wrongWords += Object.keys((r && r.wrong) || {}).length; });
  const unk = unknownCards().length;
  let html = "";
  if (weak.length) html += `<p>いまの弱点（正答率が低い順）：${weak.map((w) => `<b>${esc(w.subject)}「${esc(w.topic)}」${Math.round(w.c / w.t * 100)}%</b>（${w.c}/${w.t}問）`).join(" ／ ")}</p>`;
  else html += `<p class="muted">弱点データはまだ少ないです。ドリルやチェッカーを解くと、単元ごとの正答率から弱点ドリルを作れるようになります。</p>`;
  const extras = [];
  if (low.length) extras.push(`模試で低かった科目：${low.map((l) => `${esc(l.subject)} ${Math.round(l.rate * 100)}%`).join("・")}`);
  if (wrongWords) extras.push(`単語テストで覚えていない単語：${wrongWords}語`);
  if (unk) extras.push(`カードの「まだ」：${unk}件`);
  if (extras.length) html += `<p class="muted">${extras.join(" ／ ")} も材料に入ります。</p>`;
  view.innerHTML = html;
  const hist = $("#weakdrill-history");
  if (hist) {
    const h = weakDrillsGet().slice(-5).reverse();
    hist.innerHTML = h.length ? `<p class="muted">生成履歴：${h.map((x) => `${esc(x.date)} ${x.count}問（${x.topics.map(esc).join("・") || "弱点全般"}）`).join(" ／ ")}</p>` : "";
  }
}
async function makeWeakDrill() {
  const view = $("#weakdrill-view");
  if (view) view.innerHTML = `<p class="muted">弱点ドリルを作成中…</p>`;
  const weak = weakTopicRows().filter((r) => r.c / r.t < 0.8 && !/^大問/.test(r.topic)).slice(0, 5);
  const lowSubjs = mockLowSubjects();
  const used = new Set();
  const pools = [];
  const pushDesc = (arr, d) => { const k = d.drillId + ":" + d.idx; if (used.has(k)) return; used.add(k); arr.push(d); };
  /* 1) 弱い単元 → 既存ドリルバンク（topic-drills.json の単元対応） */
  for (const w of weak) {
    const ids = (F.topicDrills || {})[w.topic] || [];
    const descs = [];
    for (const id of ids) {
      const meta = (drillsIndex || []).find((d) => d.id === id);
      if (!meta || meta.mode !== "quiz") continue;
      let data; try { data = await getDrill(id); } catch (e) { continue; }
      (data.items || data.drills || []).forEach((it, idx) => { if (it && it.topic === w.topic) pushDesc(descs, { src: "drill", drillId: id, idx, uni: meta.uni || "両方", subject: w.subject, topic: w.topic }); });
    }
    if (descs.length) { descs.sort(() => Math.random() - 0.5); pools.push({ subject: w.subject, topic: w.topic, descs }); }
  }
  /* 2) 模試で低かった科目（単元データでカバーできていない科目は科目全体から） */
  for (const ls of lowSubjs) {
    if (pools.some((p) => p.subject === ls.subject)) continue;
    const descs = [];
    for (const meta of (drillsIndex || []).filter((d) => d.subject === ls.subject && d.mode === "quiz")) {
      let data; try { data = await getDrill(meta.id); } catch (e) { continue; }
      (data.items || data.drills || []).forEach((it, idx) => { if (it) pushDesc(descs, { src: "drill", drillId: meta.id, idx, uni: meta.uni || "両方", subject: ls.subject, topic: it.topic || ls.subject }); });
    }
    if (descs.length) { descs.sort(() => Math.random() - 0.5); pools.push({ subject: ls.subject, topic: "科目全体", descs }); }
  }
  /* ラウンドロビンで最大10問 */
  const picked = [];
  let progressed = true;
  while (picked.length < 10 && progressed) {
    progressed = false;
    for (const p of pools) { if (picked.length >= 10) break; if (p.descs.length) { picked.push(p.descs.shift()); progressed = true; } }
  }
  const covered = new Set(pools.map((p) => p.subject + "|" + p.topic));
  /* 3) バンクに問題がない弱点単元は、計算ドリル自動生成で作れる分だけ補う */
  const genItems = [], genDescs = [];
  for (const w of weak) {
    if (covered.has(w.subject + "|" + w.topic)) continue;
    const kinds = CALC_BY_TOPIC[w.topic];
    if (!kinds) continue;
    let made = 0;
    for (const kind of kinds) {
      if (made >= 2 || picked.length + genDescs.length >= 10) break;
      const g = calcGen(w.subject, kind);
      if (g) { genItems.push({ question: g.q, answer: g.a, explanation: "自動生成の計算問題です（答えは生成時に検算しています）。", topic: w.topic }); genDescs.push({ src: "drill", drillId: "自動生成ドリル", idx: genItems.length - 1, uni: "両方", subject: w.subject, topic: w.topic }); made++; }
    }
    if (made) covered.add(w.subject + "|" + w.topic);
  }
  if (genItems.length) { drillCache["自動生成ドリル"] = { items: genItems }; picked.push(...genDescs); }
  /* 4) 足りない分は「まだ」のカード（単語テストの覚えていない単語を含む）で補う */
  let cardCount = 0;
  if (picked.length < 10 && unknownCards().length) {
    await preloadCardDecks();
    const cards = unknownCardDescriptors(Math.min(3, 10 - picked.length));
    cardCount = cards.length;
    picked.push(...cards);
    if (cardCount) covered.add("英語|単語テスト");
  }
  const uncovered = weak.filter((w) => !covered.has(w.subject + "|" + w.topic)).map((w) => `${w.subject}「${w.topic}」`);
  const histRec = { id: "wd" + Date.now(), date: todayStr(), topics: [...covered].map((k) => k.split("|")[1]), count: picked.length, uncovered };
  const histAll = weakDrillsGet(); histAll.push(histRec); lsSet("ghWeakDrills.v1", histAll.slice(-20));
  drawWeakDrillInfo();
  if (view && uncovered.length) view.innerHTML += `<p class="muted">※ ${uncovered.map(esc).join("、")} は、収録ドリルにも自動生成にも材料がないため、今回のドリルには入れられませんでした。</p>`;
  if (!picked.length) {
    if (view) view.innerHTML += `<p class="muted">作れるドリルがありませんでした。まず通常のドリルやチェッカーを解いて記録をためると、弱点ドリルを作れます。</p>`;
    return;
  }
  startSession(picked.slice(0, 10), "🎯 弱点ドリル");
}

/* ---------- 過去問 消化率マップ（おすすめ34） ---------- */
function ckHistBySet() {
  let hist = []; try { hist = JSON.parse(localStorage.getItem("ghCkHistory.v1") || "[]"); } catch (e) {}
  const bySet = {};
  hist.forEach((h) => { if (!h || !h.setId) return; const cur = bySet[h.setId]; if (!cur) bySet[h.setId] = { count: 1, pct: h.pct, date: h.date }; else { cur.count++; cur.pct = h.pct; cur.date = h.date; } });
  return bySet;
}
const XMAP_SUBJ_ORDER = ["英語", "数学", "化学", "物理", "生物", "国語"];
function drawExamMap() {
  const host = $("#exammap-view"); if (!host || !catalog) return;
  const bySet = ckHistBySet();
  const unis = ALL_UNIS.filter(uniOn);
  if (!unis.length) { host.innerHTML = `<p class="muted">大学が選ばれていません。「大学を選ぶ」でチェックしてください。</p>`; return; }
  let totalAll = 0, doneAll = 0, html = "";
  unis.forEach((uni) => {
    const sets = catalog.filter((c) => c.uni === uni);
    if (!sets.length) return;
    const done = sets.filter((c) => bySet[c.id]).length;
    totalAll += sets.length; doneAll += done;
    const rate = Math.round(done / sets.length * 100);
    const years = [...new Set(sets.map((c) => c.year))].sort((a, b) => b - a);
    const subjs = XMAP_SUBJ_ORDER.filter((s) => sets.some((c) => c.subject === s))
      .concat([...new Set(sets.map((c) => c.subject))].filter((s) => !XMAP_SUBJ_ORDER.includes(s)));
    html += `<h3 class="group-title">${esc(uni)} <span class="xmap-rate">${done} / ${sets.length} セット消化（${rate}%）</span></h3><div class="xmap-wrap"><table class="xmap"><tr><th>年度</th>${subjs.map((s) => `<th>${esc(s)}</th>`).join("")}</tr>`;
    years.forEach((y) => {
      html += `<tr><th>${y}</th>` + subjs.map((s) => {
        const cell = sets.filter((c) => c.year === y && c.subject === s);
        if (!cell.length) return `<td></td>`;
        return `<td>` + cell.map((c) => {
          const h = bySet[c.id];
          const label = esc((c.examType || "過去問") + (c.examDate ? " " + String(c.examDate).slice(5) : "") + (c.selfMade ? "（自作）" : ""));
          if (h) return `<button class="xmap-chip done${h.pct >= 80 ? "" : " mid"}" data-xset="${c.id}">✓ ${label}<small>最新 ${h.pct}% ・ ${h.count}回 ・ ${esc(h.date || "")}</small></button>`;
          return `<button class="xmap-chip" data-xset="${c.id}">${label}<small>未着手 ・ ${c.count}問</small></button>`;
        }).join("") + `</td>`;
      }).join("") + `</tr>`;
    });
    html += `</table></div>`;
  });
  const allRate = totalAll ? Math.round(doneAll / totalAll * 100) : 0;
  host.innerHTML = `<p><b>全体の消化率：${doneAll} / ${totalAll} セット（${allRate}%）</b>（選んだ大学のみ）</p>` + html;
  $$("[data-xset]", host).forEach((b) => b.addEventListener("click", () => { gotoTab("checker"); openSet(b.dataset.xset); }));
}
/* ---------- おすすめ13・14・34 の初期化と大学チェック連動 ---------- */
const _origRefresh3414 = refreshUniDependent;
refreshUniDependent = function () { _origRefresh3414(); drawMock(); drawWeakDrillInfo(); drawExamMap(); drawExamKit(); };
(() => {
  const mb = $("#weakdrill-make"); if (mb) mb.addEventListener("click", makeWeakDrill);
  const jump = $("#examkit-jump"); if (jump) jump.addEventListener("click", () => { const c = $("#examkit-card"); if (c) c.scrollIntoView({ behavior: "smooth" }); });
  const wait2 = setInterval(() => {
    if (catalog && drillsIndex && $("#mock-view")) {
      clearInterval(wait2);
      drawMock(); drawWeakDrillInfo(); drawExamMap(); drawExamKit();
      setTimeout(() => drawMock(), 2500);
    }
  }, 400);
  setTimeout(() => clearInterval(wait2), 20000);
})();

/* ---------- 入試当日の持ち物・交通チェックリスト（おすすめ47） ---------- */
const EXAMKIT_ITEMS = ["受験票", "筆記用具（鉛筆・シャープペン・消しゴム）", "時計（腕時計）", "学生証・身分証", "昼食", "飲み物", "防寒具・上着", "交通費・ICカード", "ハンカチ・ティッシュ", "現金（少し）", "マスク"];
function examKitState() {
  const s = lsGet("ghExamKit.v1", null);
  if (!s || s.date !== todayStr()) return { date: todayStr(), checks: {} };
  return s;
}
function drawExamKit() {
  const host = $("#examkit-view"); if (!host || !schedulesData) return;
  const unis = ALL_UNIS.filter(uniOn);
  if (!unis.length) { host.innerHTML = `<p class="muted">大学が選ばれていません。「大学を選ぶ」でチェックしてください。</p>`; return; }
  const st = examKitState();
  host.innerHTML = unis.map((uni) => {
    const u = schedulesData.universities.find((x) => x.name === uni);
    let next = null;
    if (u) u.rounds.forEach((r) => (r.exams || []).forEach((e) => { const d = daysToStr(e); if (d >= 0 && (!next || d < next.days)) next = { round: r.name, date: e, days: d }; }));
    const checks = st.checks[uni] || {};
    const srcUrl = u && /^https?:\/\//.test(u.source || "") ? u.source : null;
    const ocUrl = !srcUrl && F.uniInfo && F.uniInfo[uni] && F.uniInfo[uni].openCampus ? F.uniInfo[uni].openCampus.url : null;
    return `<div class="item"><span class="term">${esc(uni)}</span>
      <div class="muted">${next ? `次の試験：${esc(next.round)}（${fmtDate(next.date)}）あと ${next.days} 日` : "今後の試験日程は収録データにありません"}</div>
      <div><b>持ち物</b>（今日の分だけチェックできます。日が変わると自動でリセットされます）</div>
      ${EXAMKIT_ITEMS.map((label, i) => `<label class="check-row"><input type="checkbox" data-kit="${esc(uni)}:${i}"${checks[i] ? " checked" : ""}><span>${esc(label)}</span></label>`).join("")}
      <div style="margin-top:6px"><b>交通</b>：会場までのアクセス（最寄り駅・行き方）は、このアプリに確認済みの情報を収録していません。${srcUrl ? `<a href="${esc(srcUrl)}" target="_blank" rel="noopener">大学公式の入試情報ページ</a>と受験票の案内で確認してね。` : ocUrl ? `<a href="${esc(ocUrl)}" target="_blank" rel="noopener">大学公式ページ</a>と受験票の案内で確認してね。` : "大学公式サイトのアクセス案内と受験票の案内で確認してね。"}</div>
    </div>`;
  }).join("");
  $$("[data-kit]", host).forEach((cb) => cb.addEventListener("change", () => {
    const [uni, i] = cb.dataset.kit.split(":");
    const s = examKitState(); s.checks[uni] = s.checks[uni] || {}; s.checks[uni][i] = cb.checked; lsSet("ghExamKit.v1", s);
  }));
}
