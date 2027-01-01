"use strict";
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
async function loadJson(url) { const r = await fetch(url); if (!r.ok) throw new Error(url); return r.json(); }
const SUBJ_CLASS = { "数学": "c-math", "化学": "c-chem", "英語": "c-eng", "国語": "c-jpn" };

/* ---------- タブ ---------- */
function gotoTab(name) {
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  $$(".pane").forEach((p) => p.classList.toggle("hidden", p.id !== "pane-" + name));
  window.scrollTo({ top: 0 });
}
$$("#tabs button").forEach((b) => b.addEventListener("click", () => gotoTab(b.dataset.tab)));
$$("[data-goto]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); gotoTab(a.dataset.goto); }));

/* ---------- カウントダウン（大学選択式） ---------- */
function daysTo(y, m, d) {
  const now = new Date(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const t = new Date(y, m - 1, d); return Math.round((t - today) / 86400000);
}
function daysToStr(s) { const p = s.split("-").map(Number); return daysTo(p[0], p[1], p[2]); }
function fmtDate(s) { if (!s) return ""; const p = s.split("-").map(Number); return p[1] + "/" + p[2]; }
let schedulesData = null;
function roundKey(r) {
  // 次に来る「出願締切」または「試験日」までの日数を返す。終わった日程は null
  if (r.appEnd && daysToStr(r.appEnd) >= 0) return { days: daysToStr(r.appEnd), label: "出願締切まで" };
  const up = (r.exams || []).filter((e) => daysToStr(e) >= 0);
  if (up.length) return { days: daysToStr(up[0]), label: "試験日まで" };
  return null;
}
function drawCountdowns() {
  const host = $("#countdowns");
  if (!host || !schedulesData) return;
  const cards = [];
  schedulesData.universities.forEach((u) => {
    if (!uniOn(u.name)) return;
    u.rounds.forEach((r) => { const k = roundKey(r); if (k) cards.push({ uni: u.name, round: r, key: k }); });
  });
  cards.sort((a, b) => a.key.days - b.key.days);
  if (!cards.length) {
    host.innerHTML = `<p class="muted">表示できる日程がありません。「🎓 大学を選ぶ」で大学をチェックしてください。</p>`;
    return;
  }
  host.innerHTML = cards.map((c) => {
    const r = c.round;
    const app = r.appStart ? `出願 ${fmtDate(r.appStart)}〜${fmtDate(r.appEnd)}` : "出願期間は公式サイトで確認";
    const ex = `試験 ${(r.exams || []).map(fmtDate).join("・")}`;
    const res = r.result ? ` ／ 発表 ${fmtDate(r.result)}` : "";
    const main = c.key.days > 0 ? `あと ${c.key.days} 日` : "今日！";
    return `<div class="cd"><div class="cd-name">${esc(c.uni)} ${esc(r.name)}</div><div class="cd-days">${c.key.label} ${main}</div><div class="cd-sub">${app} ／ ${ex}${res}</div></div>`;
  }).join("");
}
loadJson("data/exam-schedules.json").then((d) => { schedulesData = d; drawCountdowns(); }).catch(() => {
  const host = $("#countdowns");
  if (host) host.innerHTML = `<p class="muted">日程データを読み込めませんでした。</p>`;
});

/* ---------- 大学チェックボックス ---------- */
const ALL_UNIS = ["近畿大学", "大阪工業大学", "摂南大学", "龍谷大学", "神戸学院大学",
  "甲南大学", "京都産業大学", "追手門学院大学", "桃山学院大学", "神戸薬科大学",
  "大阪医科薬科大学", "京都薬科大学", "大阪大谷大学", "大阪産業大学", "大和大学",
  "京都橘大学", "京都先端科学大学"];
const OLD_UNIS = ["近畿大学", "大阪工業大学", "摂南大学", "龍谷大学", "神戸学院大学"];
let uniChecks = ALL_UNIS.slice();
try {
  const saved = JSON.parse(localStorage.getItem("ghUniChecks.v1") || "null");
  if (Array.isArray(saved)) {
    // 旧形式（ONリスト）：旧5大学のOFF選択だけ引き継ぎ、新規大学は初期ON
    uniChecks = ALL_UNIS.filter((u) => !OLD_UNIS.includes(u) || saved.includes(u));
  } else if (saved && Array.isArray(saved.off)) {
    uniChecks = ALL_UNIS.filter((u) => !saved.off.includes(u));
  }
} catch (e) {}
const uniOn = (u) => uniChecks.includes(u);
function saveUniChecks() { try { localStorage.setItem("ghUniChecks.v1", JSON.stringify({ off: ALL_UNIS.filter((u) => !uniChecks.includes(u)) })); } catch (e) {} }
function initUniChecks() {
  const host = $("#uni-checks");
  if (!host) return;
  host.innerHTML = ALL_UNIS.map((u) =>
    `<label class="uni-check"><input type="checkbox" data-uni="${esc(u)}"${uniOn(u) ? " checked" : ""}> ${esc(u)}</label>`).join("");
  $$("input[data-uni]", host).forEach((cb) => cb.addEventListener("change", () => {
    uniChecks = $$("input[data-uni]", host).filter((x) => x.checked).map((x) => x.dataset.uni);
    saveUniChecks();
    refreshUniDependent();
  }));
}
function refreshUniDependent() {
  if (drillsIndex) drawStudyList();
  if (catalog) { rebuildUniSelect("#ck-uni"); fillYears(); }
  if (explIndex) { rebuildUniSelect("#ex-uni"); fillExplSubjects(); }
  if (enhIndex) { rebuildUniSelect("#enh-uni"); fillEnhSets(); }
  if (refIndex) drawTrendList();
  if (unisData) drawUnis();
  if (schedulesData) drawCountdowns();
}
function rebuildUniSelect(sel) {
  const el = $(sel);
  if (!el) return;
  const prev = el.value;
  const opts = ALL_UNIS.filter(uniOn);
  el.innerHTML = opts.map((u) => `<option>${esc(u)}</option>`).join("");
  if (opts.includes(prev)) el.value = prev;
}
const NO_UNI_MSG = `<p class="muted">大学が選ばれていません。上の「大学を選ぶ」でチェックを入れてください。</p>`;

/* ---------- 学習ドリル ---------- */
let drillsIndex = null;
function drillRecord() { try { return JSON.parse(localStorage.getItem("ghDrillRecord.v1") || "{}"); } catch (e) { return {}; } }
function saveDrillRecord(id, correct, total) {
  const r = drillRecord(); const now = new Date();
  r[id] = { date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`, correct, total };
  try { localStorage.setItem("ghDrillRecord.v1", JSON.stringify(r)); } catch (e) {}
}
function drawStudyList() {
  const recs = drillRecord();
  const visible = drillsIndex.filter((d) => d.uni === "両方" || uniOn(d.uni));
  const groups = {};
  visible.forEach((d) => { (groups[d.group] = groups[d.group] || []).push(d); });
  const host = $("#study-list");
  host.innerHTML = Object.keys(groups).map((g) =>
    `<h3 class="group-title">${esc(g)}</h3><div class="cards">` +
    groups[g].map((d) => {
      const rec = recs[d.id];
      const recHtml = rec ? `<div class="m rec">前回 ${esc(rec.date)}：${rec.total ? `${rec.correct} / ${rec.total} 問正解` : "学習済み"}</div>` : "";
      return `<button class="card-link ${SUBJ_CLASS[d.subject] || ""}" data-drill="${d.id}">
         <div class="t">${esc(d.title)}</div><div class="m">${esc(d.subject)} ・ ${d.count}問</div>${recHtml}
       </button>`;
    }).join("") + "</div>").join("") || (uniChecks.length ? `<p class="muted">この大学のドリルはありません。</p>` : NO_UNI_MSG);
  $$("[data-drill]", host).forEach((b) => b.addEventListener("click", () => openDrill(b.dataset.drill)));
}
async function initStudy() {
  drillsIndex = await loadJson("data/drills-index.json");
  drawStudyList();
}
async function openDrill(id) {
  const meta = drillsIndex.find((d) => d.id === id);
  const data = await loadJson("data/drills/" + id + ".json");
  $("#study-list").classList.add("hidden");
  const host = $("#study-play");
  host.classList.remove("hidden");
  const back = `<button class="big-btn sub" id="drill-back">← ドリル一覧へ</button>`;
  if (meta.mode === "quiz") renderQuiz(host, meta, data.items, back);
  else if (meta.mode === "cards") { saveDrillRecord(meta.id, null, null); renderCards(host, meta, data.cards, back); }
  else if (meta.mode === "points") { saveDrillRecord(meta.id, null, null); renderPoints(host, meta, data.points, back); }
  else renderReveal(host, meta, data.drills, back);
  $("#drill-back").addEventListener("click", () => { host.classList.add("hidden"); host.innerHTML = ""; $("#study-list").classList.remove("hidden"); drawStudyList(); });
  window.scrollTo({ top: 0 });
}
function renderQuiz(host, meta, items, back) {
  const state = { answered: new Set(), correct: 0 };
  host.innerHTML = `<div class="card"><h2>${esc(meta.title)}</h2><p class="muted">${items.length}問 ・ 選択肢をタップするとその場で答え合わせ</p><div class="drill-status" id="drill-status"></div>` +
    items.map((it, i) => `<div class="q"><span class="q-no">${i + 1}</span> <span class="src">${esc(it.topic || "")}</span>
      <div class="q-text">${esc(it.question)}</div>
      <ol class="choices">${(it.choices || []).map((c) => `<li><button data-q="${i}" data-c="${esc(c)}">${esc(c)}</button></li>`).join("")}</ol>
      <div class="feedback" id="fb-${i}"></div></div>`).join("") + back + "</div>";
  const upd = () => {
    const el = $("#drill-status");
    if (el) el.textContent = state.answered.size ? `回答済み ${state.answered.size} / ${items.length} 問 ・ 正解 ${state.correct} 問（記録に保存中）` : "";
    if (state.answered.size) saveDrillRecord(meta.id, state.correct, items.length);
  };
  $$("button[data-q]", host).forEach((b) => b.addEventListener("click", () => {
    const i = +b.dataset.q, it = items[i], fb = $("#fb-" + i);
    const right = b.dataset.c === it.answer;
    if (!state.answered.has(i)) { state.answered.add(i); if (right) state.correct++; }
    $$(`button[data-q="${i}"]`, host).forEach((x) => {
      x.classList.toggle("right", x.dataset.c === it.answer);
      x.classList.toggle("wrong", x === b && !right);
    });
    fb.innerHTML = right
      ? `<span class="mark-ok">○ 正解！</span> ${esc(it.explanation || "")}`
      : `<span class="mark-ng">× 正解は「${esc(it.answer)}」</span> ${esc(it.explanation || "")}`;
    upd();
  }));
}
function renderReveal(host, meta, drills, back) {
  const state = { answered: new Set(), correct: 0, opened: new Set() };
  const hasChoices = drills.some((d) => d.choices);
  const upd = () => {
    const el = $("#drill-status");
    const done = state.answered.size + state.opened.size;
    if (el) el.textContent = done ? (hasChoices ? `進み具合 ${done} / ${drills.length} 問 ・ 正解 ${state.correct} 問（記録に保存中）` : `進み具合 ${done} / ${drills.length} 問（記録に保存中）`) : "";
    if (done) saveDrillRecord(meta.id, hasChoices ? state.correct : null, hasChoices ? drills.length : null);
  };
  host.innerHTML = `<div class="card"><h2>${esc(meta.title)}</h2><p class="muted">${drills.length}問 ・ 選択肢がある問題はタップで答え合わせ、ない問題は「答えを見る」</p><div class="drill-status" id="drill-status"></div>` +
    drills.map((d, i) => {
      let h = `<div class="q"><span class="q-no">${i + 1}</span> <span class="src">${esc(d.source || "")}</span>`;
      if (d.passage) h += `<div class="passage">${esc(d.passage)}</div>`;
      if (d.words) h += `<div class="words">${d.words.map((w) => `<span class="word">${esc(w)}</span>`).join("")}</div>`;
      if (d.sentence) h += `<div class="q-text">${esc(d.sentence)}</div>`;
      if (d.choices) {
        h += `<ol class="choices">${d.choices.map((c) => `<li><button data-q="${i}" data-c="${esc(c)}">${esc(c)}</button></li>`).join("")}</ol><div class="feedback" id="fb-${i}"></div>`;
      } else {
        const extra = [d.hint ? "ヒント：" + d.hint : "", d.reason || d.explanation || "", d.translation ? "訳：" + d.translation : ""].filter(Boolean).join("\n");
        h += `<details class="ans"><summary>答えを見る</summary><div class="ans-body"><b>${esc(d.answer || "")}</b>${extra ? "\n" + esc(extra) : ""}</div></details>`;
      }
      return h + "</div>";
    }).join("") + back + "</div>";
  $$("button[data-q]", host).forEach((b) => b.addEventListener("click", () => {
    const i = +b.dataset.q, d = drills[i], fb = $("#fb-" + i);
    const right = b.dataset.c === d.answer;
    if (!state.answered.has(i)) { state.answered.add(i); if (right) state.correct++; }
    $$(`button[data-q="${i}"]`, host).forEach((x) => {
      x.classList.toggle("right", x.dataset.c === d.answer);
      x.classList.toggle("wrong", x === b && !right);
    });
    const extra = d.reason || d.explanation || "";
    fb.innerHTML = right ? `<span class="mark-ok">○ 正解！</span> ${esc(extra)}`
      : `<span class="mark-ng">× 正解は「${esc(d.answer)}」</span> ${esc(extra)}`;
    upd();
  }));
  $$("details.ans", host).forEach((dt, i) => dt.addEventListener("toggle", () => { if (dt.open) { state.opened.add(i); upd(); } }));
}
function renderCards(host, meta, cards, back) {
  let idx = 0, flipped = false;
  function draw() {
    const c = cards[idx];
    const main = c.en || c.front || "";
    const sub = c.ja || c.back || "";
    host.innerHTML = `<div class="card"><h2>${esc(meta.title)}</h2>
      <p class="muted">${idx + 1} / ${cards.length} ・ カードをタップで答え表示 ${c.tag ? "・ " + esc(c.tag) : ""}</p>
      <div class="flashcard" id="fc"><div class="fc-main">${esc(main)}</div>
      ${flipped ? `<div class="fc-sub">${esc(sub)}${c.example ? "\n" + esc(c.example) : ""}</div>` : `<div class="fc-sub">（タップで答え）</div>`}</div>
      <div class="btn-row"><button class="big-btn sub" id="fc-prev">← 前へ</button>
      <button class="big-btn" id="fc-next">次へ →</button>
      <button class="big-btn sub" id="fc-shuffle">シャッフル</button></div>${back}</div>`;
    $("#fc").addEventListener("click", () => { flipped = !flipped; draw(); });
    $("#fc-prev").addEventListener("click", () => { idx = (idx - 1 + cards.length) % cards.length; flipped = false; draw(); });
    $("#fc-next").addEventListener("click", () => { idx = (idx + 1) % cards.length; flipped = false; draw(); });
    $("#fc-shuffle").addEventListener("click", () => { cards.sort(() => Math.random() - 0.5); idx = 0; flipped = false; draw(); });
    const bk = $("#drill-back"); if (bk) bk.addEventListener("click", () => { host.classList.add("hidden"); host.innerHTML = ""; $("#study-list").classList.remove("hidden"); });
  }
  draw();
}
function renderPoints(host, meta, points, back) {
  host.innerHTML = `<div class="card"><h2>${esc(meta.title)}</h2>` +
    points.map((p) => `<div class="item"><span class="term">${esc(p.title)}</span>
      <div>${esc(p.rule || "")}</div>
      ${p.example_en ? `<div class="muted">${esc(p.example_en)}<br>${esc(p.example_ja || "")}</div>` : ""}
      ${p.pitfall ? `<div class="point-line">⚠ ${esc(p.pitfall)}</div>` : ""}</div>`).join("") + back + "</div>";
}

/* ---------- タイマー ---------- */
let timerSec = 0, timerId = null;
function fmt(sec) { const m = Math.floor(sec / 60), s = sec % 60; return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0"); }
function timerLog() { try { return JSON.parse(localStorage.getItem("ghTimerLog.v1") || "[]"); } catch (e) { return []; } }
function drawTimerLog() {
  const log = timerLog();
  const host = $("#timer-log");
  if (!log.length) { host.innerHTML = `<p class="muted">まだ記録がありません。</p>`; return; }
  const totals = {};
  log.forEach((r) => { totals[r.subject] = (totals[r.subject] || 0) + r.min; });
  const total = Object.values(totals).reduce((a, b) => a + b, 0);
  host.innerHTML = `<p><b>合計 ${total} 分</b>（${Object.keys(totals).map((k) => `${esc(k)} ${totals[k]}分`).join(" ・ ")}）</p>` +
    `<table class="log"><tr><th>日付</th><th>科目</th><th>時間</th></tr>` +
    log.slice(-20).reverse().map((r) => `<tr><td>${esc(r.date)}</td><td>${esc(r.subject)}</td><td>${r.min}分</td></tr>`).join("") + "</table>";
}
$("#timer-toggle").addEventListener("click", () => {
  const btn = $("#timer-toggle");
  if (timerId) {
    clearInterval(timerId); timerId = null; btn.textContent = "スタート";
    if (timerSec >= 5) {
      const log = timerLog();
      const now = new Date();
      log.push({ date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`, subject: $("#timer-subject").value, min: Math.max(1, Math.round(timerSec / 60)) });
      localStorage.setItem("ghTimerLog.v1", JSON.stringify(log));
      drawTimerLog();
    }
    timerSec = 0; $("#timer-face").textContent = "00:00";
  } else {
    timerId = setInterval(() => { timerSec++; $("#timer-face").textContent = fmt(timerSec); }, 1000);
    btn.textContent = "ストップ（記録する）";
  }
});
$("#timer-reset").addEventListener("click", () => { timerSec = 0; $("#timer-face").textContent = "00:00"; });
drawTimerLog();

/* ---------- 過去問チェッカー ---------- */
let catalog = null, pointsData = null, explIndex = null;
const norm = (s) => String(s == null ? "" : s).trim().replace(/[０-９Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).toUpperCase();
async function initChecker() {
  catalog = await loadJson("data/catalog.json");
  explIndex = await loadJson("data/expl-index.json");
  rebuildUniSelect("#ck-uni");
  $("#ck-uni").addEventListener("change", fillYears);
  $("#ck-year").addEventListener("change", fillSubjects);
  $("#ck-subject").addEventListener("change", fillSets);
  fillYears();
}
function fillYears() {
  const uni = $("#ck-uni").value;
  if (!uni) {
    $("#ck-year").innerHTML = ""; $("#ck-subject").innerHTML = "";
    $("#ck-sets").innerHTML = NO_UNI_MSG;
    return;
  }
  const years = [...new Set(catalog.filter((c) => c.uni === uni).map((c) => c.year))].sort((a, b) => b - a);
  $("#ck-year").innerHTML = years.map((y) => `<option>${y}</option>`).join("");
  fillSubjects();
}
function fillSubjects() {
  const uni = $("#ck-uni").value, year = +$("#ck-year").value;
  const subs = [...new Set(catalog.filter((c) => c.uni === uni && c.year === year).map((c) => c.subject))];
  $("#ck-subject").innerHTML = subs.map((s) => `<option>${esc(s)}</option>`).join("");
  fillSets();
}
function fillSets() {
  const uni = $("#ck-uni").value, year = +$("#ck-year").value, subj = $("#ck-subject").value;
  const sets = catalog.filter((c) => c.uni === uni && c.year === year && c.subject === subj);
  $("#ck-sets").innerHTML = sets.map((s) =>
    `<button class="set-btn" data-set="${s.id}"><b>${esc(s.examType || "")}</b>${s.examDate ? " ・ " + esc(s.examDate) : ""}
     <span class="m">${s.count}問</span>${s.pointsKey ? `<span class="chip">配点あり</span>` : ""}${s.selfMade ? `<span class="chip self">自作解答</span>` : ""}</button>`).join("")
    || `<p class="muted">セットがありません。</p>`;
  $$("#ck-sets [data-set]").forEach((b) => b.addEventListener("click", () => openSet(b.dataset.set)));
}
let curSet = null, curKey = null, lastFocus = null;
async function openSet(id) {
  curSet = catalog.find((c) => c.id === id);
  curKey = await loadJson("data/keys/" + id + ".json");
  if (!pointsData) pointsData = await loadJson("data/points.json");
  const answers = curKey.answers;
  const tokens = [...new Set(answers.map((a) => norm(a.answer)))].filter((t) => t.length <= 2);
  const chipMode = tokens.length >= 2 && tokens.length <= 12 && answers.every((a) => norm(a.answer).length <= 2);
  const host = $("#ck-play");
  host.innerHTML = `<div class="card"><h2>${esc(curSet.uni)} ${esc(curSet.examType || "")} ${esc(curSet.subject)}${curSet.examDate ? "（" + esc(curSet.examDate) + "）" : ""}</h2>
    <p class="muted">${answers.length}問 ・ 各マスに自分の答えを入れて「答え合わせ」${curSet.selfMade ? " ・ このセットは自作解答（2パス照合済み）" : ""}</p>
    ${chipMode ? `<div class="picks">${tokens.sort().map((t) => `<button data-tok="${esc(t)}">${esc(t)}</button>`).join("")}</div>` : ""}
    <div class="ck-grid">${answers.map((a, i) => `<div class="ck-cell" id="cell-${i}"><span class="no">${esc(a.no)}</span><input data-i="${i}" autocomplete="off"></div>`).join("")}</div>
    <div class="btn-row"><button class="big-btn" id="ck-check">答え合わせ</button>
    <button class="big-btn sub" id="ck-clear">入力を消す</button></div>
    <div id="ck-result"></div></div>`;
  $$("#ck-play input").forEach((inp) => inp.addEventListener("focus", () => { lastFocus = inp; }));
  $$("#ck-play [data-tok]").forEach((b) => b.addEventListener("click", () => {
    if (!lastFocus) lastFocus = $("#ck-play input");
    if (lastFocus) { lastFocus.value = b.dataset.tok; const nx = $(`#ck-play input[data-i="${+lastFocus.dataset.i + 1}"]`); if (nx) { nx.focus(); } }
  }));
  $("#ck-clear").addEventListener("click", () => { $$("#ck-play input").forEach((i) => (i.value = "")); $$("#ck-play .ck-cell").forEach((c) => c.classList.remove("right", "wrong")); $("#ck-result").innerHTML = ""; });
  $("#ck-check").addEventListener("click", checkSet);
  host.scrollIntoView({ behavior: "smooth" });
}
function checkSet() {
  const answers = curKey.answers;
  let correct = 0; const wrong = [];
  answers.forEach((a, i) => {
    const inp = $(`#ck-play input[data-i="${i}"]`);
    const cell = $("#cell-" + i);
    const ok = norm(inp.value) !== "" && norm(inp.value) === norm(a.answer);
    cell.classList.toggle("right", ok); cell.classList.toggle("wrong", !ok);
    if (ok) correct++; else wrong.push(a.no);
  });
  const pct = Math.round((correct / answers.length) * 100);
  let scoreHtml = "";
  const pt = curSet.pointsKey ? pointsData[curSet.pointsKey] : null;
  if (pt && pt.per) {
    let earned = 0;
    answers.forEach((a, i) => { const inp = $(`#ck-play input[data-i="${i}"]`); if (norm(inp.value) === norm(a.answer)) earned += pt.per[i] || 0; });
    scoreHtml = `<div class="big">${earned} 点 ／ ${pt.total} 点</div><div class="muted">配点：${pt.source === "official" || pt.source === "official-section" ? "公式" : "推定"} ・ 正答率 ${pct}%（${correct}/${answers.length}問）</div>`;
  } else {
    scoreHtml = `<div class="big">正答率 ${pct}%（${correct}/${answers.length}問）</div>`;
  }
  const hist = (() => { try { return JSON.parse(localStorage.getItem("ghCkHistory.v1") || "[]"); } catch (e) { return []; } })();
  const prev = hist.filter((h) => h.setId === curSet.id).slice(-1)[0];
  hist.push({ setId: curSet.id, pct, date: new Date().toISOString().slice(0, 10) });
  localStorage.setItem("ghCkHistory.v1", JSON.stringify(hist.slice(-100)));
  const mascot = pct >= 80 ? "img/doku-laughing.png" : pct >= 50 ? "img/doku-surprised.png" : "img/doku-crying.png";
  const expl = explIndex.find((e) => e.setId === curSet.id);
  $("#ck-result").innerHTML = `<div class="score-box"><img class="score-mascot" src="${mascot}" alt="">${scoreHtml}
    ${prev ? `<div class="muted">前回 ${prev.pct}% → 今回 ${pct}%</div>` : ""}
    ${wrong.length ? `<div>間違えた問題：${wrong.map(esc).join("、")}</div>` : `<div>全問正解！すごい！</div>`}
    ${expl ? `<div class="btn-row" style="justify-content:center"><button class="big-btn" id="ck-to-expl">解説で復習する</button></div>` : ""}</div>`;
  const b = $("#ck-to-expl");
  if (b) b.addEventListener("click", () => { gotoTab("expl"); openExpl(expl.id, wrong); });
}
$("#focus-math").addEventListener("click", () => focusPreset("数学"));
$("#focus-eng").addEventListener("click", () => focusPreset("英語"));
function focusPreset(subject) {
  gotoTab("checker");
  if (!catalog) return;
  $("#ck-uni").value = "近畿大学"; fillYears();
  const sets = catalog.filter((c) => c.uni === "近畿大学" && c.subject === subject && (c.examType || "").includes("一般"));
  if (!sets.length) return;
  sets.sort((a, b) => (b.examDate || "").localeCompare(a.examDate || ""));
  const s = sets[0];
  $("#ck-year").value = s.year; fillSubjects();
  $("#ck-subject").value = subject; fillSets();
  openSet(s.id);
}

/* ---------- 解説 ---------- */
async function initExpl() {
  if (!explIndex) explIndex = await loadJson("data/expl-index.json");
  rebuildUniSelect("#ex-uni");
  $("#ex-uni").addEventListener("change", fillExplSubjects);
  $("#ex-subject").addEventListener("change", fillExplSets);
  fillExplSubjects();
}
function fillExplSubjects() {
  const uni = $("#ex-uni").value;
  if (!uni) {
    $("#ex-subject").innerHTML = "";
    $("#ex-sets").innerHTML = NO_UNI_MSG;
    return;
  }
  const subs = [...new Set(explIndex.filter((e) => e.uni === uni).map((e) => e.subject))];
  $("#ex-subject").innerHTML = subs.map((s) => `<option>${esc(s)}</option>`).join("");
  fillExplSets();
}
function fillExplSets() {
  const uni = $("#ex-uni").value, subj = $("#ex-subject").value;
  const sets = explIndex.filter((e) => e.uni === uni && e.subject === subj)
    .sort((a, b) => String(b.examDate || "").localeCompare(String(a.examDate || "")));
  $("#ex-sets").innerHTML = sets.map((s) =>
    `<button class="set-btn" data-expl="${s.id}"><b>${esc(s.examType || "")}</b>${s.examDate ? " ・ " + esc(s.examDate) : ""}
     <span class="m">${s.count}問</span>${s.nullCount ? `<span class="chip">解説準備中 ${s.nullCount}問</span>` : `<span class="chip">全問解説あり</span>`}</button>`).join("")
    || `<p class="muted">セットがありません。</p>`;
  $$("#ex-sets [data-expl]").forEach((b) => b.addEventListener("click", () => openExpl(b.dataset.expl)));
}
async function openExpl(id, highlightNos) {
  const meta = explIndex.find((e) => e.id === id);
  const data = await loadJson("data/expl/" + id + ".json");
  const host = $("#ex-view");
  const hl = new Set((highlightNos || []).map((n) => String(n)));
  host.innerHTML = `<div class="card"><h2>${esc(meta.uni)} ${esc(meta.examType || "")} ${esc(meta.subject)}${meta.examDate ? "（" + esc(meta.examDate) + "）" : ""}</h2>` +
    (hl.size ? `<p class="muted">チェッカーで間違えた問題（${hl.size}問）を色つきで表示しています。</p>` : "") +
    data.items.map((it) => `<div class="item${hl.has(String(it.no)) ? " wrong-item" : ""}"><span class="ans-chip">${esc(it.no)}</span><b>答え：${esc(it.answer)}</b>
      ${it.point ? `<div class="point-line">💡 ${esc(it.point)}</div>` : ""}
      <div>${it.explanation ? esc(it.explanation) : `<span class="muted">解説準備中</span>`}</div></div>`).join("") + "</div>";
  const first = $(".wrong-item", host);
  (first || host).scrollIntoView({ behavior: "smooth" });
}

/* ---------- 参考資料・傾向 ---------- */
let refIndex = null;
function renderRefInto(host, data) {
  host.innerHTML = `<div class="card"><h2>${esc(data.title)}</h2>` +
    data.sections.map((s) => `<section class="blk"><h2>${esc(s.heading)}</h2>` +
      s.items.map((it) => `<div class="item"><span class="term">${esc(it.term)}</span><div>${esc(it.body)}</div></div>`).join("") + "</section>").join("") + "</div>";
}
async function openRef(id, hostSel) {
  const data = await loadJson("data/ref/" + id + ".json");
  const host = $(hostSel);
  renderRefInto(host, data);
  host.scrollIntoView({ behavior: "smooth" });
}
const TREND_SUBJECTS = ["英語", "数学", "化学", "物理", "生物", "国語", "総合"];
function drawTrendList() {
  const freq = refIndex.filter((r) => r.freq && (!r.uni || uniOn(r.uni)));
  if (!freq.length) { $("#trend-list").innerHTML = NO_UNI_MSG; return; }
  const card = (r) =>
    `<button class="card-link" data-ref="${r.id}" data-host="#trend-view"><div class="t">${esc(r.title)}</div><div class="m">${r.items}項目</div></button>`;
  $("#trend-list").innerHTML = TREND_SUBJECTS.map((sub) => {
    const rs = freq.filter((r) => (r.subject || "総合") === sub);
    if (!rs.length) return "";
    return `<h3 class="trend-subj">${esc(sub)}</h3>` + rs.map(card).join("");
  }).join("");
  $$("#trend-list [data-ref]").forEach((b) => b.addEventListener("click", () => openRef(b.dataset.ref, b.dataset.host)));
}
async function initRefs() {
  refIndex = await loadJson("data/ref-index.json");
  const basic = refIndex.filter((r) => !r.freq);
  drawTrendList();
  $("#ref-list").innerHTML = basic.map((r) =>
    `<button class="card-link" data-ref="${r.id}" data-host="#ref-view"><div class="t">${esc(r.title)}</div><div class="m">${r.items}項目 ・ ページで見る／PDFはプリント一覧から</div></button>`).join("");
  $$("#ref-list [data-ref]").forEach((b) => b.addEventListener("click", () => openRef(b.dataset.ref, b.dataset.host)));
}

/* ---------- 大学まとめ ---------- */
let unisData = null;
async function initUnis() {
  unisData = await loadJson("data/universities.json");
  drawUnis();
}
function drawUnis() {
  const host = $("#unis-list");
  if (!host || !unisData) return;
  host.innerHTML = unisData.map((u) => {
    const status = u.statusNote ? esc(u.statusNote)
      : `チェッカー ${u.checker}セット ・ 解説 ${u.expl}セット`;
    const on = uniOn(u.name);
    return `<div class="item${on ? " uni-on" : ""}"><span class="term">${esc(u.name)}</span>${on ? `<span class="chip">選択中</span>` : ""}
      <div>学部・学科：${esc(u.faculty)}</div>
      <div>一般入試の科目：${esc(u.subjects)}</div>
      <div>収録状況：${status}</div></div>`;
  }).join("");
}

/* ---------- プリント ---------- */
const PDFS = [
  ["数学ドリル", [["math-basic-drills.pdf", "数学 基本ドリル（問題）"], ["math-basic-answer-sheet.pdf", "数学 基本ドリル（解答用紙）"], ["math-standard-drills.pdf", "数学 標準ドリル（問題）"], ["math-standard-answer-sheet.pdf", "数学 標準ドリル（解答用紙）"], ["math-advanced-drills.pdf", "数学 応用ドリル（問題）"], ["math-advanced-answer-sheet.pdf", "数学 応用ドリル（解答用紙）"], ["math3c-basic-drills.pdf", "数学III・C 基本（問題）"], ["math3c-basic-answer-sheet.pdf", "数学III・C 基本（解答用紙）"], ["math3c-advanced-drills.pdf", "数学III・C 応用（問題）"], ["math3c-advanced-answer-sheet.pdf", "数学III・C 応用（解答用紙）"]]],
  ["英語・化学ドリル", [["english-basic.pdf", "英語 基本（問題）"], ["english-basic-answer-sheet.pdf", "英語 基本（解答用紙）"], ["chem-standard-drills.pdf", "化学 標準ドリル（問題）"], ["chem-standard-answer-sheet.pdf", "化学 標準ドリル（解答用紙）"], ["chem-advanced-drills.pdf", "化学 応用ドリル（問題）"], ["chem-advanced-answer-sheet.pdf", "化学 応用ドリル（解答用紙）"]]],
  ["毎日の問題シート", [["daily-2026-12-02-math.pdf", "12/2 数学（問題）"], ["daily-2026-12-02-math-answer-sheet.pdf", "12/2 数学（解答用紙）"], ["daily-2026-12-03-eng.pdf", "12/3 英語（問題）"], ["daily-2026-12-03-eng-answer-sheet.pdf", "12/3 英語（解答用紙）"], ["daily-2026-12-04-chem.pdf", "12/4 化学（問題）"], ["daily-2026-12-04-chem-answer-sheet.pdf", "12/4 化学（解答用紙）"], ["daily-2026-12-05-math.pdf", "12/5 数学（問題）"], ["daily-2026-12-05-math-answer-sheet.pdf", "12/5 数学（解答用紙）"], ["daily-2026-12-06-eng.pdf", "12/6 英語（問題）"], ["daily-2026-12-06-eng-answer-sheet.pdf", "12/6 英語（解答用紙）"], ["daily-2026-12-07-chem.pdf", "12/7 化学（問題）"], ["daily-2026-12-07-chem-answer-sheet.pdf", "12/7 化学（解答用紙）"], ["daily-2026-12-08-math.pdf", "12/8 数学（問題）"], ["daily-2026-12-08-math-answer-sheet.pdf", "12/8 数学（解答用紙）"], ["daily-2026-12-09-eng.pdf", "12/9 英語（問題）"], ["daily-2026-12-09-eng-answer-sheet.pdf", "12/9 英語（解答用紙）"], ["daily-2026-12-10-chem.pdf", "12/10 化学（問題）"], ["daily-2026-12-10-chem-answer-sheet.pdf", "12/10 化学（解答用紙）"], ["daily-2026-12-11-math.pdf", "12/11 数学（問題）"], ["daily-2026-12-11-math-answer-sheet.pdf", "12/11 数学（解答用紙）"], ["daily-2026-12-12-eng.pdf", "12/12 英語（問題）"], ["daily-2026-12-12-eng-answer-sheet.pdf", "12/12 英語（解答用紙）"], ["daily-2026-12-13-chem.pdf", "12/13 化学（問題）"], ["daily-2026-12-13-chem-answer-sheet.pdf", "12/13 化学（解答用紙）"], ["daily-2026-12-14-math.pdf", "12/14 数学（問題）"], ["daily-2026-12-14-math-answer-sheet.pdf", "12/14 数学（解答用紙）"], ["daily-2026-12-15-eng.pdf", "12/15 英語（問題）"], ["daily-2026-12-15-eng-answer-sheet.pdf", "12/15 英語（解答用紙）"], ["daily-2026-12-16-chem.pdf", "12/16 化学（問題）"], ["daily-2026-12-16-chem-answer-sheet.pdf", "12/16 化学（解答用紙）"], ["daily-2026-12-17-math.pdf", "12/17 数学（問題）"], ["daily-2026-12-17-math-answer-sheet.pdf", "12/17 数学（解答用紙）"], ["daily-2026-12-18-eng.pdf", "12/18 英語（問題）"], ["daily-2026-12-18-eng-answer-sheet.pdf", "12/18 英語（解答用紙）"], ["daily-2026-12-19-chem.pdf", "12/19 化学（問題）"], ["daily-2026-12-19-chem-answer-sheet.pdf", "12/19 化学（解答用紙）"], ["daily-2026-12-20-math.pdf", "12/20 数学（問題）"], ["daily-2026-12-20-math-answer-sheet.pdf", "12/20 数学（解答用紙）"], ["daily-2026-12-21-eng.pdf", "12/21 英語（問題）"], ["daily-2026-12-21-eng-answer-sheet.pdf", "12/21 英語（解答用紙）"], ["daily-2026-12-22-chem.pdf", "12/22 化学（問題）"], ["daily-2026-12-22-chem-answer-sheet.pdf", "12/22 化学（解答用紙）"], ["daily-2026-12-23-math.pdf", "12/23 数学（問題）"], ["daily-2026-12-23-math-answer-sheet.pdf", "12/23 数学（解答用紙）"], ["daily-2026-12-24-eng.pdf", "12/24 英語（問題）"], ["daily-2026-12-24-eng-answer-sheet.pdf", "12/24 英語（解答用紙）"], ["daily-2026-12-25-chem.pdf", "12/25 化学（問題）"], ["daily-2026-12-25-chem-answer-sheet.pdf", "12/25 化学（解答用紙）"], ["daily-2026-12-26-math.pdf", "12/26 数学（問題）"], ["daily-2026-12-26-math-answer-sheet.pdf", "12/26 数学（解答用紙）"], ["daily-2026-12-27-eng.pdf", "12/27 英語（問題）"], ["daily-2026-12-27-eng-answer-sheet.pdf", "12/27 英語（解答用紙）"], ["daily-2026-12-28-chem.pdf", "12/28 化学（問題）"], ["daily-2026-12-28-chem-answer-sheet.pdf", "12/28 化学（解答用紙）"], ["daily-2026-12-29-math.pdf", "12/29 数学（問題）"], ["daily-2026-12-29-math-answer-sheet.pdf", "12/29 数学（解答用紙）"], ["daily-2026-12-30-eng.pdf", "12/30 英語（問題）"], ["daily-2026-12-30-eng-answer-sheet.pdf", "12/30 英語（解答用紙）"], ["daily-2026-12-31-chem.pdf", "12/31 化学（問題）"], ["daily-2026-12-31-chem-answer-sheet.pdf", "12/31 化学（解答用紙）"], ["daily-2027-01-01-math.pdf", "1/1 数学（問題）"], ["daily-2027-01-01-math-answer-sheet.pdf", "1/1 数学（解答用紙）"], ["daily-2027-01-02-eng.pdf", "1/2 英語（問題）"], ["daily-2027-01-02-eng-answer-sheet.pdf", "1/2 英語（解答用紙）"]]],
  ["参考資料・頻出まとめ", [["ref-math-formulas.pdf", "数学 公式集"], ["ref-chem-formulas.pdf", "化学 公式・計算まとめ"], ["ref-jpn-idioms.pdf", "慣用句集"], ["ref-eng-expressions.pdf", "英語 表現集"], ["ref-eng-grammar.pdf", "英語 文法まとめ"], ["ref-kindai-math-freq.pdf", "数学 近大頻出まとめ"], ["ref-kindai-eng-freq.pdf", "英語 近大頻出まとめ"], ["ref-kindai-chem-freq.pdf", "化学 近大頻出まとめ"], ["ref-oit-math-freq.pdf", "数学 大工大頻出まとめ"], ["ref-oit-eng-freq.pdf", "英語 大工大頻出まとめ"], ["ref-oit-chem-freq.pdf", "化学 大工大頻出まとめ"]]],
];
function initPrint() {
  $("#print-list").innerHTML = PDFS.map(([g, items]) =>
    `<h3 class="group-title">${esc(g)}</h3>` + items.map(([f, t]) =>
      `<a class="set-btn" href="print/${f}" target="_blank" rel="noopener">📄 ${esc(t)}</a>`).join("")).join("");
}

/* ---------- 英語 やさしい解説 ---------- */
let enhIndex = null;
async function initEnh() {
  enhIndex = await loadJson("data/enh-index.json");
  rebuildUniSelect("#enh-uni");
  $("#enh-uni").addEventListener("change", fillEnhSets);
  fillEnhSets();
}
function fillEnhSets() {
  const uni = $("#enh-uni").value;
  if (!uni) { $("#enh-sets").innerHTML = NO_UNI_MSG; return; }
  const sets = enhIndex.filter((e) => e.uni === uni)
    .sort((a, b) => String(b.examDate || "").localeCompare(String(a.examDate || "")));
  $("#enh-sets").innerHTML = sets.map((s) =>
    `<button class="set-btn" data-enh="${s.id}"><b>${esc(s.examType || "")}</b>${s.examDate ? " ・ " + esc(s.examDate) : ""}
     <span class="m">${s.count}問</span></button>`).join("")
    || `<p class="muted">セットがありません。</p>`;
  $$("#enh-sets [data-enh]").forEach((b) => b.addEventListener("click", () => openEnh(b.dataset.enh)));
}
async function openEnh(id) {
  const meta = enhIndex.find((e) => e.id === id);
  const data = await loadJson("data/enh/" + id + ".json");
  const host = $("#enh-view");
  host.innerHTML = `<div class="card"><h2>🌸 ${esc(meta.uni)} ${esc(meta.examType || "")} 英語 やさしい解説${meta.examDate ? "（" + esc(meta.examDate) + "）" : ""}</h2>` +
    data.items.map((it) => `<div class="item"><span class="ans-chip">${esc(it.no)}</span><b>答え：${esc(it.answer)}</b>
      ${it.point ? `<div class="point-line">💡 ${esc(it.point)}</div>` : ""}
      ${(it.steps && it.steps.length) ? `<ol class="steps">${it.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
      ${it.note ? `<div>${esc(it.note)}</div>` : ""}
      ${it.trap ? `<div class="trap">⚠ ひっかけ：${esc(it.trap)}</div>` : ""}</div>`).join("") + "</div>";
  host.scrollIntoView({ behavior: "smooth" });
}

/* ---------- わからない記録 ---------- */
function initWakaranai() {
  const host = $("#wakaranai");
  if (!host) return;
  let store = {};
  try { store = JSON.parse(localStorage.getItem("ghWakaranai.v1") || "{}"); } catch (e) {}
  host.innerHTML = ["数学", "英語", "化学", "国語"].map((s) =>
    `<div class="waka"><label>${s}</label><textarea data-subj="${s}" rows="3" placeholder="例：近大 数学 大問IIのベクトルが分からない">${esc(store[s] || "")}</textarea></div>`).join("");
  $$("textarea", host).forEach((t) => t.addEventListener("input", () => {
    store[t.dataset.subj] = t.value;
    try { localStorage.setItem("ghWakaranai.v1", JSON.stringify(store)); } catch (e) {}
  }));
}

/* ---------- 手書きメモ ---------- */
function initMemo() {
  const ov = $("#memo-overlay"), cv = $("#memo-canvas");
  if (!ov || !cv) return;
  const ctx = cv.getContext("2d");
  let drawing = false, erasing = false, penSize = 4, last = null, history = [], sized = false;
  const save = () => { try { localStorage.setItem("ghMemo.v1", cv.toDataURL("image/png")); } catch (e) {} };
  const snapshot = () => { history.push(cv.toDataURL("image/png")); if (history.length > 40) history.shift(); };
  const paint = (src) => { const img = new Image(); img.onload = () => { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0); }; img.src = src; };
  function setup() {
    cv.width = ov.clientWidth; cv.height = Math.max(200, ov.clientHeight - 54);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    let saved = null;
    try { saved = localStorage.getItem("ghMemo.v1"); } catch (e) {}
    if (saved) paint(saved);
    sized = true;
  }
  function pos(e) { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  cv.addEventListener("pointerdown", (e) => { e.preventDefault(); snapshot(); drawing = true; last = pos(e); try { cv.setPointerCapture(e.pointerId); } catch (err) {} });
  cv.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const p = pos(e);
    ctx.strokeStyle = erasing ? "#ffffff" : "#33302b";
    ctx.lineWidth = erasing ? penSize * 4 : penSize;
    ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last = p;
  });
  const endStroke = () => { if (drawing) { drawing = false; save(); } };
  cv.addEventListener("pointerup", endStroke);
  cv.addEventListener("pointercancel", endStroke);
  $$("#memo-overlay [data-pen]").forEach((b) => b.addEventListener("click", () => {
    penSize = +b.dataset.pen; erasing = false;
    $("#memo-eraser").classList.remove("on");
    $$("#memo-overlay [data-pen]").forEach((x) => x.classList.toggle("on", x === b));
  }));
  $("#memo-eraser").addEventListener("click", () => { erasing = !erasing; $("#memo-eraser").classList.toggle("on", erasing); });
  $("#memo-undo").addEventListener("click", () => { const prev = history.pop(); if (prev) { paint(prev); save(); } });
  $("#memo-clear").addEventListener("click", () => { snapshot(); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height); save(); });
  $("#memo-close").addEventListener("click", () => ov.classList.add("hidden"));
  $$(".memo-open").forEach((b) => b.addEventListener("click", () => { ov.classList.remove("hidden"); if (!sized) setup(); }));
}

/* ---------- 休憩 ---------- */
function initRest() {
  const poses = ["img/dokusuica.png", "img/doku-cheering.png", "img/doku-crying.png", "img/doku-eating.png", "img/doku-jumping.png", "img/doku-laughing.png", "img/doku-music.png", "img/doku-reading.png", "img/doku-running.png", "img/doku-sleeping.png", "img/doku-snack.png", "img/doku-stretch.png", "img/doku-studying.png", "img/doku-surprised.png", "img/doku-thinking.png", "img/doku-walking.png"];
  const seq = poses.concat(poses).map((p) => `<img src="${p}" alt="">`).join("");
  $("#pose-strip").innerHTML = seq;
}

/* ---------- 起動 ---------- */
(async () => {
  try {
    initUniChecks();
    await Promise.all([initStudy(), initChecker(), initExpl(), initRefs(), initEnh(), initUnis()]);
    initPrint(); initRest(); initWakaranai(); initMemo();
  } catch (e) {
    console.error(e);
  }
})();
