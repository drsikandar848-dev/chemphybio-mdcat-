/* CHEMPHYBIO — Gmail gate, HUD, countdown, blueprint, syllabus tracker, chapter practice, mistakes */
import { auth, db } from "./firebase-config.js";
import { GoogleAuthProvider, signInWithPopup, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { collection, addDoc, doc, getDoc, setDoc, increment, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { SUBJECTS, BLUEPRINT, subjectMeta, unitId, totalUnits } from "./syllabus.js";
import {
  $, esc, shuffle, norm, ls, readJSON, toast, state, onRole, logActivity, todayKey,
  getDone, setDone, doneKey, doneCount, markStudyDay, getStreak,
  loadCountdown, loadChapterIndex, getUnits, loadChapterQuestions, isValidQuestion
} from "./cb-shared.js";

/* =====================================================
   1. GMAIL GATE (no password, one-tap Google)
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
      <p>100% free MDCAT preparation. Apne Gmail se continue karein &mdash; <strong>password ki zaroorat nahi</strong>.</p>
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
  if (btn) { btn.disabled = false; btn.textContent = "Continue with Google"; }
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
   3. EXAM COUNTDOWN + OFFICIAL BLUEPRINT
===================================================== */
let cd = null;
const PREP_START = new Date("2026-09-21T00:00:00+05:00").getTime();

function blueprintGradient() {
  let acc = 0;
  const parts = SUBJECTS.map((s) => {
    const from = acc; acc += s.pct;
    return `${s.color} ${from}% ${acc}%`;
  });
  return `conic-gradient(${parts.join(",")})`;
}

function buildCountdown() {
  if ($("cbCountdown")) return;
  const sec = document.createElement("section");
  sec.className = "section";
  sec.id = "cbCountdown";
  sec.innerHTML = `
    <div class="cb-count-grid">
      <div class="cb-panel cb-frame cb-count">
        <span class="section-kicker" id="cbCdKicker">EXAM COUNTDOWN</span>
        <h2 id="cbCdLabel">MDCAT</h2>
        <p class="cb-hint" id="cbCdNote"></p>
        <div class="cb-digits">
          <div><b id="cbCdD">000</b><small>DAYS</small></div><i>:</i>
          <div><b id="cbCdH">00</b><small>HOURS</small></div><i>:</i>
          <div><b id="cbCdM">00</b><small>MIN</small></div><i>:</i>
          <div><b id="cbCdS">00</b><small>SEC</small></div>
        </div>
        <div class="cb-progress"><i id="cbCdBar"></i></div>
        <p class="cb-hint" id="cbCdDate"></p>
      </div>

      <div class="cb-panel cb-frame cb-blue">
        <span class="section-kicker">OFFICIAL EXAM BLUEPRINT</span>
        <div class="cb-donut-wrap">
          <div class="cb-donut" style="background:${blueprintGradient()}">
            <div><b>${BLUEPRINT.total}</b><small>MCQs</small></div>
          </div>
          <ul class="cb-legend">
            ${SUBJECTS.map((s) => `<li><i style="background:${s.color}"></i><span>${s.key}</span><b>${s.mcqs}</b></li>`).join("")}
          </ul>
        </div>
        <div class="cb-facts">
          <span>⏱ ${BLUEPRINT.hours} hours</span>
          <span>🚫 No negative marking</span>
          <span>✅ Pass: ${BLUEPRINT.passMbbs}% MBBS · ${BLUEPRINT.passBds}% BDS</span>
          <span>📊 Easy ${BLUEPRINT.easy}% · Moderate ${BLUEPRINT.moderate}% · Hard ${BLUEPRINT.hard}%</span>
        </div>
        <p class="cb-hint">Source: PMDC Uniform Curriculum 2025.</p>
      </div>
    </div>`;
  const anchor = document.querySelector(".hero-section");
  if (anchor) anchor.after(sec); else $("mainWebsite")?.prepend(sec);
}

function paintCountdownStatic() {
  if (!cd || !$("cbCdLabel")) return;
  $("cbCdLabel").textContent = cd.label;
  $("cbCdKicker").textContent = cd.official ? "OFFICIAL EXAM DATE (PMDC)" : "EXPECTED EXAM DATE — UNOFFICIAL";
  $("cbCdNote").textContent = cd.official
    ? "PMDC ki announce ki hui date."
    : "PMDC ne abhi official date announce nahi ki. Ye ek andaza hai aur badal sakta hai.";
  $("cbCdDate").textContent = new Date(cd.ts).toLocaleString([], {
    weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
}

function tickCountdown() {
  if (!cd || !$("cbCdD")) return;
  const now = Date.now();
  const diff = Math.max(0, cd.ts - now);
  const d = Math.floor(diff / 86400000);
  $("cbCdD").textContent = String(d).padStart(3, "0");
  $("cbCdH").textContent = String(Math.floor(diff / 3600000) % 24).padStart(2, "0");
  $("cbCdM").textContent = String(Math.floor(diff / 60000) % 60).padStart(2, "0");
  $("cbCdS").textContent = String(Math.floor(diff / 1000) % 60).padStart(2, "0");
  const span = Math.max(1, cd.ts - PREP_START);
  $("cbCdBar").style.width = Math.min(100, Math.max(0, ((now - PREP_START) / span) * 100)) + "%";
}

/* =====================================================
   4. STUDENT HUD (inside student dashboard)
===================================================== */
function buildHud() {
  const dash = $("studentDashboard");
  if (!dash || $("cbHud")) return;
  const hud = document.createElement("div");
  hud.id = "cbHud";
  hud.className = "cb-hud cb-frame";
  hud.innerHTML = `
    <div class="cb-hud-main">
      <span class="section-kicker">STUDY HUD</span>
      <h3 id="cbHudGreet">Welcome</h3>
      <div class="cb-hud-clock" id="cbHudClock">--:--:--</div>
    </div>
    <div class="cb-hud-stats">
      <div><b id="cbHudStreak">0</b><small>Day streak 🔥</small></div>
      <div><b id="cbHudDays">--</b><small>Days to exam</small></div>
      <div><b id="cbHudPct">0%</b><small>Syllabus done</small></div>
      <div><b id="cbHudFocus">0</b><small>Focus min today</small></div>
    </div>`;
  dash.prepend(hud);
}

function paintHud() {
  if (!$("cbHudClock")) return;
  const d = new Date();
  $("cbHudClock").textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const h = d.getHours();
  const greet = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  $("cbHudGreet").textContent = `${greet}, ${(auth.currentUser?.displayName || "Student").split(" ")[0]}`;
  $("cbHudStreak").textContent = getStreak();
  $("cbHudDays").textContent = cd ? Math.max(0, Math.ceil((cd.ts - Date.now()) / 86400000)) : "--";
  $("cbHudPct").textContent = Math.round((doneCount() / totalUnits()) * 100) + "%";
  $("cbHudFocus").textContent = Number(ls.get("cb_focus_" + todayKey()) || 0);
}

/* =====================================================
   5. MISTAKE NOTEBOOK (local)
===================================================== */
const getMistakes = () => readJSON("cb_mistakes", []);
const putMistakes = (a) => ls.set("cb_mistakes", JSON.stringify(a.slice(0, 300)));

function addMistake(q, meta) {
  const a = getMistakes();
  const k = norm(q.question);
  if (a.some((x) => x.k === k)) return;
  a.unshift({
    k,
    q: { question: q.question, options: q.options, answer: q.answer, explanation: q.explanation || "" },
    subject: meta.subject, unit: meta.unit
  });
  putMistakes(a);
}

function removeMistake(q) {
  const k = norm(q.question);
  putMistakes(getMistakes().filter((x) => x.k !== k));
}

/* =====================================================
   6. SYLLABUS TRACKER SYNC
===================================================== */
let syncTimer = null;

function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncDone, 4000);
}

async function syncDone() {
  const u = auth.currentUser;
  if (!u || state.isOwner) return;
  const map = getDone();
  const keys = Object.keys(map).filter((k) => map[k]);
  try {
    await setDoc(doc(db, "studentProgress", u.uid), {
      uid: u.uid,
      name: u.displayName || "",
      email: (u.email || "").toLowerCase(),
      syllabusDone: keys,
      syllabusPct: Math.round((keys.length / totalUnits()) * 100),
      syllabusUpdated: serverTimestamp()
    }, { merge: true });
  } catch (e) { console.warn("Syllabus sync skipped:", e.message); }
}

async function pullDone() {
  const u = auth.currentUser;
  if (!u || state.isOwner) return;
  try {
    const snap = await getDoc(doc(db, "studentProgress", u.uid));
    const remote = snap.exists() ? (snap.data().syllabusDone || []) : [];
    const map = getDone();
    let changed = false;
    remote.forEach((k) => { if (!map[k]) { map[k] = true; changed = true; } });
    if (changed) { setDone(map); renderChapterBox(); paintHud(); }
  } catch (e) { /* ignore */ }
}

/* =====================================================
   7. SYLLABUS + CHAPTER PRACTICE
===================================================== */
const cp = {
  subject: "Biology", view: "list", index: null,
  unitNo: 0, unitName: "", questions: [], s: null, note: ""
};
const isMist = () => cp.subject === "__m";

function buildChapterSection() {
  if ($("chapterPractice")) return;
  const sec = document.createElement("section");
  sec.className = "section";
  sec.id = "chapterPractice";
  sec.innerHTML = `
    <div class="section-heading">
      <div>
        <span class="section-kicker">PMDC MDCAT SYLLABUS</span>
        <h2>Syllabus &amp; Chapter Practice</h2>
        <p>Har unit tick karein, MCQs practise karein. Ghalat MCQs Mistake Notebook mein save hote hain.</p>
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
  if (cp.view === "loading") { el.innerHTML = `<p class="status-message">Loading MCQs...</p>`; return; }
  if (cp.view === "setup") return renderSetup(el);
  if (cp.view === "quiz") return renderQuestion(el);
  if (cp.view === "result") return renderResult(el);
  renderList(el);
}

function chipsHtml() {
  return SUBJECTS.map((s) =>
    `<button type="button" class="cb-chip ${s.key === cp.subject ? "active" : ""}" data-subject="${s.key}" style="--c:${s.color}">${s.key}</button>`
  ).join("") +
  `<button type="button" class="cb-chip ${isMist() ? "active" : ""}" data-subject="__m">★ Mistakes (${getMistakes().length})</button>`;
}

function renderList(el) {
  if (isMist()) {
    const n = getMistakes().length;
    el.innerHTML = `
      <div class="cb-chips cb-scroll">${chipsHtml()}</div>
      <div class="cb-mist">
        <h3>★ Mistake Notebook</h3>
        <p>Jo MCQs ghalat hote hain wo yahan save hote hain. Sahi jawab dene par khud hat jate hain.</p>
        ${n
          ? `<div class="admin-actions">
               <button type="button" class="btn" data-act="mistakes">Practice ${n} mistakes</button>
               <button type="button" class="btn btn-danger" data-act="clearm">Clear all</button>
             </div>`
          : `<p class="status-message">Abhi koi mistake save nahi.</p>`}
      </div>`;
    return;
  }

  const meta = subjectMeta(cp.subject);
  const units = getUnits(cp.index, cp.subject);
  const done = getDone();
  const doneS = units.filter((_, i) => done[doneKey(cp.subject, i + 1)]).length;
  const pctS = units.length ? Math.round((doneS / units.length) * 100) : 0;

  el.innerHTML = `
    <div class="cb-chips cb-scroll">${chipsHtml()}</div>
    ${cp.note ? `<p class="status-message">${esc(cp.note)}</p>` : ""}
    <div class="cb-summary">
      <span>${meta.key}: <b>${doneS}/${units.length}</b> units done</span>
      <span>Overall: <b>${doneCount()}/${totalUnits()}</b></span>
      <span>Exam: <b>${meta.mcqs}</b> MCQs (${meta.pct}%)</span>
    </div>
    <div class="cb-progress"><i style="width:${pctS}%"></i></div>
    <div class="cb-unit-list">
      ${units.map((name, i) => {
        const no = i + 1;
        const id = unitId(cp.subject, no);
        const n = Number(cp.index?.counts?.[id] || 0);
        const on = !!done[doneKey(cp.subject, no)];
        return `
          <div class="cb-unit ${on ? "done" : ""}" style="--c:${meta.color}">
            <button type="button" class="cb-unit-check" data-done="${no}" aria-label="Mark unit ${no} done">${on ? "✓" : ""}</button>
            <div class="cb-unit-body">
              <span class="cb-unit-no">UNIT ${String(no).padStart(2, "0")}</span>
              <strong>${esc(name)}</strong>
              <small>${n ? n + " MCQs" : "MCQs coming soon"}</small>
            </div>
            <button type="button" class="btn" data-practice="${no}" ${n ? "" : "disabled"}>Practice</button>
          </div>`;
      }).join("")}
    </div>`;
}

function onChapterClick(e) {
  const t = e.target.closest("button");
  if (!t) return;

  if (t.dataset.subject) { cp.subject = t.dataset.subject; cp.note = ""; renderChapterBox(); }
  else if (t.dataset.done) { toggleDone(Number(t.dataset.done)); }
  else if (t.dataset.practice) { openUnit(Number(t.dataset.practice)); }
  else if (t.dataset.act === "mistakes") { openMistakes(); }
  else if (t.dataset.act === "clearm") {
    if (confirm("Saari saved mistakes delete karni hain?")) { putMistakes([]); renderChapterBox(); }
  }
  else if (t.dataset.act === "back") { cp.view = "list"; cp.s = null; renderChapterBox(); }
  else if (t.dataset.act === "start") { startSession(); }
  else if (t.dataset.opt !== undefined) { answer(Number(t.dataset.opt)); }
  else if (t.dataset.act === "next") { nextQuestion(); }
  else if (t.dataset.act === "again") { cp.view = "setup"; cp.s = null; renderChapterBox(); }
}

function toggleDone(no) {
  const map = getDone();
  const k = doneKey(cp.subject, no);
  if (map[k]) delete map[k]; else map[k] = true;
  setDone(map);
  if (map[k]) toast("Unit complete ✓ Shabash!");
  scheduleSync();
  renderChapterBox();
  paintHud();
}

async function openUnit(no) {
  cp.unitNo = no;
  cp.unitName = getUnits(cp.index, cp.subject)[no - 1] || ("Unit " + no);
  cp.view = "loading";
  renderChapterBox();

  const id = unitId(cp.subject, no);
  try {
    const idx = cp.index || await loadChapterIndex();
    const list = await loadChapterQuestions(id, idx.counts?.[id], idx.stamps?.[id]);
    const meta = { subject: cp.subject, unit: cp.unitName };
    cp.questions = list.filter(isValidQuestion).map((q) => ({ ...q, _meta: meta }));
  } catch (err) {
    console.error("Unit load error:", err);
    cp.questions = [];
  }

  if (!cp.questions.length) {
    cp.note = "Is unit ke MCQs load nahi ho sake. Thori dair baad try karein.";
    cp.view = "list";
  } else {
    cp.view = "setup";
  }
  renderChapterBox();
}

function openMistakes() {
  cp.unitNo = 0;
  cp.unitName = "Mistake Notebook";
  cp.questions = getMistakes().map((m) => ({ ...m.q, _meta: { subject: m.subject, unit: m.unit } }));
  cp.view = cp.questions.length ? "setup" : "list";
  renderChapterBox();
}

function renderSetup(el) {
  const n = cp.questions.length;
  const presets = [10, 20, 30, 50].filter((x) => x < n);
  el.innerHTML = `
    <div class="cb-setup">
      <button type="button" class="btn btn-secondary" data-act="back">&larr; Back</button>
      <h3>${esc(cp.unitName)}</h3>
      <p>${isMist() ? "Mistake review" : cp.subject + " · Unit " + cp.unitNo} &middot; ${n} MCQs available</p>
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
    <div class="cb-quiz-top"><span>${esc(cp.unitName)}</span><span>Question ${s.i + 1} / ${s.list.length}</span></div>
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
  const meta = q._meta || { subject: cp.subject, unit: cp.unitName };

  document.querySelectorAll("#cbChapterBox [data-opt]").forEach((b) => {
    const i = Number(b.dataset.opt);
    b.disabled = true;
    if (i === right) b.classList.add("correct");
    else if (i === idx) b.classList.add("incorrect");
  });

  const fb = $("cbFeedback");
  if (idx === right) {
    s.correct++;
    if (isMist()) removeMistake(q);
    fb.textContent = "Correct!";
    fb.style.color = "#42c99a";
  } else {
    addMistake(q, meta);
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
    markStudyDay();
    paintHud();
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
    : pct >= 50 ? "Achi koshish. Ghalat MCQs Mistake Notebook mein save ho gaye hain."
    : "Is unit ko dobara parh kar practice karein.";
  el.innerHTML = `
    <div class="quiz-result">
      <h3>${esc(cp.unitName)}</h3>
      <p>Correct: ${s.correct} / ${total}</p>
      <h2>${pct}%</h2>
      <p>${msg}</p>
      <div class="admin-actions" style="justify-content:center">
        <button type="button" class="btn" data-act="again">Practice Again</button>
        <button type="button" class="btn btn-secondary" data-act="back">Back to Units</button>
      </div>
    </div>`;
}

async function saveChapterResult() {
  const s = cp.s;
  const user = auth.currentUser;
  if (!s || !user || state.isOwner) return;

  const total = s.list.length;
  const pct = Math.round((s.correct / total) * 100);
  const subject = isMist() ? "All" : cp.subject;

  try {
    await addDoc(collection(db, "studentProgress", user.uid, "tests"), {
      subject,
      chapter: cp.unitName,
      unitNo: cp.unitNo,
      type: isMist() ? "mistake-review" : "chapter-practice",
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
      isMist() ? "mistake_review" : "chapter_practice",
      `${isMist() ? "Mistakes" : cp.subject + " · " + cp.unitName}: ${s.correct}/${total}`,
      {
        totalTests: increment(1),
        totalAttempted: increment(s.answered),
        totalCorrect: increment(s.correct),
        practiceSessions: increment(1)
      }
    );

    if (typeof window.cbRefreshStudent === "function") window.cbRefreshStudent();
  } catch (err) {
    console.warn("Result not saved:", err.message);
  }
}

/* =====================================================
   8. NAV LINKS + START
===================================================== */
function addNavLinks() {
  const nav = $("navLinks");
  const lang = $("languageToggle");
  if (!nav || $("cbNavSyllabus")) return;
  [["cbNavSyllabus", "#chapterPractice", "Syllabus"], ["cbNavHub", "#studyHub", "Study Hub"]]
    .forEach(([id, href, label]) => {
      const a = document.createElement("a");
      a.id = id; a.href = href; a.textContent = label;
      a.addEventListener("click", () => nav.classList.remove("active"));
      nav.insertBefore(a, lang || null);
    });
}

buildCountdown();
buildChapterSection();
buildHud();
addNavLinks();
renderChapterBox();

loadCountdown().then((v) => {
  cd = v;
  paintCountdownStatic();
  tickCountdown();
  paintHud();
});

setInterval(() => { tickCountdown(); paintHud(); }, 1000);

onRole((s) => {
  if (s.user) { refreshChapterIndex(); pullDone(); }
  paintHud();
});
