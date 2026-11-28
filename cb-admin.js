/* CHEMPHYBIO — Control Hub: bulk MCQ upload, units, student activity, countdown, sub-admins */
import { auth, db } from "./firebase-config.js";
import {
  collection, doc, getDoc, getDocs, setDoc, deleteDoc,
  query, orderBy, limit, serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { SUBJECTS, unitId } from "./syllabus.js";
import {
  $, esc, fmtTime, norm, state, onRole,
  loadChapterIndex, getUnits, clearChapterCache, loadCountdown, setCountdownCache
} from "./cb-shared.js";

const MAX_PER_UNIT = 500;
const up = { valid: [] };
let studentRows = [];
let studentsLoaded = false;

function allowed(need) {
  if (state.isOwner) return true;
  if (!state.sub) return false;
  if (need === "upload") return state.sub.canUpload === true;
  if (need === "students") return state.sub.canViewStudents === true;
  return false;
}

const subOptions = SUBJECTS.map((s) => `<option value="${s.key}">${s.key}</option>`).join("");

/* =====================================================
   BUILD PANEL
===================================================== */
function buildTools() {
  if ($("cbTools")) return;
  const host = $("admin");
  if (!host) return;

  const box = document.createElement("div");
  box.id = "cbTools";
  box.className = "cb-tools cb-frame";
  box.hidden = true;
  box.innerHTML = `
    <div class="cb-tools-head">
      <div><span class="section-kicker">CONTROL HUB</span><h3>Admin Tools</h3></div>
      <span class="cb-role-chip" id="cbRoleChip"></span>
    </div>
    <div class="admin-tabs" id="cbToolTabs"></div>

    <div class="cb-tool-panel" id="cbPanel-upload" hidden>
      <h3>Bulk MCQ Upload (Unit-wise)</h3>
      <div class="admin-form-grid">
        <div><label for="cbUpSub">Subject</label><select id="cbUpSub">${subOptions}</select></div>
        <div><label for="cbUpUnit">Unit</label><select id="cbUpUnit"></select></div>
      </div>
      <label for="cbUpMode">Agar MCQs pehle se hon</label>
      <select id="cbUpMode">
        <option value="add">Naye MCQs add karein (duplicate skip)</option>
        <option value="replace">Unit ke saare MCQs replace karein</option>
      </select>
      <label for="cbUpFile">Excel (.xlsx) ya CSV file</label>
      <input type="file" id="cbUpFile" accept=".xlsx,.csv">
      <p class="cb-hint">Columns: question, optionA, optionB, optionC, optionD, correctAnswer (A/B/C/D), explanation (optional). Ek unit mein maximum ${MAX_PER_UNIT} MCQs.</p>
      <div class="admin-actions">
        <button type="button" class="btn btn-secondary" id="cbUpSample">Sample CSV</button>
        <button type="button" class="btn" id="cbUpPreview">Preview</button>
        <button type="button" class="btn" id="cbUpImport" disabled>Import</button>
      </div>
      <p class="status-message" id="cbUpMsg"></p>
      <div id="cbUpPreviewBox"></div>
    </div>

    <div class="cb-tool-panel" id="cbPanel-chapters" hidden>
      <h3>Units Overview</h3>
      <label for="cbChSub">Subject</label>
      <select id="cbChSub">${subOptions}</select>
      <div id="cbChList"></div>
      <div id="cbChEditor">
        <h3>Unit names edit karein</h3>
        <p class="cb-hint">Har line mein ek unit (PMDC order). MCQs upload karne ke baad unit ki tarteeb na badlein, sirf naam theek karein ya aakhir mein naya unit jodein.</p>
        <textarea id="cbChEdit" rows="10"></textarea>
        <div class="admin-actions">
          <button type="button" class="btn" id="cbChSave">Save unit list</button>
          <button type="button" class="btn btn-secondary" id="cbChReset">Official list par wapis</button>
        </div>
      </div>
      <p class="status-message" id="cbChMsg"></p>
    </div>

    <div class="cb-tool-panel" id="cbPanel-students" hidden>
      <h3>Student Activity</h3>
      <div class="admin-actions">
        <button type="button" class="btn" id="cbStRefresh">Refresh</button>
        <button type="button" class="btn btn-secondary" id="cbStExport">Download CSV</button>
      </div>
      <input id="cbStSearch" type="search" placeholder="Name ya Gmail search karein">
      <div id="cbStSummary" class="cb-summary"></div>
      <div id="cbStList"><p>Refresh dabayein.</p></div>
    </div>

    <div class="cb-tool-panel" id="cbPanel-settings" hidden>
      <h3>Exam Countdown Settings</h3>
      <p class="cb-hint">PMDC jab MDCAT ki official date announce kare, yahan date set karke "official" tick kar dein.</p>
      <label for="cbSetLabel">Label</label>
      <input id="cbSetLabel" type="text" maxlength="40" placeholder="MDCAT 2027">
      <label for="cbSetDate">Date &amp; time</label>
      <input id="cbSetDate" type="datetime-local">
      <label><input type="checkbox" id="cbSetOfficial"> PMDC ne ye date official announce kar di hai</label>
      <button type="button" class="btn" id="cbSetSave">Save countdown</button>
      <p class="status-message" id="cbSetMsg"></p>
    </div>

    <div class="cb-tool-panel" id="cbPanel-subadmins" hidden>
      <h3>Sub-Admins (limited access)</h3>
      <p class="cb-hint">Gmail add karein. Wo Google se login karke Control Hub use kar sakte hain. Password ki zaroorat nahi.</p>
      <label for="cbSaEmail">Gmail</label>
      <input id="cbSaEmail" type="email" placeholder="example@gmail.com">
      <label><input type="checkbox" id="cbSaUpload" checked> MCQ upload kar sakta hai</label>
      <label><input type="checkbox" id="cbSaStudents" checked> Student activity dekh sakta hai</label>
      <button type="button" class="btn" id="cbSaAdd">Add Sub-Admin</button>
      <p class="status-message" id="cbSaMsg"></p>
      <div id="cbSaList"></div>
    </div>`;

  const dash = $("adminDashboard");
  if (dash) dash.after(box); else host.appendChild(box);

  box.addEventListener("click", onToolsClick);
  box.addEventListener("change", onToolsChange);
  box.addEventListener("input", (e) => { if (e.target.id === "cbStSearch") renderStudents(); });
}

const TABS = [
  { id: "upload", label: "Bulk Upload", ok: () => allowed("upload") },
  { id: "chapters", label: "Units", ok: () => allowed("upload") },
  { id: "students", label: "Student Activity", ok: () => allowed("students") },
  { id: "settings", label: "Countdown", ok: () => state.isOwner },
  { id: "subadmins", label: "Sub-Admins", ok: () => state.isOwner }
];

function applyRole() {
  buildTools();
  const box = $("cbTools");
  if (!box) return;

  const tabs = TABS.filter((t) => t.ok());
  const visible = tabs.length > 0 && (state.isOwner || !!state.sub);
  box.hidden = !visible;
  toggleNavLink(visible);
  if (!visible) return;

  $("cbRoleChip").textContent = state.isOwner ? "OWNER" : "SUB-ADMIN";
  $("cbChEditor").hidden = !state.isOwner;
  $("cbToolTabs").innerHTML = tabs
    .map((t) => `<button type="button" class="admin-tab" data-tab="${t.id}">${t.label}</button>`)
    .join("");
  openTab(tabs[0].id);
}

function toggleNavLink(show) {
  const nav = $("navLinks");
  let link = $("cbNavHubAdmin");
  if (show && nav && !link) {
    link = document.createElement("a");
    link.id = "cbNavHubAdmin";
    link.href = "#cbTools";
    link.textContent = "Control Hub";
    link.addEventListener("click", () => nav.classList.remove("active"));
    nav.insertBefore(link, $("languageToggle") || null);
  }
  if (link) link.hidden = !show;
}

function openTab(id) {
  document.querySelectorAll(".cb-tool-panel").forEach((p) => { p.hidden = p.id !== "cbPanel-" + id; });
  document.querySelectorAll("#cbToolTabs .admin-tab").forEach((b) =>
    b.classList.toggle("active", b.dataset.tab === id));

  if (id === "upload") fillUnitSelect();
  if (id === "chapters") renderUnitOverview();
  if (id === "students" && !studentsLoaded) loadStudentsList();
  if (id === "settings") loadSettings();
  if (id === "subadmins") loadSubAdmins();
}

function onToolsClick(e) {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tab) openTab(b.dataset.tab);
  else if (b.id === "cbUpSample") downloadSample();
  else if (b.id === "cbUpPreview") doPreview();
  else if (b.id === "cbUpImport") doImport();
  else if (b.id === "cbChSave") saveUnits(false);
  else if (b.id === "cbChReset") saveUnits(true);
  else if (b.dataset.clear) clearUnit(Number(b.dataset.clear));
  else if (b.id === "cbStRefresh") loadStudentsList();
  else if (b.id === "cbStExport") exportCSV();
  else if (b.dataset.detail) toggleDetail(b.dataset.detail);
  else if (b.id === "cbSetSave") saveSettings();
  else if (b.id === "cbSaAdd") addSubAdmin();
  else if (b.dataset.saToggle) toggleSubAdmin(b.dataset.saToggle, b.dataset.active === "true");
  else if (b.dataset.saRemove) removeSubAdmin(b.dataset.saRemove);
}

function onToolsChange(e) {
  const id = e.target.id;
  if (id === "cbUpSub") fillUnitSelect();
  if (id === "cbChSub") renderUnitOverview();
  if (id === "cbUpFile") {
    up.valid = [];
    $("cbUpImport").disabled = true;
    $("cbUpPreviewBox").innerHTML = "";
    $("cbUpMsg").textContent = "";
  }
}

/* =====================================================
   BULK UPLOAD
===================================================== */
async function fillUnitSelect() {
  const idx = await loadChapterIndex(true);
  const sub = $("cbUpSub").value;
  $("cbUpUnit").innerHTML = getUnits(idx, sub)
    .map((n, i) => `<option value="${i + 1}">Unit ${String(i + 1).padStart(2, "0")} · ${esc(n)}</option>`)
    .join("");
}

const headerKey = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");

function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], next = text[i + 1];
    if (ch === '"' && quoted && next === '"') { cell += '"'; i++; }
    else if (ch === '"') { quoted = !quoted; }
    else if (ch === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && next === "\n") i++;
      row.push(cell.trim());
      if (row.some((v) => v !== "")) rows.push(row);
      row = []; cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}

function loadSheetJS() {
  return new Promise((resolve, reject) => {
    if (window.XLSX) return resolve(window.XLSX);
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
    s.onload = () => resolve(window.XLSX);
    s.onerror = () => reject(new Error("Excel reader load nahi hua. Internet check karein ya CSV use karein."));
    document.head.appendChild(s);
  });
}

async function readFileRows(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (ext === "csv") return parseCSV((await file.text()).replace(/^\uFEFF/, ""));
  if (ext === "xlsx" || ext === "xls") {
    const X = await loadSheetJS();
    const wb = X.read(await file.arrayBuffer(), { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return X.utils.sheet_to_json(ws, { header: 1, defval: "" })
      .map((r) => r.map((c) => String(c ?? "").trim()));
  }
  throw new Error("Sirf .xlsx ya .csv file select karein.");
}

function buildRecords(rows) {
  if (rows.length < 2) throw new Error("File mein header aur kam az kam 1 question hona chahiye.");

  const head = rows[0].map(headerKey);
  const need = ["question", "optiona", "optionb", "optionc", "optiond"];
  const ansCol = head.includes("correctanswer") ? "correctanswer" : head.includes("answer") ? "answer" : null;
  const missing = need.filter((h) => !head.includes(h));
  if (!ansCol) missing.push("correctAnswer");
  if (missing.length) throw new Error("Missing columns: " + missing.join(", "));

  const explCol = head.includes("explanation") ? "explanation" : head.includes("solution") ? "solution" : null;
  const get = (r, h) => String(r[head.indexOf(h)] ?? "").trim();
  const seen = new Set();

  return rows.slice(1)
    .filter((r) => r.some((c) => String(c).trim()))
    .map((r, i) => {
      const options = [get(r, "optiona"), get(r, "optionb"), get(r, "optionc"), get(r, "optiond")];
      const letter = get(r, ansCol).toUpperCase().slice(0, 1);
      const rec = {
        row: i + 2,
        question: get(r, "question"),
        options,
        answer: "ABCD".indexOf(letter),
        explanation: explCol ? get(r, explCol) : "",
        errors: []
      };
      if (!rec.question) rec.errors.push("Question missing");
      if (options.some((o) => !o)) rec.errors.push("Option missing");
      if (rec.answer < 0) rec.errors.push("Answer must be A/B/C/D");
      if (!rec.errors.length) {
        const k = norm(rec.question);
        if (seen.has(k)) rec.errors.push("Duplicate in file");
        else seen.add(k);
      }
      return rec;
    });
}

function renderPreview(recs) {
  const bad = recs.length - up.valid.length;
  $("cbUpPreviewBox").innerHTML = `
    <div class="cb-summary"><span>Total: <b>${recs.length}</b></span><span>Valid: <b>${up.valid.length}</b></span><span>Errors: <b>${bad}</b></span></div>
    <div class="cb-table-wrap">
      <table class="cb-table">
        <thead><tr><th>#</th><th>Question</th><th>Ans</th><th>Status</th></tr></thead>
        <tbody>
          ${recs.slice(0, 30).map((r) => `
            <tr><td>${r.row}</td><td>${esc(r.question).slice(0, 90)}</td>
            <td>${r.answer >= 0 ? "ABCD"[r.answer] : "-"}</td>
            <td>${r.errors.length ? esc(r.errors.join(", ")) : "OK"}</td></tr>`).join("")}
        </tbody>
      </table>
    </div>
    ${recs.length > 30 ? `<p class="cb-hint">Pehle 30 rows dikhai gayi hain.</p>` : ""}`;
}

async function doPreview() {
  const f = $("cbUpFile").files[0];
  const msg = $("cbUpMsg");
  if (!f) { msg.textContent = "Pehle file select karein."; return; }
  msg.textContent = "File parh raha hoon...";
  try {
    const recs = buildRecords(await readFileRows(f));
    up.valid = recs.filter((r) => !r.errors.length);
    renderPreview(recs);
    msg.textContent = `${up.valid.length} valid, ${recs.length - up.valid.length} errors.`;
    $("cbUpImport").disabled = up.valid.length === 0;
  } catch (e) {
    up.valid = [];
    $("cbUpImport").disabled = true;
    msg.textContent = e.message || "File read nahi hui.";
  }
}

async function doImport() {
  if (!allowed("upload") || !auth.currentUser) return;
  const msg = $("cbUpMsg");
  const sub = $("cbUpSub").value;
  const no = Number($("cbUpUnit").value);
  const mode = $("cbUpMode").value;

  if (!no) { msg.textContent = "Unit select karein."; return; }
  if (!up.valid.length) { msg.textContent = "Pehle Preview karein."; return; }
  if (mode === "replace" &&
      !confirm("Is unit ke purane MCQs delete ho kar naye import honge. Continue?")) return;

  $("cbUpImport").disabled = true;
  msg.textContent = "Import ho raha hai...";

  try {
    const idx = await loadChapterIndex();
    const unitName = getUnits(idx, sub)[no - 1] || ("Unit " + no);
    const id = unitId(sub, no);
    const ref = doc(db, "chapterBank", id);

    let existing = [];
    if (mode === "add") {
      const snap = await getDoc(ref);
      if (snap.exists()) existing = snap.data().questions || [];
    }

    const seen = new Set(existing.map((q) => norm(q.question)));
    const merged = [...existing];
    let added = 0, dup = 0;

    up.valid.forEach((r) => {
      const k = norm(r.question);
      if (seen.has(k)) { dup++; return; }
      seen.add(k);
      merged.push({ question: r.question, options: r.options, answer: r.answer, explanation: r.explanation });
      added++;
    });

    if (merged.length > MAX_PER_UNIT) {
      throw new Error(`Is unit mein ${MAX_PER_UNIT} se zyada MCQs nahi ho sakte (ab ${merged.length} banenge).`);
    }
    if (new Blob([JSON.stringify(merged)]).size > 900000) {
      throw new Error("Unit data bohat bara hai. Kuch MCQs kam karein.");
    }

    await setDoc(ref, {
      subject: sub, unitNo: no, unit: unitName,
      count: merged.length, questions: merged,
      updatedAt: serverTimestamp(), updatedBy: auth.currentUser.email || ""
    });

    await setDoc(doc(db, "chapterIndex", "main"), {
      counts: { [id]: merged.length },
      stamps: { [id]: Date.now() },
      updatedAt: serverTimestamp()
    }, { merge: true });

    clearChapterCache(id);
    await loadChapterIndex(true);

    msg.textContent = `Done! ${added} naye MCQs add hue, ${dup} duplicate skip hue. Ab total: ${merged.length}.`;
    up.valid = [];
    $("cbUpPreviewBox").innerHTML = "";
  } catch (e) {
    console.error("Import error:", e);
    msg.textContent = e.message || "Import fail ho gaya.";
    $("cbUpImport").disabled = false;
  }
}

function downloadSample() {
  const csv = "\uFEFFquestion,optionA,optionB,optionC,optionD,correctAnswer,explanation\n" +
    '"Powerhouse of the cell is?","Nucleus","Mitochondria","Ribosome","Golgi body","B","Mitochondria produce ATP."\n';
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "chemphybio-mcq-sample.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* =====================================================
   UNITS OVERVIEW + EDITOR
===================================================== */
async function renderUnitOverview() {
  const idx = await loadChapterIndex(true);
  const sub = $("cbChSub").value;
  const names = getUnits(idx, sub);

  $("cbChList").innerHTML = names.map((n, i) => {
    const c = Number(idx.counts[unitId(sub, i + 1)] || 0);
    return `<div class="cb-row">
      <span>${String(i + 1).padStart(2, "0")} &middot; ${esc(n)}</span>
      <b>${c} MCQs</b>
      ${state.isOwner && c ? `<button type="button" class="btn btn-danger" data-clear="${i + 1}">Clear</button>` : ""}
    </div>`;
  }).join("");

  $("cbChEdit").value = names.join("\n");
}

async function saveUnits(reset) {
  if (!state.isOwner) return;
  const sub = $("cbChSub").value;
  const lines = reset ? [] : $("cbChEdit").value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => l.slice(0, 80));

  try {
    await setDoc(doc(db, "chapterIndex", "main"), {
      syllabus: { [sub]: lines },
      updatedAt: serverTimestamp()
    }, { merge: true });
    $("cbChMsg").textContent = reset ? "Official list wapis aa gayi." : "Unit list save ho gayi.";
    renderUnitOverview();
  } catch (e) {
    $("cbChMsg").textContent = e.message || "Save nahi hua.";
  }
}

async function clearUnit(no) {
  if (!state.isOwner) return;
  const sub = $("cbChSub").value;
  if (!confirm(`${sub} Unit ${no} ke saare MCQs delete karne hain?`)) return;
  const id = unitId(sub, no);
  try {
    await deleteDoc(doc(db, "chapterBank", id));
    await setDoc(doc(db, "chapterIndex", "main"), {
      counts: { [id]: 0 }, stamps: { [id]: Date.now() }
    }, { merge: true });
    clearChapterCache(id);
    $("cbChMsg").textContent = "Unit MCQs delete ho gaye.";
    renderUnitOverview();
  } catch (e) {
    $("cbChMsg").textContent = e.message || "Delete nahi hua.";
  }
}

/* =====================================================
   STUDENT ACTIVITY
===================================================== */
const ms = (t) => t?.toMillis?.() || 0;

async function loadStudentsList() {
  const list = $("cbStList");
  list.innerHTML = "<p>Loading...</p>";
  try {
    const snap = await getDocs(collection(db, "studentProgress"));
    studentRows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    studentRows.sort((a, b) => ms(b.lastActivity || b.lastLogin) - ms(a.lastActivity || a.lastLogin));
    studentsLoaded = true;
    renderStudents();
  } catch (e) {
    list.innerHTML = `<p class="status-message">Error: ${esc(e.message)}</p>`;
  }
}

function renderStudents() {
  const q = norm($("cbStSearch")?.value);
  const rows = studentRows.filter((r) => !q || norm(r.name + " " + r.email).includes(q));
  const dayAgo = Date.now() - 86400000;
  const active = studentRows.filter((r) => ms(r.lastActivity || r.lastLogin) > dayAgo).length;
  const tests = studentRows.reduce((n, r) => n + Number(r.totalTests || 0), 0);

  $("cbStSummary").innerHTML =
    `<span>Students: <b>${studentRows.length}</b></span>
     <span>Active (24h): <b>${active}</b></span>
     <span>Total tests: <b>${tests}</b></span>`;

  $("cbStList").innerHTML = rows.length ? rows.map((r) => {
    const acc = Number(r.totalAttempted) ? Math.round((Number(r.totalCorrect || 0) / Number(r.totalAttempted)) * 100) : 0;
    return `<div class="cb-student">
      <div class="cb-student-main"><strong>${esc(r.name || "Student")}</strong><small>${esc(r.email || "")}</small></div>
      <div class="cb-student-stats">
        <span>Logins ${Number(r.loginCount || 0)}</span>
        <span>Tests ${Number(r.totalTests || 0)}</span>
        <span>Accuracy ${acc}%</span>
        <span>Syllabus ${Number(r.syllabusPct || 0)}%</span>
        <span>Focus ${Number(r.focusMinutes || 0)} min</span>
      </div>
      <small>Last login: ${fmtTime(r.lastLogin || r.lastLoginAt)} &middot; Last: ${esc(r.lastActivityType || "—")} ${esc(r.lastActivityDetail || "")}</small>
      <button type="button" class="btn btn-secondary" data-detail="${esc(r.id)}">Details</button>
      <div class="cb-student-detail" id="cbd-${esc(r.id)}" hidden></div>
    </div>`;
  }).join("") : "<p>Koi student nahi mila.</p>";
}

async function toggleDetail(id) {
  const box = $("cbd-" + id);
  if (!box) return;
  if (!box.hidden) { box.hidden = true; return; }
  box.hidden = false;
  if (box.dataset.loaded) return;
  box.innerHTML = "Loading...";

  try {
    const [a, t] = await Promise.all([
      getDocs(query(collection(db, "studentProgress", id, "activity"), orderBy("at", "desc"), limit(25))),
      getDocs(query(collection(db, "studentProgress", id, "tests"), orderBy("createdAt", "desc"), limit(15)))
    ]);

    box.innerHTML =
      "<h4>Recent tests</h4>" +
      (t.empty ? "<p>No tests yet.</p>" : t.docs.map((d) => {
        const x = d.data();
        return `<div class="cb-row"><span>${esc(x.subject || "")}${x.chapter ? " &middot; " + esc(x.chapter) : ""}<small> ${fmtTime(x.createdAt)}</small></span>
          <b>${Number(x.correct || 0)}/${Number(x.total || 0)} (${Math.round(Number(x.percentage || 0))}%)</b></div>`;
      }).join("")) +
      "<h4>Recent activity</h4>" +
      (a.empty ? "<p>No activity yet.</p>" : a.docs.map((d) => {
        const x = d.data();
        return `<div class="cb-row"><span>${esc(x.type || "")} &mdash; ${esc(x.detail || "")}</span><small>${fmtTime(x.at)}</small></div>`;
      }).join(""));
    box.dataset.loaded = "1";
  } catch (e) {
    box.innerHTML = `<p class="status-message">${esc(e.message)}</p>`;
  }
}

function exportCSV() {
  const head = ["name", "email", "logins", "tests", "mcqs", "correct", "syllabusPct", "focusMinutes", "lastLogin", "lastActivity"];
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [head.join(",")].concat(studentRows.map((r) => [
    r.name, r.email, r.loginCount || 0, r.totalTests || 0, r.totalAttempted || 0,
    r.totalCorrect || 0, r.syllabusPct || 0, r.focusMinutes || 0,
    fmtTime(r.lastLogin || r.lastLoginAt), fmtTime(r.lastActivity)
  ].map(q).join(",")));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv" }));
  a.download = "chemphybio-students.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* =====================================================
   COUNTDOWN SETTINGS (owner)
===================================================== */
function toLocalInput(ts) {
  const off = new Date(ts).getTimezoneOffset() * 60000;
  return new Date(ts - off).toISOString().slice(0, 16);
}

async function loadSettings() {
  const cd = await loadCountdown();
  $("cbSetLabel").value = cd.label;
  $("cbSetDate").value = toLocalInput(cd.ts);
  $("cbSetOfficial").checked = cd.official;
}

async function saveSettings() {
  if (!state.isOwner) return;
  const label = $("cbSetLabel").value.trim() || "MDCAT";
  const ts = new Date($("cbSetDate").value).getTime();
  if (!Number.isFinite(ts)) { $("cbSetMsg").textContent = "Sahi date aur time chunein."; return; }
  const official = $("cbSetOfficial").checked;
  try {
    await setDoc(doc(db, "siteContent", "countdown"), {
      label, ts, official, updatedAt: serverTimestamp()
    });
    setCountdownCache({ label, ts, official });
    $("cbSetMsg").textContent = "Countdown save ho gaya. Page refresh karke dekhein.";
  } catch (e) {
    $("cbSetMsg").textContent = e.message || "Save nahi hua.";
  }
}

/* =====================================================
   SUB-ADMINS (owner only)
===================================================== */
async function loadSubAdmins() {
  if (!state.isOwner) return;
  const list = $("cbSaList");
  list.innerHTML = "Loading...";
  try {
    const snap = await getDocs(collection(db, "subAdmins"));
    list.innerHTML = snap.empty ? "<p>Abhi koi sub-admin nahi.</p>" : snap.docs.map((d) => {
      const x = d.data();
      return `<div class="cb-row">
        <span>${esc(x.email || d.id)}<small> ${x.canUpload ? "Upload" : ""} ${x.canViewStudents ? "Students" : ""} &middot; ${x.active ? "Active" : "Disabled"}</small></span>
        <button type="button" class="btn btn-secondary" data-sa-toggle="${esc(d.id)}" data-active="${x.active === true}">${x.active ? "Disable" : "Enable"}</button>
        <button type="button" class="btn btn-danger" data-sa-remove="${esc(d.id)}">Remove</button>
      </div>`;
    }).join("");
  } catch (e) {
    list.innerHTML = `<p class="status-message">${esc(e.message)}</p>`;
  }
}

async function addSubAdmin() {
  if (!state.isOwner) return;
  const email = $("cbSaEmail").value.trim().toLowerCase();
  const msg = $("cbSaMsg");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { msg.textContent = "Sahi Gmail likhein."; return; }
  try {
    await setDoc(doc(db, "subAdmins", email), {
      email,
      active: true,
      canUpload: $("cbSaUpload").checked,
      canViewStudents: $("cbSaStudents").checked,
      addedAt: serverTimestamp(),
      addedBy: auth.currentUser.email || ""
    }, { merge: true });
    $("cbSaEmail").value = "";
    msg.textContent = "Sub-admin add ho gaya.";
    loadSubAdmins();
  } catch (e) {
    msg.textContent = e.message || "Add nahi hua.";
  }
}

async function toggleSubAdmin(email, isActive) {
  try {
    await setDoc(doc(db, "subAdmins", email), { active: !isActive }, { merge: true });
    loadSubAdmins();
  } catch (e) { $("cbSaMsg").textContent = e.message; }
}

async function removeSubAdmin(email) {
  if (!confirm(`${email} ko remove karna hai?`)) return;
  try {
    await deleteDoc(doc(db, "subAdmins", email));
    loadSubAdmins();
  } catch (e) { $("cbSaMsg").textContent = e.message; }
}

/* =====================================================
   START
===================================================== */
buildTools();
onRole(applyRole);
