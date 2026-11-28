/* =========================================================
   student-hub.js  (NEW FILE)
   1) Gmail-first entry gate (Google sign-in, no password)
   2) Activity tracking (logins, practice, focus time, game)
   3) Study Hub: Chapter Practice, Focus Timer, Relax Game
   Does not modify script.js. Reads/writes only:
   chapterIndex, chapterBank (read) and studentProgress (own doc)
========================================================= */

import { auth, db } from "./firebase-config.js";

import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  doc,
  getDoc,
  setDoc,
  addDoc,
  collection,
  serverTimestamp,
  increment
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import { ADMIN_UID, LEVELS, CHAPTERS, esc, shuffle, $ } from "./mdcat-common.js";

/* =========================================================
   1) GMAIL GATE
========================================================= */

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

const gate = document.createElement("div");
gate.id = "hubGate";
gate.className = "hub-gate";
gate.innerHTML = `
  <div class="gate-card hud">
    <div class="gate-mark"><span>C</span></div>
    <h1>CHEMPHYBIO MDCAT</h1>
    <p class="gate-lead">Free MDCAT preparation. Continue with your Gmail to start. No password, no payment.</p>
    <button type="button" class="btn gate-btn" id="gateBtn" disabled>Checking your session...</button>
    <p class="gate-msg" id="gateMsg" aria-live="polite"></p>
    <small>Your Gmail is used only to save your tests and progress. If sign-in does not open, open this link in Chrome.</small>
  </div>`;
document.body.appendChild(gate);
document.body.classList.add("is-gated");

const gateMessages = {
  "auth/popup-closed-by-user": "The sign-in window was closed. Please try again.",
  "auth/cancelled-popup-request": "Please tap the button once and wait.",
  "auth/unauthorized-domain": "This website domain is not authorised in Firebase.",
  "auth/network-request-failed": "No internet. Check your connection and try again."
};

$("gateBtn").addEventListener("click", async () => {
  const button = $("gateBtn");
  $("gateMsg").textContent = "";
  button.disabled = true;

  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(error.code)) {
      try {
        await signInWithRedirect(auth, provider);
        return;
      } catch (redirectError) {
        error = redirectError;
      }
    }
    $("gateMsg").textContent = gateMessages[error.code] || "Sign-in failed. Please try again.";
    button.disabled = false;
  }
});

/* =========================================================
   2) ACTIVITY TRACKING
========================================================= */

async function track(extra, label) {
  const user = auth.currentUser;
  if (!user || user.uid === ADMIN_UID) return;

  try {
    await setDoc(
      doc(db, "studentProgress", user.uid),
      {
        uid: user.uid,
        name: user.displayName || "",
        email: (user.email || "").toLowerCase(),
        photoURL: user.photoURL || "",
        ...extra,
        lastActive: serverTimestamp(),
        lastActivity: label
      },
      { merge: true }
    );
  } catch (error) {
    console.warn("Activity not saved:", error.message);
  }
}

function recordLogin(user) {
  try {
    if (sessionStorage.getItem("cb_logged") === user.uid) return;
    sessionStorage.setItem("cb_logged", user.uid);
  } catch (error) { /* private mode: count every load */ }

  track({ loginCount: increment(1), lastLogin: serverTimestamp() }, "Logged in");
}

let hubMounted = false;

onAuthStateChanged(auth, user => {
  const button = $("gateBtn");

  if (!user) {
    gate.hidden = false;
    document.body.classList.add("is-gated");
    button.disabled = false;
    button.textContent = "Continue with Gmail";
    return;
  }

  gate.hidden = true;
  document.body.classList.remove("is-gated");

  if (!hubMounted) {
    hubMounted = true;
    mountHub();
  }

  if (user.uid !== ADMIN_UID) recordLogin(user);
});

/* =========================================================
   3) STUDY HUB
========================================================= */

function mountHub() {
  if ($("studyHub")) return;

  const section = document.createElement("section");
  section.className = "section";
  section.id = "studyHub";
  section.innerHTML = `
    <div class="section-heading">
      <div>
        <span class="section-kicker">YOUR STUDY SPACE</span>
        <h2>Study Hub</h2>
        <p>Practise chapter by chapter, run a focus timer and take a short break with a game. All free.</p>
      </div>
    </div>
    <div class="hub-shell hud">
      <div class="hud-bar">
        <span class="led"></span><span class="led"></span><span class="led"></span>
        <b>Study Hub</b>
      </div>
      <div class="seg" id="hubTabs" role="tablist">
        <button type="button" class="seg-btn on" data-tab="practice" role="tab">Chapter practice</button>
        <button type="button" class="seg-btn" data-tab="focus" role="tab">Focus timer</button>
        <button type="button" class="seg-btn" data-tab="game" role="tab">Relax game</button>
      </div>
      <div class="hub-pane" id="panePractice"></div>
      <div class="hub-pane" id="paneFocus" hidden></div>
      <div class="hub-pane" id="paneGame" hidden></div>
    </div>`;

  const anchor = $("practice");
  if (anchor) anchor.after(section);
  else document.querySelector("main")?.appendChild(section);

  const link = document.createElement("a");
  link.href = "#studyHub";
  link.textContent = "Study Hub";
  const nav = $("navLinks");
  const after = nav?.querySelector('a[href="#practice"]');
  if (after) after.after(link);
  else nav?.prepend(link);

  const mounted = {};
  const starters = { practice: chapterPractice, focus: focusTimer, game: scienceGame };

  function show(tab) {
    section.querySelectorAll(".seg-btn").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
    section.querySelectorAll(".hub-pane").forEach(p => (p.hidden = p.id !== "pane" + tab[0].toUpperCase() + tab.slice(1)));
    if (!mounted[tab]) {
      mounted[tab] = true;
      starters[tab]($("pane" + tab[0].toUpperCase() + tab.slice(1)));
    }
  }

  $("hubTabs").addEventListener("click", e => {
    const b = e.target.closest("[data-tab]");
    if (b) show(b.dataset.tab);
  });

  show("practice");
}

/* =========================================================
   CHAPTER PRACTICE
========================================================= */

let indexCache = null;

async function loadIndex() {
  if (indexCache) return indexCache;

  try {
    const saved = JSON.parse(sessionStorage.getItem("cb_idx") || "null");
    if (saved && Date.now() - saved.t < 10 * 60 * 1000) return (indexCache = saved.d);
  } catch (error) { /* ignore */ }

  const snap = await getDoc(doc(db, "chapterIndex", "main"));
  indexCache = snap.exists() ? snap.data().chapters || {} : {};

  try { sessionStorage.setItem("cb_idx", JSON.stringify({ t: Date.now(), d: indexCache })); } catch (error) { /* ignore */ }
  return indexCache;
}

const validMcq = x =>
  x && x.q && Array.isArray(x.o) && x.o.length === 4 && Number.isInteger(x.a) && x.a >= 0 && x.a <= 3;

function chapterPractice(root) {
  let lvl = "XI";
  let subj = "Biology";
  let idx = {};
  let S = null;

  async function home() {
    root.innerHTML = `<p class="hub-note">Loading chapters...</p>`;
    try { idx = await loadIndex(); } catch (error) { idx = {}; }
    drawHome();
  }

  function drawHome() {
    const level = LEVELS.find(l => l.id === lvl);
    if (!level.subjects.includes(subj)) subj = level.subjects[0];
    const list = CHAPTERS.filter(c => c.cls === lvl && c.subject === subj);
    const total = list.reduce((n, c) => n + (idx[c.key]?.count || 0), 0);

    root.innerHTML = `
      <div class="seg small">${LEVELS.map(l =>
        `<button type="button" class="seg-btn ${l.id === lvl ? "on" : ""}" data-act="lvl" data-v="${l.id}">${esc(l.label)}</button>`).join("")}</div>
      <div class="chips">${level.subjects.map(s =>
        `<button type="button" class="chip-btn ${s === subj ? "on" : ""}" data-act="subj" data-v="${esc(s)}">${esc(s)}</button>`).join("")}</div>
      <p class="hub-note">${total ? total + " MCQs available in " + esc(subj) : "MCQs for this subject are coming soon."}</p>
      <div class="chapter-grid">${list.map(c => {
        const n = idx[c.key]?.count || 0;
        return `<button type="button" class="chapter-card ${n ? "" : "empty"}" data-act="open" data-v="${c.key}" ${n ? "" : "disabled"}>
          <b>${String(c.no).padStart(2, "0")}</b><span>${esc(c.name)}</span><small>${n ? n + " MCQs" : "Coming soon"}</small></button>`;
      }).join("")}</div>`;
  }

  async function openChapter(key) {
    const ch = CHAPTERS.find(c => c.key === key);
    if (!ch) return;
    root.innerHTML = `<p class="hub-note">Opening ${esc(ch.name)}...</p>`;

    try {
      const snap = await getDoc(doc(db, "chapterBank", key));
      const qs = snap.exists() ? (snap.data().questions || []).filter(validMcq) : [];

      if (!qs.length) {
        root.innerHTML = `<p class="hub-note">No MCQs in this chapter yet.</p><button type="button" class="btn btn-secondary" data-act="back">Back to chapters</button>`;
        return;
      }
      setup(ch, qs);
    } catch (error) {
      console.error(error);
      root.innerHTML = `<p class="hub-note">Could not load this chapter. Check your internet and try again.</p><button type="button" class="btn btn-secondary" data-act="back">Back to chapters</button>`;
    }
  }

  function setup(ch, qs) {
    const counts = [...new Set([10, 20, 30, 50].filter(n => n < qs.length).concat(qs.length))];
    root.innerHTML = `
      <div class="setup-card">
        <span class="section-kicker">${esc(ch.subject)} &middot; ${esc(ch.cls === "LANG" ? "MDCAT" : "Class " + ch.cls)}</span>
        <h3>${esc(ch.name)}</h3>
        <p class="hub-note">${qs.length} MCQs available. You get the answer and explanation after every question.</p>
        <label for="hubCount">Number of MCQs</label>
        <select id="hubCount">${counts.map(n => `<option value="${n}">${n === qs.length ? "All (" + n + ")" : n}</option>`).join("")}</select>
        <div class="admin-actions">
          <button type="button" class="btn" data-act="start">Start practice</button>
          <button type="button" class="btn btn-secondary" data-act="back">Back</button>
        </div>
      </div>`;
    S = { ch, all: qs };
  }

  function start(n) {
    S = { ...S, n, qs: shuffle(S.all).slice(0, n), i: 0, score: 0, locked: false, wrong: [], t0: Date.now(), saved: false };
    ask();
  }

  function ask() {
    const q = S.qs[S.i];
    S.locked = false;
    root.innerHTML = `
      <div class="q-head"><span>${esc(S.ch.name)}</span><span>${S.i + 1} / ${S.qs.length}</span></div>
      <div class="q-track"><i style="width:${(S.i / S.qs.length) * 100}%"></i></div>
      <h3 class="q-text">${esc(q.q)}</h3>
      <div class="q-opts">${q.o.map((o, k) =>
        `<button type="button" class="quiz-option" data-act="opt" data-v="${k}">${"ABCD"[k]}. ${esc(o)}</button>`).join("")}</div>
      <div class="quiz-feedback" id="hubFb" aria-live="polite"></div>
      <div class="admin-actions">
        <button type="button" class="btn" data-act="next" id="hubNext" disabled>${S.i === S.qs.length - 1 ? "See result" : "Next question"}</button>
        <button type="button" class="btn btn-secondary" data-act="quit">Quit</button>
      </div>`;
  }

  function pick(k) {
    if (S.locked) return;
    S.locked = true;

    const q = S.qs[S.i];
    root.querySelectorAll(".quiz-option").forEach((b, i) => {
      b.disabled = true;
      if (i === q.a) b.classList.add("correct");
      else if (i === k) b.classList.add("incorrect");
    });

    const fb = $("hubFb");
    if (k === q.a) {
      S.score++;
      fb.style.color = "#42c99a";
      fb.textContent = "Correct. " + (q.e || "");
    } else {
      S.wrong.push({ q, k });
      fb.style.color = "#ff9292";
      fb.textContent = "Not quite. Correct answer: " + "ABCD"[q.a] + ". " + q.o[q.a] + ". " + (q.e || "");
    }
    $("hubNext").disabled = false;
  }

  function finish() {
    const total = S.qs.length;
    const pct = Math.round((S.score / total) * 100);
    const secs = Math.max(1, Math.round((Date.now() - S.t0) / 1000));

    root.innerHTML = `
      <div class="result-card">
        <span class="section-kicker">${esc(S.ch.subject)} &middot; ${esc(S.ch.name)}</span>
        <div class="score-ring digital">${pct}%</div>
        <p class="hub-note">${S.score} correct out of ${total} in ${Math.floor(secs / 60)}m ${secs % 60}s.</p>
        <div class="admin-actions">
          <button type="button" class="btn" data-act="again">Practise again</button>
          <button type="button" class="btn btn-secondary" data-act="back">Back to chapters</button>
        </div>
        ${S.wrong.length ? `<h4>Review your mistakes (${S.wrong.length})</h4>` + S.wrong.map(({ q, k }) => `
          <div class="answer-review-item">
            <p><b>${esc(q.q)}</b></p>
            <p>Your answer: ${esc(q.o[k])}</p>
            <p class="correct">Correct: ${esc("ABCD"[q.a] + ". " + q.o[q.a])}</p>
            ${q.e ? `<p>${esc(q.e)}</p>` : ""}
          </div>`).join("") : `<p class="hub-note">Perfect run. No mistakes to review.</p>`}
      </div>`;

    saveResult(total, S.score, pct, secs);
  }

  async function saveResult(total, correct, pct, secs) {
    if (S.saved) return;
    S.saved = true;

    const user = auth.currentUser;
    if (!user || user.uid === ADMIN_UID) return;

    try {
      await addDoc(collection(db, "studentProgress", user.uid, "tests"), {
        subject: S.ch.subject,
        chapter: S.ch.name,
        classLevel: S.ch.cls,
        source: "chapterPractice",
        total,
        correct,
        wrong: total - correct,
        unattempted: 0,
        percentage: pct,
        durationSeconds: secs,
        autoSubmitted: false,
        createdAt: serverTimestamp()
      });

      await track(
        {
          totalTests: increment(1),
          totalAttempted: increment(total),
          totalCorrect: increment(correct),
          chapterPractices: increment(1)
        },
        `Practised ${S.ch.subject}: ${S.ch.name} (${pct}%)`
      );
    } catch (error) {
      console.warn("Result not saved:", error.message);
    }
  }

  root.addEventListener("click", e => {
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const v = b.dataset.v;

    switch (b.dataset.act) {
      case "lvl": lvl = v; drawHome(); break;
      case "subj": subj = v; drawHome(); break;
      case "open": openChapter(v); break;
      case "back": case "quit": drawHome(); break;
      case "start": start(Number($("hubCount").value)); break;
      case "opt": pick(Number(v)); break;
      case "next": S.i++; S.i < S.qs.length ? ask() : finish(); break;
      case "again": start(S.n); break;
    }
  });

  home();
}

/* =========================================================
   FOCUS TIMER
========================================================= */

function focusTimer(root) {
  const KEY = "cb_focus";
  const STATS = "cb_focus_stats";
  const baseTitle = document.title;
  const C = 2 * Math.PI * 90;

  const read = (k, fallback) => {
    try { return JSON.parse(localStorage.getItem(k)) || fallback; } catch (error) { return fallback; }
  };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (error) { /* ignore */ } };

  let f = read(KEY, { running: false, remaining: 0, total: 0, endAt: 0, label: "General" });
  let ctx = null;

  root.innerHTML = `
    <div class="focus">
      <div class="focus-ring">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle class="ring-bg" cx="100" cy="100" r="90"></circle>
          <circle class="ring-fg" id="fRing" cx="100" cy="100" r="90" stroke-dasharray="${C}" stroke-dashoffset="${C}" transform="rotate(-90 100 100)"></circle>
        </svg>
        <div class="focus-time digital" id="fTime">25:00</div>
        <div class="focus-sub" id="fSub">Ready</div>
      </div>
      <div class="focus-side">
        <label for="fMin">Study time (minutes)</label>
        <input id="fMin" type="number" min="1" max="240" value="25" inputmode="numeric">
        <div class="chips" id="fPresets">${[15, 25, 45, 60, 90].map(m => `<button type="button" class="chip-btn" data-m="${m}">${m} min</button>`).join("")}</div>
        <label for="fSubject">Subject</label>
        <select id="fSubject">${["General", "Biology", "Chemistry", "Physics", "English", "Logical Reasoning"].map(s => `<option>${s}</option>`).join("")}</select>
        <div class="admin-actions">
          <button type="button" class="btn" id="fStart">Start</button>
          <button type="button" class="btn btn-secondary" id="fEnd">End session</button>
        </div>
        <p class="hub-note" id="fStats"></p>
        <p class="hub-note" id="fMsg" aria-live="polite"></p>
      </div>
    </div>`;

  const fmt = s => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  const left = () => (f.running ? Math.max(0, Math.ceil((f.endAt - Date.now()) / 1000)) : f.remaining);

  function stats() {
    const s = read(STATS, { day: "", today: 0, total: 0 });
    const day = new Date().toDateString();
    return s.day === day ? s : { day, today: 0, total: s.total || 0 };
  }

  function paintStats() {
    const s = stats();
    $("fStats").textContent = `Today: ${s.today} min. All time: ${s.total} min.`;
  }

  function paint() {
    const r = left();
    const minutes = Math.min(240, Math.max(1, Number($("fMin").value) || 25));
    const total = f.total || minutes * 60;
    const done = f.total ? (f.total - r) / f.total : 0;

    $("fTime").textContent = fmt(f.total ? r : total);
    $("fRing").style.strokeDashoffset = String(C * (1 - done));
    $("fSub").textContent = f.running ? "Focus. " + f.label : f.total ? "Paused" : "Ready";
    $("fStart").textContent = f.running ? "Pause" : f.total ? "Resume" : "Start";
    document.title = f.running ? fmt(r) + " Focus - " + baseTitle : baseTitle;
  }

  function beep() {
    try {
      if (!ctx) return;
      [0, 0.25, 0.5].forEach(t => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = 880;
        g.gain.value = 0.15;
        o.connect(g);
        g.connect(ctx.destination);
        o.start(ctx.currentTime + t);
        o.stop(ctx.currentTime + t + 0.15);
      });
      navigator.vibrate?.(300);
    } catch (error) { /* ignore */ }
  }

  function finish(completed) {
    const label = f.label;
    const minutes = completed ? Math.round(f.total / 60) : Math.floor((f.total - left()) / 60);

    f = { running: false, remaining: 0, total: 0, endAt: 0, label };
    write(KEY, f);
    paint();

    if (minutes >= 1) {
      const s = stats();
      write(STATS, { day: s.day, today: s.today + minutes, total: s.total + minutes });
      paintStats();
      track({ focusSessions: increment(1), focusMinutes: increment(minutes) }, `Focus session: ${minutes} min (${label})`);
      $("fMsg").textContent = completed ? `Session complete. ${minutes} minutes logged. Take a short break.` : `Session ended. ${minutes} minutes logged.`;
    } else {
      $("fMsg").textContent = "Session ended. Less than one minute, so nothing was logged.";
    }
    if (completed) beep();
  }

  $("fPresets").addEventListener("click", e => {
    const b = e.target.closest("[data-m]");
    if (b && !f.total) { $("fMin").value = b.dataset.m; paint(); }
  });

  $("fMin").addEventListener("input", () => { if (!f.total) paint(); });

  $("fStart").addEventListener("click", () => {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      ctx.resume?.();
    } catch (error) { /* ignore */ }

    $("fMsg").textContent = "";

    if (f.running) {
      f.remaining = left();
      f.running = false;
    } else {
      if (!f.total) {
        const m = Math.min(240, Math.max(1, Number($("fMin").value) || 25));
        f.total = m * 60;
        f.remaining = f.total;
        f.label = $("fSubject").value;
      }
      f.endAt = Date.now() + f.remaining * 1000;
      f.running = true;
    }
    write(KEY, f);
    paint();
  });

  $("fEnd").addEventListener("click", () => {
    if (!f.total) { $("fMsg").textContent = "No session is running."; return; }
    finish(false);
  });

  setInterval(() => {
    if (f.running && left() <= 0) finish(true);
    else if (f.running) paint();
  }, 500);

  if (f.running && left() <= 0) finish(true);
  paintStats();
  paint();
}

/* =========================================================
   RELAX GAME: SCIENCE PAIRS
========================================================= */

function scienceGame(root) {
  const POOL = [
    ["Mitochondria", "Makes ATP"], ["Ribosome", "Builds proteins"], ["Nucleus", "Stores DNA"],
    ["Lysosome", "Digests waste"], ["Chloroplast", "Photosynthesis site"], ["Hemoglobin", "Carries oxygen"],
    ["Insulin", "Lowers blood sugar"], ["Neuron", "Carries impulses"], ["Nephron", "Filters blood"],
    ["Enzyme", "Biological catalyst"], ["pH 7", "Neutral"], ["Avogadro", "6.022 x 10^23"],
    ["Oxidation", "Loss of electrons"], ["Boyle's law", "P x V = constant"], ["Ohm's law", "V = IR"],
    ["Newton's 2nd", "F = ma"], ["Watt", "Unit of power"], ["Lenz's law", "Opposes the change"],
    ["Half-life", "Time for half to decay"], ["Transformer", "Changes AC voltage"],
    ["Alkane", "Single bonds only"], ["Alkene", "Has a C=C bond"]
  ];

  let board = [], open = [], matched = 0, moves = 0, lock = false;
  let best = 0;
  try { best = Number(localStorage.getItem("cb_game_best")) || 0; } catch (error) { /* ignore */ }

  root.innerHTML = `
    <div class="game-top">
      <span>Moves <b class="digital" id="gMoves">0</b></span>
      <span>Matched <b class="digital" id="gMatched">0/6</b></span>
      <span>Best <b class="digital" id="gBest">${best || "-"}</b></span>
      <button type="button" class="btn btn-secondary" id="gNew">New board</button>
    </div>
    <div class="game-grid" id="gGrid"></div>
    <p class="hub-note" id="gMsg" aria-live="polite">Match each term with its meaning. Take a break, then get back to study.</p>`;

  function deal() {
    const picks = shuffle(POOL).slice(0, 6);
    board = shuffle(picks.flatMap(([t, m], p) => [{ p, s: "t", x: t }, { p, s: "m", x: m }]));
    open = []; matched = 0; moves = 0; lock = false;

    $("gGrid").innerHTML = board.map((c, i) =>
      `<button type="button" class="g-card" data-i="${i}"><span class="g-back">?</span><span class="g-face ${c.s}">${esc(c.x)}</span></button>`).join("");
    $("gMsg").textContent = "Match each term with its meaning. Take a break, then get back to study.";
    paint();
  }

  function paint() {
    $("gGrid").querySelectorAll(".g-card").forEach((el, i) => {
      el.classList.toggle("flip", !!board[i].f);
      el.classList.toggle("done", !!board[i].m);
    });
    $("gMoves").textContent = moves;
    $("gMatched").textContent = matched + "/6";
    $("gBest").textContent = best || "-";
  }

  function won() {
    if (!best || moves < best) {
      best = moves;
      try { localStorage.setItem("cb_game_best", String(best)); } catch (error) { /* ignore */ }
    }
    $("gMsg").textContent = `Board cleared in ${moves} moves. Ready to study again?`;
    paint();
    track({ gamesPlayed: increment(1) }, "Played Science Pairs");
  }

  $("gNew").addEventListener("click", deal);

  $("gGrid").addEventListener("click", e => {
    const el = e.target.closest(".g-card");
    if (!el || lock) return;

    const i = Number(el.dataset.i);
    const c = board[i];
    if (c.f || c.m) return;

    c.f = true;
    open.push(i);
    paint();

    if (open.length === 2) {
      moves++;
      lock = true;
      const [a, b] = open.map(k => board[k]);

      if (a.p === b.p && a.s !== b.s) {
        a.m = b.m = true;
        matched++;
        open = [];
        lock = false;
        paint();
        if (matched === 6) won();
      } else {
        setTimeout(() => {
          a.f = b.f = false;
          open = [];
          lock = false;
          paint();
        }, 850);
      }
    }
  });

  deal();
}
