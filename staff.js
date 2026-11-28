/* =========================================================
   staff.js  (NEW FILE)
   Owner admin: adds 4 tabs inside the existing admin dashboard
   Limited admins (Gmails you add): get a Staff Console with
   Bulk Upload, Chapter Bank and Student Activity.
   Access is enforced by Firestore rules (firestore.rules).
========================================================= */

import { auth, db } from "./firebase-config.js";

import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  collection,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import {
  ADMIN_UID,
  MCQ_CAP,
  LEVELS,
  CHAPTERS,
  canon,
  esc,
  $,
  parseTable,
  buildRecords,
  ago,
  toMs
} from "./mdcat-common.js";

let who = { role: null, email: "" };
let seq = 0;

const say = (el, text, bad = false) => {
  if (el) {
    el.textContent = text;
    el.style.color = bad ? "#ff7272" : "#52d6ee";
  }
};

const indexRef = () => doc(db, "chapterIndex", "main");

const updateIndex = map =>
  setDoc(indexRef(), { chapters: map, updatedAt: serverTimestamp() }, { merge: true });

/* =========================================================
   TABS
========================================================= */

const TABS = {
  upload: ["Bulk Upload", mountUpload],
  bank: ["Chapter Bank", mountBank],
  activity: ["Student Activity", mountActivity],
  staff: ["Staff Access", mountStaff]
};

const tabsFor = role => (role === "owner" ? ["upload", "bank", "activity", "staff"] : ["upload", "bank", "activity"]);

document.addEventListener("click", e => {
  const btn = e.target.closest(".admin-tab");
  if (!btn) return;

  const scope = btn.closest("#adminDashboard, #staffConsole");
  if (!scope) return;

  const panels = [...scope.querySelectorAll("[data-staff-panel]")];

  if (!btn.dataset.staffTab) {
    panels.forEach(p => (p.hidden = true));
    return;
  }

  const id = btn.dataset.staffTab;

  scope.querySelectorAll(".admin-tab").forEach(b => b.classList.toggle("active", b === btn));

  if (scope.id === "adminDashboard") {
    scope.querySelectorAll(".admin-tab-panel:not([data-staff-panel])").forEach(p => (p.hidden = true));
  }

  panels.forEach(p => (p.hidden = p.dataset.staffPanel !== id));

  const panel = panels.find(p => p.dataset.staffPanel === id);
  if (panel && !panel.dataset.ready) {
    panel.dataset.ready = "1";
    TABS[id][1](panel);
  }
});

/* =========================================================
   WHO IS SIGNED IN
========================================================= */

onAuthStateChanged(auth, async user => {
  const mine = ++seq;
  teardown();
  if (!user) return;

  const email = (user.email || "").toLowerCase();
  let role = null;

  if (user.uid === ADMIN_UID) {
    role = "owner";
  } else {
    try {
      const snap = await getDoc(doc(db, "subAdmins", email));
      if (snap.exists() && snap.data().active === true) role = "sub";
    } catch (error) {
      console.warn("Staff check failed:", error.message);
    }
  }

  if (mine !== seq || !role) return;

  who = { role, email };
  addNavLink();
  role === "owner" ? mountOwner() : mountSub();
});

function teardown() {
  document.querySelectorAll("[data-staff-injected]").forEach(n => n.remove());
  who = { role: null, email: "" };
}

function addNavLink() {
  const nav = $("navLinks");
  if (!nav) return;
  const a = document.createElement("a");
  a.href = "#admin";
  a.textContent = "Admin";
  a.dataset.staffInjected = "1";
  nav.insertBefore(a, $("languageToggle") || null);
}

function mountOwner() {
  const bar = document.querySelector("#adminDashboard .admin-tabs");
  const dash = $("adminDashboard");
  if (!bar || !dash) return;

  tabsFor("owner").forEach(id => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "admin-tab";
    b.dataset.staffTab = id;
    b.dataset.staffInjected = "1";
    b.textContent = TABS[id][0];
    bar.appendChild(b);

    const p = document.createElement("section");
    p.className = "admin-tab-panel staff-panel";
    p.dataset.staffPanel = id;
    p.dataset.staffInjected = "1";
    p.hidden = true;
    dash.appendChild(p);
  });
}

function mountSub() {
  const host = $("admin");
  if (!host) return;

  $("adminLoginPanel")?.setAttribute("hidden", "");

  const ids = tabsFor("sub");
  const c = document.createElement("div");
  c.id = "staffConsole";
  c.className = "staff-console";
  c.dataset.staffInjected = "1";
  c.innerHTML = `
    <div class="hud-bar">
      <span class="led"></span><span class="led"></span><span class="led"></span>
      <b>Staff console</b><em>Limited access</em>
      <button type="button" class="btn btn-secondary" id="staffOut">Logout</button>
    </div>
    <div class="admin-tabs">${ids.map(id => `<button type="button" class="admin-tab" data-staff-tab="${id}">${TABS[id][0]}</button>`).join("")}</div>
    ${ids.map(id => `<section class="admin-tab-panel staff-panel" data-staff-panel="${id}" hidden></section>`).join("")}`;

  host.appendChild(c);
  $("staffOut").addEventListener("click", () => signOut(auth));
  c.querySelector('[data-staff-tab="upload"]').click();
}

/* =========================================================
   BULK UPLOAD
========================================================= */

const TEMPLATE = `Subject,Chapter,Question,OptionA,OptionB,OptionC,OptionD,CorrectAnswer,Explanation
Biology,Acellular Life,"Which of these viruses is a retrovirus?",Influenza virus,HIV,Hepatitis A virus,Polio virus,B,"HIV is an RNA virus that uses reverse transcriptase."
Chemistry,Gases,"At constant temperature, doubling the pressure of a gas makes its volume:",Double,Half,Unchanged,Four times,B,"Boyle's law: P x V is constant."`;

function chapterOptions() {
  return LEVELS.flatMap(l =>
    l.subjects.map(s => {
      const items = CHAPTERS.filter(c => c.cls === l.id && c.subject === s);
      return `<optgroup label="${esc(l.label)} - ${esc(s)}">${items.map(c =>
        `<option value="${c.key}">${String(c.no).padStart(2, "0")} - ${esc(c.name)}</option>`).join("")}</optgroup>`;
    })
  ).join("");
}

function mountUpload(p) {
  const q = s => p.querySelector(s);

  p.innerHTML = `
    <h3>Bulk MCQ upload</h3>
    <p class="hub-note">One MCQ per row. Subject and Chapter columns are matched with the official PM&amp;DC MDCAT chapter list (chapter name or unit number). If your sheet has no Chapter column, pick the chapter below. In Excel, use Save As, CSV UTF-8.</p>
    <div class="admin-form-grid">
      <div>
        <label for="upCh">Chapter for sheets without a Chapter column</label>
        <select id="upCh"><option value="">Use the sheet's Chapter column</option>${chapterOptions()}</select>
      </div>
      <div>
        <label for="upMode">If the chapter already has MCQs</label>
        <select id="upMode">
          <option value="add">Add new MCQs, skip duplicates</option>
          <option value="replace">Replace all MCQs in that chapter</option>
        </select>
      </div>
    </div>
    <label for="upFile">CSV file</label>
    <input type="file" id="upFile" accept=".csv,.tsv,.txt,text/csv">
    <label for="upPaste">Or paste rows copied from Google Sheets</label>
    <textarea id="upPaste" rows="4" placeholder="Subject, Chapter, Question, OptionA, OptionB, OptionC, OptionD, CorrectAnswer, Explanation"></textarea>
    <div class="admin-actions">
      <button type="button" class="btn btn-secondary" id="upTpl">Download template</button>
      <button type="button" class="btn" id="upPrev">Preview</button>
      <button type="button" class="btn" id="upGo" disabled>Import MCQs</button>
    </div>
    <div id="upMsg" class="admin-message" aria-live="polite"></div>
    <div id="upBox"></div>
    <div id="upOut"></div>`;

  const msg = q("#upMsg");
  const go = q("#upGo");
  const prev = q("#upPrev");
  let recs = [];

  q("#upTpl").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/csv" }));
    a.download = "mcq-template.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  function renderPreview() {
    const ok = recs.filter(r => !r.errors.length);
    const bad = recs.length - ok.length;
    const byChapter = {};
    ok.forEach(r => (byChapter[r.chapter.key] = (byChapter[r.chapter.key] || 0) + 1));

    q("#upBox").innerHTML = `
      <div class="up-stats"><span>Rows <b class="digital">${recs.length}</b></span><span>Valid <b class="digital">${ok.length}</b></span><span>Errors <b class="digital">${bad}</b></span></div>
      ${Object.keys(byChapter).length ? `<p class="hub-note">${Object.entries(byChapter).map(([k, n]) => {
        const c = CHAPTERS.find(x => x.key === k);
        return esc(c.subject + " / " + c.name) + ": " + n;
      }).join(" | ")}</p>` : ""}
      <div class="table-scroll"><table class="data-table"><thead><tr><th>Row</th><th>Chapter</th><th>Question</th><th>Ans</th><th>Status</th></tr></thead><tbody>
        ${recs.slice(0, 60).map(r => `<tr class="${r.errors.length ? "bad" : ""}"><td>${r.row}</td><td>${esc(r.chapter?.name || "-")}</td><td>${esc(r.q.slice(0, 80))}</td><td>${r.a >= 0 ? "ABCD"[r.a] : "-"}</td><td>${r.errors.length ? esc(r.errors.join(", ")) : "OK"}</td></tr>`).join("")}
      </tbody></table></div>
      ${recs.length > 60 ? `<p class="hub-note">Showing the first 60 of ${recs.length} rows.</p>` : ""}`;

    go.disabled = ok.length === 0;
    say(msg, `${ok.length} valid MCQs ready.` + (bad ? ` ${bad} rows have errors and will be skipped.` : ""), ok.length === 0);
  }

  prev.addEventListener("click", async () => {
    q("#upOut").innerHTML = "";
    let text = q("#upPaste").value.trim();
    const file = q("#upFile").files[0];
    if (file) text = await file.text();

    if (!text) {
      say(msg, "Choose a CSV file or paste rows first.", true);
      return;
    }

    try {
      const fixed = CHAPTERS.find(c => c.key === q("#upCh").value) || null;
      recs = buildRecords(parseTable(text), fixed);
      renderPreview();
    } catch (error) {
      recs = [];
      go.disabled = true;
      q("#upBox").innerHTML = "";
      say(msg, error.message, true);
    }
  });

  go.addEventListener("click", async () => {
    const ok = recs.filter(r => !r.errors.length);
    if (!ok.length) return;

    const mode = q("#upMode").value;
    const warning = mode === "replace" ? " This REPLACES the existing MCQs in those chapters." : "";
    if (!confirm(`Import ${ok.length} MCQs?${warning}`)) return;

    go.disabled = true;
    prev.disabled = true;

    const groups = {};
    ok.forEach(r => (groups[r.chapter.key] ||= { ch: r.chapter, items: [] }).items.push(r));

    const map = {};
    const report = [];
    let added = 0;

    try {
      let n = 0;
      const total = Object.keys(groups).length;

      for (const [key, g] of Object.entries(groups)) {
        say(msg, `Importing chapter ${++n} of ${total}: ${g.ch.name}...`);

        const ref = doc(db, "chapterBank", key);
        const snap = await getDoc(ref);
        const old = snap.exists() ? snap.data().questions || [] : [];
        const list = mode === "replace" ? [] : old.slice();
        const seen = new Set(list.map(x => canon(x.q)));
        let a = 0, d = 0, f = 0;

        for (const r of g.items) {
          const k = canon(r.q);
          if (seen.has(k)) { d++; continue; }
          if (list.length >= MCQ_CAP) { f++; continue; }
          seen.add(k);
          list.push({ q: r.q, o: r.o, a: r.a, e: r.e });
          a++;
        }

        await setDoc(ref, {
          cls: g.ch.cls,
          subject: g.ch.subject,
          chapter: g.ch.name,
          no: g.ch.no,
          count: list.length,
          questions: list,
          updatedAt: serverTimestamp(),
          updatedBy: who.email
        });

        map[key] = { count: list.length };
        added += a;
        report.push(`${g.ch.subject} / ${g.ch.name}: +${a}` + (d ? `, ${d} duplicates skipped` : "") + (f ? `, ${f} over the ${MCQ_CAP} limit` : "") + ` (now ${list.length})`);
      }

      await updateIndex(map);
      say(msg, `Done. ${added} MCQs added.`);
      q("#upOut").innerHTML = `<div class="import-report"><h4>Import report</h4>${report.map(x => `<p>${esc(x)}</p>`).join("")}</div>`;
    } catch (error) {
      console.error(error);
      say(msg, "Import stopped: " + (error.message || "unknown error") + ". Chapters already written are saved.", true);
      if (Object.keys(map).length) {
        try { await updateIndex(map); } catch (e) { /* ignore */ }
      }
    } finally {
      go.disabled = false;
      prev.disabled = false;
    }
  });
}

/* =========================================================
   CHAPTER BANK
========================================================= */

function mountBank(p) {
  p.innerHTML = `
    <h3>Chapter bank</h3>
    <p class="hub-note" id="bkTop">Loading...</p>
    <div id="bkList"></div>
    <div id="bkView"></div>`;

  const top = p.querySelector("#bkTop");
  const list = p.querySelector("#bkList");
  const view = p.querySelector("#bkView");
  let idx = {};

  function draw() {
    const total = Object.values(idx).reduce((n, c) => n + (c.count || 0), 0);
    top.textContent = `${total} MCQs in the chapter bank.`;

    list.innerHTML = LEVELS.flatMap(l =>
      l.subjects.map(s => {
        const items = CHAPTERS.filter(c => c.cls === l.id && c.subject === s);
        return `<h4>${esc(l.label)} - ${esc(s)}</h4>` + items.map(c => {
          const n = idx[c.key]?.count || 0;
          return `<div class="bank-row ${n ? "" : "empty"}"><span>${String(c.no).padStart(2, "0")}</span><b>${esc(c.name)}</b><em>${n} MCQs</em>${n ? `<button type="button" class="btn btn-secondary" data-browse="${c.key}">Browse</button>` : ""}</div>`;
        }).join("");
      })
    ).join("");
  }

  async function load() {
    try {
      const snap = await getDoc(indexRef());
      idx = snap.exists() ? snap.data().chapters || {} : {};
    } catch (error) {
      say(top, "Could not load the chapter bank. Check Firestore rules.", true);
      return;
    }
    draw();
  }

  async function browse(key) {
    const ch = CHAPTERS.find(c => c.key === key);
    view.innerHTML = `<p class="hub-note">Loading ${esc(ch.name)}...</p>`;

    const ref = doc(db, "chapterBank", key);
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : null;
    const qs = data?.questions || [];

    view.innerHTML = `
      <div class="bank-view">
        <h4>${esc(ch.subject)} - ${esc(ch.name)} (${qs.length} MCQs)</h4>
        ${who.role === "owner" ? `<button type="button" class="btn btn-danger" data-wipe>Delete all MCQs in this chapter</button>` : ""}
        ${qs.slice(0, 100).map((x, i) => `
          <div class="bank-q">
            <p>${i + 1}. ${esc(x.q)}</p>
            <small>${x.o.map((o, k) => `${"ABCD"[k]}${k === x.a ? " (correct)" : ""}: ${esc(o)}`).join(" | ")}</small>
            <button type="button" class="btn btn-secondary" data-del="${i}">Delete</button>
          </div>`).join("")}
        ${qs.length > 100 ? `<p class="hub-note">Showing the first 100 MCQs.</p>` : ""}
      </div>`;
    view.scrollIntoView({ behavior: "smooth", block: "start" });

    view.onclick = async e => {
      const del = e.target.closest("[data-del]");
      const wipe = e.target.closest("[data-wipe]");

      try {
        if (del && confirm("Delete this MCQ?")) {
          qs.splice(Number(del.dataset.del), 1);
          await setDoc(ref, { ...data, questions: qs, count: qs.length, updatedAt: serverTimestamp(), updatedBy: who.email });
          await updateIndex({ [key]: { count: qs.length } });
          idx[key] = { count: qs.length };
          draw();
          browse(key);
        } else if (wipe && confirm(`Delete ALL MCQs in "${ch.name}"? This cannot be undone.`)) {
          await deleteDoc(ref);
          await updateIndex({ [key]: { count: 0 } });
          idx[key] = { count: 0 };
          view.innerHTML = "";
          draw();
        }
      } catch (error) {
        console.error(error);
        say(top, "Could not change this chapter: " + error.message, true);
      }
    };
  }

  list.addEventListener("click", e => {
    const b = e.target.closest("[data-browse]");
    if (b) browse(b.dataset.browse);
  });

  load();
}

/* =========================================================
   STUDENT ACTIVITY
========================================================= */

function mountActivity(p) {
  p.innerHTML = `
    <h3>Student activity</h3>
    <div class="admin-actions">
      <input id="acSearch" type="search" placeholder="Search name or Gmail">
      <button type="button" class="btn btn-secondary" id="acRefresh">Refresh</button>
      <button type="button" class="btn btn-secondary" id="acCsv">Download CSV</button>
    </div>
    <div id="acStats" class="up-stats"></div>
    <div id="acMsg" class="admin-message" aria-live="polite"></div>
    <div id="acList"></div>`;

  const q = s => p.querySelector(s);
  let rows = [];

  const accuracy = r => (Number(r.totalAttempted) ? Math.round((Number(r.totalCorrect || 0) / Number(r.totalAttempted)) * 100) + "%" : "-");

  function draw() {
    const term = q("#acSearch").value.trim().toLowerCase();
    const shown = rows.filter(r => !term || (r.name || "").toLowerCase().includes(term) || (r.email || "").toLowerCase().includes(term));
    const day = Date.now() - 86400000;

    q("#acStats").innerHTML = `
      <span>Students <b class="digital">${rows.length}</b></span>
      <span>Active today <b class="digital">${rows.filter(r => toMs(r.lastLogin) > day).length}</b></span>
      <span>Tests <b class="digital">${rows.reduce((n, r) => n + Number(r.totalTests || 0), 0)}</b></span>
      <span>Focus min <b class="digital">${rows.reduce((n, r) => n + Number(r.focusMinutes || 0), 0)}</b></span>`;

    q("#acList").innerHTML = shown.map(r => `
      <div class="act-row" data-id="${esc(r.id)}">
        <div class="act-main"><b>${esc(r.name || "Student")}</b><small>${esc(r.email || "")}</small></div>
        <div class="act-meta">
          <span>Last login <b>${ago(toMs(r.lastLogin))}</b></span>
          <span>Logins <b>${Number(r.loginCount || 0)}</b></span>
          <span>Tests <b>${Number(r.totalTests || 0)}</b></span>
          <span>Accuracy <b>${accuracy(r)}</b></span>
          <span>Focus <b>${Number(r.focusMinutes || 0)} min</b></span>
        </div>
        ${r.lastActivity ? `<small class="act-last">Last activity: ${esc(r.lastActivity)} (${ago(toMs(r.lastActive))})</small>` : ""}
        <button type="button" class="btn btn-secondary" data-tests="${esc(r.id)}">Test results</button>
        <div class="act-detail" hidden></div>
      </div>`).join("") || `<p class="hub-note">No students match.</p>`;
  }

  async function load() {
    say(q("#acMsg"), "Loading students...");
    try {
      const snap = await getDocs(query(collection(db, "studentProgress"), orderBy("lastLogin", "desc"), limit(100)));
      rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      say(q("#acMsg"), rows.length ? `Showing the ${rows.length} most recent students.` : "No students have signed in yet.");
      draw();
    } catch (error) {
      console.error(error);
      say(q("#acMsg"), "Could not load students. Check that the new Firestore rules are published.", true);
    }
  }

  q("#acList").addEventListener("click", async e => {
    const b = e.target.closest("[data-tests]");
    if (!b) return;

    const box = b.parentElement.querySelector(".act-detail");
    if (!box.hidden) { box.hidden = true; return; }

    box.hidden = false;
    box.textContent = "Loading...";

    try {
      const snap = await getDocs(query(collection(db, "studentProgress", b.dataset.tests, "tests"), orderBy("createdAt", "desc"), limit(15)));
      box.innerHTML = snap.empty
        ? `<p class="hub-note">No tests yet.</p>`
        : snap.docs.map(d => {
            const t = d.data();
            const when = toMs(t.createdAt);
            return `<div class="act-test"><span>${when ? new Date(when).toLocaleDateString() : "-"}</span><b>${esc(t.chapter ? t.subject + " - " + t.chapter : t.subject || "Test")}</b><em>${Number(t.percentage || 0)}% (${Number(t.correct || 0)}/${Number(t.total || 0)})</em></div>`;
          }).join("");
    } catch (error) {
      box.textContent = "Could not load test results.";
    }
  });

  q("#acSearch").addEventListener("input", draw);
  q("#acRefresh").addEventListener("click", load);

  q("#acCsv").addEventListener("click", () => {
    const cell = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["Name", "Email", "Last login", "Logins", "Tests", "MCQs attempted", "Accuracy", "Focus minutes", "Last activity"];
    const lines = rows.map(r => [
      r.name, r.email, toMs(r.lastLogin) ? new Date(toMs(r.lastLogin)).toLocaleString() : "",
      r.loginCount || 0, r.totalTests || 0, r.totalAttempted || 0, accuracy(r), r.focusMinutes || 0, r.lastActivity || ""
    ].map(cell).join(","));

    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([[header.map(cell).join(","), ...lines].join("\n")], { type: "text/csv" }));
    a.download = "student-activity.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  load();
}

/* =========================================================
   STAFF ACCESS (owner only)
========================================================= */

function mountStaff(p) {
  p.innerHTML = `
    <h3>Staff access</h3>
    <p class="hub-note">Add the Gmail of a person who should get limited admin access. They sign in with Google as usual. No password is needed. They can upload MCQs, manage the chapter bank and see student activity. They cannot touch payments, plans, website content or contributors.</p>
    <div class="admin-actions">
      <input id="sfEmail" type="email" placeholder="staff@gmail.com">
      <button type="button" class="btn" id="sfAdd">Add staff</button>
    </div>
    <div id="sfMsg" class="admin-message" aria-live="polite"></div>
    <div id="sfList"></div>`;

  const q = s => p.querySelector(s);

  async function load() {
    try {
      const snap = await getDocs(collection(db, "subAdmins"));
      q("#sfList").innerHTML = snap.empty
        ? `<p class="hub-note">No staff added yet.</p>`
        : snap.docs.map(d => {
            const s = d.data();
            return `<div class="bank-row"><b>${esc(s.email || d.id)}</b><em>${s.active ? "Active" : "Paused"}</em>
              <button type="button" class="btn btn-secondary" data-toggle="${esc(d.id)}" data-on="${s.active ? 1 : 0}">${s.active ? "Pause" : "Activate"}</button>
              <button type="button" class="btn btn-danger" data-remove="${esc(d.id)}">Remove</button></div>`;
          }).join("");
    } catch (error) {
      say(q("#sfMsg"), "Could not load staff. Check that the new Firestore rules are published.", true);
    }
  }

  q("#sfAdd").addEventListener("click", async () => {
    const email = q("#sfEmail").value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      say(q("#sfMsg"), "Enter a valid Gmail address.", true);
      return;
    }

    try {
      await setDoc(doc(db, "subAdmins", email), { email, active: true, addedAt: serverTimestamp(), addedBy: who.email });
      q("#sfEmail").value = "";
      say(q("#sfMsg"), email + " added. They can now sign in with Google and open the Admin section.");
      load();
    } catch (error) {
      say(q("#sfMsg"), "Could not add staff: " + error.message, true);
    }
  });

  q("#sfList").addEventListener("click", async e => {
    const t = e.target.closest("[data-toggle]");
    const r = e.target.closest("[data-remove]");

    try {
      if (t) {
        await setDoc(doc(db, "subAdmins", t.dataset.toggle), { active: t.dataset.on !== "1" }, { merge: true });
        load();
      } else if (r && confirm("Remove this staff member?")) {
        await deleteDoc(doc(db, "subAdmins", r.dataset.remove));
        load();
      }
    } catch (error) {
      say(q("#sfMsg"), "Could not update staff: " + error.message, true);
    }
  });

  load();
}
