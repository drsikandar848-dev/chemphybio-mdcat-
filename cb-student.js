/* CHEMPHYBIO — Gmail gate, tracking, chapter practice, focus timer, relax game */
import { auth, db } from "./firebase-config.js";
import { GoogleAuthProvider, signInWithPopup, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { collection, addDoc, increment, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { CLASSES, SUBJECTS, chapterId } from "./syllabus.js";
import {
  $, esc, shuffle, todayKey, state, onRole, logActivity,
  loadChapterIndex, getChapters, loadChapterQuestions, isValidQuestion
} from "./cb-shared.js";

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
};

/* =====================================================
   1. GMAIL GATE (no password, one tap Google)
===================================================== */
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

function gateMessage(error) {
  const code = error?.code || "";
  if (code === "auth/popup-blocked") return "Popup block hai. Allow karke dobara try karein.";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return "Login window band ho gayi. Dobara try karein.";
  if (code === "auth/unauthorized-domain") return "Is website ka domain Firebase mein authorized nahi.";
  if (code === "auth/network-request-failed") return "Internet check karein.";
  return "Login nahi hua. Website ko Chrome browser mein khol kar try karein.";
}

function buildGate() {
  if ($("cbGate")) return;

  const gate = document.createElement("div");
  gate.id = "cbGate";
  gate.className = "cb-gate";
  gate.innerHTML = `
    <div class="cb-gate-card cb-frame">
      <div class="cb-gate-mark">C</div>
      <span class="section-kicker">CHEMPHYBIO MDCAT</span>
      <h2>Welcome, Future Doctor</h2>
      <p>Free MDCAT practice. Apne Gmail se continue karein &mdash; <strong>password ki zaroorat nahi</strong>.</p>
      <button class="btn" id="cbGateBtn" type="button" disabled>Checking account...</button>
      <p id="cbGateMsg" class="status-message" aria-live="polite"></p>
      <small>Aapka Gmail, test results aur study activity progress track karne ke liye save hoti hai.</small>
      <small>Login na khule to website Chrome mein kholein (WhatsApp/Facebook browser mein nahi).</small>
    </div>`;
  document.body.appendChild(gate);
  document.body.classList.add("cb-locked");

  $("cbGateBtn").addEventListener("click", async () => {
    const btn = $("cbGateBtn");
    btn.disabled = true;
    $("cbGateMsg").textContent = "Google khul raha hai...";
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error("Gate login error:", error);
      $("cbGateMsg").textContent = gateMessage(error);
      btn.disabled = false;
    }
  });
}

buildGate();

onAuthStateChanged(auth, (user) => {
  if (user) {
    $("cbGate")?.remove();
    document.body.classList.remove("cb-locked");
    return;
  }
  buildGate();
  const btn = $("cbGateBtn");
  if (btn) {
    btn.disabled = false;
    btn.textContent = "Continue with Google";
  }
});

/* =====================================================
   2. LOGIN TRACKING (once per browser session)
===================================================== */
onRole((s) => {
  if (!s.user || s.isOwner) return;
  const key = "cb_login_" + s.user.uid;
  if (sessionStorage.getItem(key)) return;
  sessionStorage.setItem(key, "1");
  logActivity("login", "Opened website", {
    loginCount: increment(1),
    lastLoginAt: serverTimestamp()
  });
});

/* =====================================================
   3. STUDENT HUD (digital clock + greeting)
===================================================== */
function focusToday() { return Number(ls.get("cb_focus_" + todayKey()) || 0); }

function buildHud() {
  const dash = $("studentDashboard");
  if (!dash || $("cbHud")) return;

  const hud = document.createElement("div");
  hud.id = "cbHud";
  hud.className = "cb-hud cb-frame";
  hud.innerHTML = `
    <div>
      <span class="section-kicker">STUDY HUD</span>
      <h3 id="cbHudGreet">Welcome</h3>
      <p id="cbHudToday">Focus today: 0 min</p>
    </div>
    <div class="cb-hud-clock" id="cbHudClock">--:--:--</div>
    <div class="cb-hud-actions">
      <a class="btn btn-secondary" href="#chapterPractice">Chapters</a>
      <a class="btn btn-secondary" href="#studyHub">Focus &amp; Game</a>
    </div>`;
  dash.prepend(hud);
}

function paintHud() {
  const clock = $("cbHudClock");
  if (!clock) return;
  const d = new Date();
  clock.textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const h = d.getHours();
  const greet = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const name = (auth.currentUser?.displayName || "Student").split(" ")[0];
  $("cbHudGreet").textContent = `${greet}, ${name}`;
  $("cbHudToday").textContent = `Focus today: ${focusToday()} min`;
}
setInterval(paintHud, 1000);

/* =====================================================
   4. CHAPTER-WISE PRACTICE (Class XI / XII)
===================================================== */
const cp = {
  cls: "XI", subject: "Biology", view: "list",
  index: null, chapter: "", questions: [], s: null, note: ""
};

function buildChapterSection() {
  if ($("chapterPractice")) return;
  const sec = document.createElement("section");
  sec.className = "section";
  sec.id = "chapterPractice";
  sec.innerHTML = `
    <div class="section-heading">
      <div>
        <span class="section-kicker">CLASS XI &amp; XII</span>
        <h2>Chapter-wise Practice</h2>
        <p>Class, subject aur chapter chunein. Jitne chahein utne MCQs practise karein.</p>
      </div>
    </div>
    <div class="cb-panel cb-frame" id="cbChapterBox"></div>`;
  const anchor = $("practice");
  if (anchor) anchor.after(sec); else $("mainWebsite")?.appendChild(sec);

  $("cbChapterBox").addEventListener("click", onChapterClick);
}

async function refreshChapterIndex() {
  cp.index = await loadChapterIndex(true);
  if (cp.view === "list") renderChapterBox();
}

function renderChapterBox() {
  const el = $("cbChapterBox");
  if (!el) return;
  if (cp.view === "list") return renderList(el);
  if (cp.view === "loading") { el.innerHTML = `<p class="status-message">Loading MCQs...</p>`; return; }
  if (cp.view === "setup") return renderSetup(el);
  if (cp.view === "quiz") return renderQuestion(el);
  if (cp.view === "result") return renderResult(el);
}

function renderList(el) {
  const index = cp.index || { counts: {} };
  const chapters = getChapters(index, cp.cls, cp.subject);

  el.innerHTML = `
    <div class="cb-chips">
      ${CLASSES.map((c) => `<button type="button" class="cb-chip ${c === cp.cls ? "active" : ""}" data-cls="${c}">Class ${c}</button>`).join("")}
    </div>
    <div class="cb-chips">
      ${SUBJECTS.map((s) => `<button type="button" class="cb-chip ${s === cp.subject ? "active" : ""}" data-subject="${s}">${s}</button>`).join("")}
    </div>
    ${cp.note ? `<p class="status-message">${esc(cp.note)}</p>` : ""}
    <div class="cb-chapter-grid">
      ${chapters.map((name, i) => {
        const id = chapterId(cp.cls, cp.subject, name);
        const n = Number(index.counts?.[id] || 0);
        return `
          <button type="button" class="cb-chapter-card" data-chapter="${esc(name)}" ${n ? "" : "disabled"}>
            <span class="cb-chapter-no">${String(i + 1).padStart(2, "0")}</span>
            <strong>${esc(name)}</strong>
            <small>${n ? n + " MCQs" : "MCQs coming soon"}</small>
          </button>`;
      }).join("")}
    </div>`;
}

function onChapterClick(e) {
  const t = e.target.closest("button");
  if (!t) return;

  if (t.dataset.cls) { cp.cls = t.dataset.cls; cp.note = ""; renderChapterBox(); }
  else if (t.dataset.subject) { cp.subject = t.dataset.subject; cp.note = ""; renderChapterBox(); }
  else if (t.dataset.chapter) { openChapter(t.dataset.chapter); }
  else if (t.dataset.act === "back") { cp.view = "list"; cp.s = null; renderChapterBox(); }
  else if (t.dataset.act === "start") { startSession(); }
  else if (t.dataset.opt !== undefined) { answer(Number(t.dataset.opt)); }
  else if (t.dataset.act === "next") { nextQuestion(); }
  else if (t.dataset.act === "again") { cp.view = "setup"; cp.s = null; renderChapterBox(); }
}

async function openChapter(name) {
  cp.chapter = name;
  cp.view = "loading";
  renderChapterBox();

  const id = chapterId(cp.cls, cp.subject, name);
  try {
    const idx = cp.index || await loadChapterIndex();
    const list = await loadChapterQuestions(id, idx.counts?.[id], idx.stamps?.[id]);
    cp.questions = list.filter(isValidQuestion);
  } catch (err) {
    console.error("Chapter load error:", err);
    cp.questions = [];
  }

  if (!cp.questions.length) {
    cp.note = "Is chapter ke MCQs load nahi ho sake. Thori dair baad try karein.";
    cp.view = "list";
  } else {
    cp.view = "setup";
  }
  renderChapterBox();
}

function renderSetup(el) {
  const n = cp.questions.length;
  const presets = [10, 20, 30, 50].filter((x) => x < n);
  el.innerHTML = `
    <div class="cb-setup">
      <button type="button" class="btn btn-secondary" data-act="back">&larr; Chapters</button>
      <h3>${esc(cp.chapter)}</h3>
      <p>Class ${cp.cls} &middot; ${cp.subject} &middot; ${n} MCQs available</p>
      <label for="cbCount">Number of MCQs</label>
      <select id="cbCount">
        ${presets.map((x) => `<option value="${x}">${x} MCQs</option>`).join("")}
        <option value="${n}" selected>All ${n} MCQs</option>
      </select>
      <button type="button" class="btn" data-act="start">Start Practice</button>
    </div>`;
}

function startSession() {
  const count = Number($("cbCount")?.value) || cp.questions.length;
  cp.s = {
    list: shuffle(cp.questions).slice(0, count),
    i: 0, correct: 0, answered: 0, locked: false, started: Date.now()
  };
  cp.view = "quiz";
  renderChapterBox();
}

function renderQuestion(el) {
  const s = cp.s;
  const q = s.list[s.i];
  const pct = Math.round((s.i / s.list.length) * 100);
  el.innerHTML = `
    <div class="cb-quiz-top"><span>${esc(cp.chapter)}</span><span>Question ${s.i + 1} / ${s.list.length}</span></div>
    <div class="cb-progress"><i style="width:${pct}%"></i></div>
    <div class="quiz-question">
      <h4>${esc(q.question)}</h4>
      ${q.options.map((o, i) => `<button type="button" class="quiz-option" data-opt="${i}">${"ABCD"[i]}. ${esc(o)}</button>`).join("")}
      <div id="cbFeedback" class="quiz-feedback"></div>
      <button type="button" class="btn" id="cbNext" data-act="next" disabled>
        ${s.i === s.list.length - 1 ? "View Result" : "Next Question"}
      </button>
    </div>`;
}

function answer(idx) {
  const s = cp.s;
  if (!s || s.locked) return;
  s.locked = true;
  s.answered++;

  const q = s.list[s.i];
  const right = Number(q.answer);

  document.querySelectorAll("#cbChapterBox [data-opt]").forEach((b) => {
    const i = Number(b.dataset.opt);
    b.disabled = true;
    if (i === right) b.classList.add("correct");
    else if (i === idx) b.classList.add("incorrect");
  });

  const fb = $("cbFeedback");
  if (idx === right) {
    s.correct++;
    fb.textContent = "Correct!";
    fb.style.color = "#42c99a";
  } else {
    fb.textContent = `Incorrect. Correct answer: ${q.options[right]}`;
    fb.style.color = "#ff9292";
  }
  if (q.explanation) fb.textContent += ` — ${q.explanation}`;
  $("cbNext").disabled = false;
}

function nextQuestion() {
  const s = cp.s;
  if (!s) return;
  s.locked = false;
  s.i++;
  if (s.i >= s.list.length) {
    cp.view = "result";
    renderChapterBox();
    saveChapterResult();
  } else {
    renderChapterBox();
  }
}

function renderResult(el) {
  const s = cp.s;
  const total = s.list.length;
  const pct = Math.round((s.correct / total) * 100);
  const msg = pct >= 80 ? "Excellent! Isi tarah practice jari rakhein."
    : pct >= 50 ? "Achi koshish. Ghalat MCQs dobara dekhein."
    : "Is chapter ko dobara parh kar practice karein.";
  el.innerHTML = `
    <div class="quiz-result">
      <h3>${esc(cp.chapter)}</h3>
      <p>Correct: ${s.correct} / ${total}</p>
      <h2>${pct}%</h2>
      <p>${msg}</p>
      <div class="admin-actions" style="justify-content:center">
        <button type="button" class="btn" data-act="again">Practice Again</button>
        <button type="button" class="btn btn-secondary" data-act="back">Other Chapters</button>
      </div>
    </div>`;
}

async function saveChapterResult() {
  const s = cp.s;
  const user = auth.currentUser;
  if (!s || !user || state.isOwner) return;

  const total = s.list.length;
  const pct = Math.round((s.correct / total) * 100);

  try {
    await addDoc(collection(db, "studentProgress", user.uid, "tests"), {
      subject: cp.subject,
      classLevel: cp.cls,
      chapter: cp.chapter,
      type: "chapter-practice",
      total,
      correct: s.correct,
      wrong: s.answered - s.correct,
      unattempted: total - s.answered,
      percentage: pct,
      durationSeconds: Math.round((Date.now() - s.started) / 1000),
      autoSubmitted: false,
      createdAt: serverTimestamp()
    });

    await logActivity(
      "chapter_practice",
      `Class ${cp.cls} ${cp.subject} · ${cp.chapter}: ${s.correct}/${total}`,
      {
        totalTests: increment(1),
        totalAttempted: increment(s.answered),
        totalCorrect: increment(s.correct),
        practiceSessions: increment(1)
      }
    );

    if (typeof window.cbRefreshStudent === "function") window.cbRefreshStudent();
  } catch (err) {
    console.warn("Chapter result not saved:", err.message);
  }
}

/* =====================================================
   5. STUDY HUB: FOCUS TIMER + RELAX GAME
===================================================== */
const baseTitle = document.title;

function buildStudyHub() {
  if ($("studyHub")) return;
  const sec = document.createElement("section");
  sec.className = "section";
  sec.id = "studyHub";
  sec.innerHTML = `
    <div class="section-heading">
      <div>
        <span class="section-kicker">FOCUS &amp; RELAX</span>
        <h2>Study Hub</h2>
        <p>Apna study time set karein, aur break mein relaxing game khelein.</p>
      </div>
    </div>
    <div class="cb-panel cb-frame">
      <div class="cb-chips">
        <button type="button" class="cb-chip active" data-hub="focus">Focus Timer</button>
        <button type="button" class="cb-chip" data-hub="game">Relax Game</button>
      </div>

      <div id="cbHubFocus" class="cb-focus">
        <div class="cb-ring">
          <svg viewBox="0 0 120 120">
            <circle class="cb-ring-bg" cx="60" cy="60" r="54"></circle>
            <circle class="cb-ring-fg" id="cbRingFg" cx="60" cy="60" r="54"></circle>
          </svg>
          <div class="cb-ring-text">
            <strong id="cbFocusTime">25:00</strong>
            <span id="cbFocusState">Ready</span>
          </div>
        </div>
        <div class="cb-focus-controls">
          <div class="cb-chips" id="cbFocusPresets">
            ${[15, 25, 45, 60, 90].map((m) => `<button type="button" class="cb-chip" data-min="${m}">${m} min</button>`).join("")}
          </div>
          <label for="cbFocusMinutes">Custom minutes (1 - 240)</label>
          <input id="cbFocusMinutes" type="number" min="1" max="240" value="25">
          <label for="cbFocusTag">Subject</label>
          <select id="cbFocusTag">
            <option>Biology</option><option>Chemistry</option><option>Physics</option>
            <option>English</option><option>Logical Reasoning</option><option>General</option>
          </select>
          <div class="admin-actions">
            <button type="button" class="btn" id="cbFocusStart">Start</button>
            <button type="button" class="btn btn-secondary" id="cbFocusSave">Finish &amp; Save</button>
            <button type="button" class="btn btn-danger" id="cbFocusReset">Reset</button>
          </div>
          <p class="status-message" id="cbFocusToday">Today: 0 min</p>
        </div>
      </div>

      <div id="cbHubGame" hidden>
        <div class="cb-game-top">
          <span>Moves: <b id="cbGameMoves">0</b></span>
          <span>Time: <b id="cbGameTime">0s</b></span>
          <span>Best: <b id="cbGameBest">—</b></span>
          <button type="button" class="btn btn-secondary" id="cbGameNew">New Game</button>
        </div>
        <p class="cb-hint">Memory Match: science term aur uska matlab match karein.</p>
        <div class="cb-game-grid" id="cbGameGrid"></div>
        <p class="status-message" id="cbGameMsg"></p>
      </div>
    </div>`;

  const anchor = $("chapterPractice") || $("practice");
  if (anchor) anchor.after(sec); else $("mainWebsite")?.appendChild(sec);

  sec.addEventListener("click", onHubClick);
  sec.addEventListener("input", (e) => {
    if (e.target.id === "cbFocusMinutes") setFocusMinutes(Number(e.target.value), true);
  });

  setFocusMinutes(25);
  paintToday();
}

function onHubClick(e) {
  const b = e.target.closest("button");
  if (!b) return;

  if (b.dataset.hub) {
    document.querySelectorAll("[data-hub]").forEach((x) => x.classList.toggle("active", x === b));
    $("cbHubFocus").hidden = b.dataset.hub !== "focus";
    $("cbHubGame").hidden = b.dataset.hub !== "game";
    if (b.dataset.hub === "game" && !g.cards.length) newGame();
  }
  else if (b.dataset.min) setFocusMinutes(Number(b.dataset.min));
  else if (b.id === "cbFocusStart") toggleFocus();
  else if (b.id === "cbFocusSave") { pauseFocus(); saveFocus(); }
  else if (b.id === "cbFocusReset") resetFocus();
  else if (b.id === "cbGameNew") newGame();
  else if (b.dataset.card !== undefined) flipCard(Number(b.dataset.card));
}

/* ---------- FOCUS TIMER ---------- */
const RING = 2 * Math.PI * 54;
const ft = { planned: 1500, left: 1500, running: false, endAt: 0, id: null };

function fmt(sec) {
  return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
}

function paintFocus() {
  $("cbFocusTime").textContent = fmt(ft.left);
  const fg = $("cbRingFg");
  fg.style.strokeDasharray = RING;
  fg.style.strokeDashoffset = RING * (1 - (ft.planned ? ft.left / ft.planned : 0));
  if (ft.running) document.title = `⏱ ${fmt(ft.left)} · CHEMPHYBIO`;
}

function paintToday() {
  const el = $("cbFocusToday");
  if (el) el.textContent = `Today: ${focusToday()} min focused`;
}

function setFocusMinutes(m, fromInput = false) {
  if (ft.running) return;
  const mins = Math.min(240, Math.max(1, Math.floor(m) || 25));
  ft.planned = mins * 60;
  ft.left = ft.planned;
  if (!fromInput) $("cbFocusMinutes").value = mins;
  document.querySelectorAll("[data-min]").forEach((b) =>
    b.classList.toggle("active", Number(b.dataset.min) === mins));
  $("cbFocusState").textContent = "Ready";
  paintFocus();
}

function tickFocus() {
  ft.left = Math.max(0, Math.round((ft.endAt - Date.now()) / 1000));
  paintFocus();
  if (ft.left <= 0) completeFocus();
}

function toggleFocus() {
  if (ft.running) { pauseFocus(); return; }
  if (ft.left <= 0) ft.left = ft.planned;
  ft.endAt = Date.now() + ft.left * 1000;
  ft.running = true;
  ft.id = setInterval(tickFocus, 250);
  $("cbFocusStart").textContent = "Pause";
  $("cbFocusState").textContent = "Focusing";
}

function pauseFocus() {
  clearInterval(ft.id);
  if (ft.running) {
    ft.left = Math.max(0, Math.round((ft.endAt - Date.now()) / 1000));
  }
  ft.running = false;
  document.title = baseTitle;
  const btn = $("cbFocusStart");
  if (btn) btn.textContent = "Resume";
  const st = $("cbFocusState");
  if (st) st.textContent = "Paused";
  paintFocus();
}

function resetFocus() {
  clearInterval(ft.id);
  ft.running = false;
  ft.left = ft.planned;
  document.title = baseTitle;
  $("cbFocusStart").textContent = "Start";
  $("cbFocusState").textContent = "Ready";
  paintFocus();
}

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25, 0.5].forEach((t) => {
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.connect(gain);
      gain.connect(ctx.destination);
      o.frequency.value = 880;
      gain.gain.value = 0.15;
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.15);
    });
  } catch (e) { /* ignore */ }
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}

function completeFocus() {
  pauseFocus();
  beep();
  $("cbFocusState").textContent = "Session complete!";
  saveFocus();
}

async function saveFocus() {
  const mins = Math.floor((ft.planned - ft.left) / 60);
  if (mins < 1) {
    $("cbFocusState").textContent = "Kam az kam 1 minute study karein";
    return;
  }
  const tag = $("cbFocusTag").value;
  ls.set("cb_focus_" + todayKey(), String(focusToday() + mins));
  paintToday();
  paintHud();

  logActivity("focus", `${mins} min · ${tag}`, {
    focusMinutes: increment(mins),
    focusSessions: increment(1)
  });

  ft.left = ft.planned;
  $("cbFocusStart").textContent = "Start";
  paintFocus();
}

/* ---------- RELAX GAME: MEMORY MATCH ---------- */
const PAIRS = [
  ["DNA", "Genetic material"], ["ATP", "Cell energy"], ["Ribosome", "Makes protein"],
  ["Enzyme", "Catalyst"], ["Haemoglobin", "Carries O₂"], ["Newton", "Force unit"],
  ["pH 7", "Neutral"], ["Mitochondria", "Powerhouse"], ["Chlorophyll", "Traps light"],
  ["Nucleus", "Control centre"], ["Insulin", "Lowers sugar"], ["Avogadro", "6.022×10²³"]
];

const g = { cards: [], open: [], matched: 0, moves: 0, start: 0, lock: false, timer: null };

function newGame() {
  const pick = shuffle(PAIRS).slice(0, 8);
  g.cards = shuffle(pick.flatMap(([a, b], i) => [
    { pair: i, text: a, on: false, done: false },
    { pair: i, text: b, on: false, done: false }
  ]));
  g.open = []; g.matched = 0; g.moves = 0; g.lock = false; g.start = Date.now();
  clearInterval(g.timer);
  g.timer = setInterval(paintGameStats, 1000);
  $("cbGameMsg").textContent = "";
  renderGame();
}

function paintGameStats() {
  const mv = $("cbGameMoves");
  if (!mv) return;
  mv.textContent = g.moves;
  $("cbGameTime").textContent = Math.round((Date.now() - g.start) / 1000) + "s";
  const best = ls.get("cb_game_best");
  $("cbGameBest").textContent = best ? best + " moves" : "—";
}

function renderGame() {
  $("cbGameGrid").innerHTML = g.cards.map((c, i) => `
    <button type="button" class="cb-card ${c.on || c.done ? "on" : ""} ${c.done ? "done" : ""}" data-card="${i}">
      ${c.on || c.done ? esc(c.text) : "?"}
    </button>`).join("");
  paintGameStats();
}

function flipCard(i) {
  const c = g.cards[i];
  if (g.lock || !c || c.on || c.done) return;
  c.on = true;
  g.open.push(i);
  renderGame();

  if (g.open.length < 2) return;

  g.moves++;
  const [a, b] = g.open;

  if (g.cards[a].pair === g.cards[b].pair) {
    g.cards[a].done = g.cards[b].done = true;
    g.cards[a].on = g.cards[b].on = false;
    g.matched++;
    g.open = [];
    renderGame();
    if (g.matched === 8) winGame();
  } else {
    g.lock = true;
    setTimeout(() => {
      g.cards[a].on = g.cards[b].on = false;
      g.open = [];
      g.lock = false;
      renderGame();
    }, 700);
  }
}

function winGame() {
  clearInterval(g.timer);
  const secs = Math.round((Date.now() - g.start) / 1000);
  const best = Number(ls.get("cb_game_best") || 0);
  if (!best || g.moves < best) ls.set("cb_game_best", String(g.moves));
  $("cbGameMsg").textContent = `Shabash! ${g.moves} moves, ${secs}s mein complete.`;
  paintGameStats();
  logActivity("game", `Memory Match · ${g.moves} moves`, { gamesPlayed: increment(1) });
}

/* =====================================================
   6. NAV LINKS + START
===================================================== */
function addNavLinks() {
  const nav = $("navLinks");
  const lang = $("languageToggle");
  if (!nav || $("cbNavChapters")) return;

  [["cbNavChapters", "#chapterPractice", "Chapters"], ["cbNavHub", "#studyHub", "Study Hub"]]
    .forEach(([id, href, label]) => {
      const a = document.createElement("a");
      a.id = id; a.href = href; a.textContent = label;
      a.addEventListener("click", () => nav.classList.remove("active"));
      nav.insertBefore(a, lang || null);
    });
}

buildChapterSection();
buildStudyHub();
buildHud();
addNavLinks();
renderChapterBox();

onRole((s) => {
  if (s.user) refreshChapterIndex();
  paintHud();
});
