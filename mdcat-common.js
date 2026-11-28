/* =========================================================
   mdcat-common.js  (NEW FILE)
   Shared data + helpers for student-hub.js and staff.js
   Chapter list source: PM&DC MDCAT curriculum (2025, same for 2026)
========================================================= */

export const ADMIN_UID = "JIiL8pKKWQbzNJuUR9mvrp0tGhr1";
export const MCQ_CAP = 600; // max MCQs stored in one chapter document

export const LEVELS = [
  { id: "XI", label: "Class XI", subjects: ["Biology", "Chemistry", "Physics"] },
  { id: "XII", label: "Class XII", subjects: ["Biology", "Chemistry", "Physics"] },
  { id: "LANG", label: "English & Logical Reasoning", subjects: ["English", "Logical Reasoning"] }
];

/* ---------- helpers ---------- */

export const $ = id => document.getElementById(id);

export const esc = (v = "") =>
  String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const toMs = ts =>
  ts && typeof ts.toMillis === "function" ? ts.toMillis() : ts ? new Date(ts).getTime() || 0 : 0;

export function ago(ms) {
  if (!ms) return "Never";
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  if (s < 7 * 86400) return Math.floor(s / 86400) + " d ago";
  return new Date(ms).toLocaleDateString();
}

/* lowercase, "&" -> and, drop punctuation and the words and/of/the */
export const canon = s =>
  String(s ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(w => w && !["and", "of", "the"].includes(w))
    .join("");

const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
export const chapterKey = (cls, subject, name) => [cls, subject, name].map(slug).join("_");

/* ---------- PM&DC MDCAT syllabus (unit order = official unit numbers) ---------- */

const SYLLABUS = {
  Biology: [
    "Acellular Life", "Bioenergetics", "Biological Molecules", "Cell Structure and Function",
    "Coordination and Control", "Enzymes", "Evolution", "Reproduction", "Support and Movement",
    "Inheritance", "Circulation", "Immunity", "Respiration", "Digestion", "Homeostasis", "Biotechnology"
  ],
  Chemistry: [
    "Fundamental Concepts of Chemistry", "Atomic Structure", "Gases", "Liquids", "Solids",
    "Chemical Equilibrium", "Reaction Kinetics", "Thermochemistry and Energetics of Chemical Reactions",
    "Electrochemistry", "Chemical Bonding", "S- and P-Block Elements", "Transition Elements",
    "Fundamental Principles of Organic Chemistry", "Chemistry of Hydrocarbons", "Alkyl Halides",
    "Alcohols and Phenols", "Aldehydes and Ketones", "Carboxylic Acids", "Macromolecules", "Industrial Chemistry"
  ],
  Physics: [
    "Vectors and Equilibrium", "Force and Motion", "Work and Energy", "Rotational and Circular Motion",
    "Fluid Dynamics", "Waves", "Thermodynamics", "Electrostatics", "Current Electricity", "Electromagnetism",
    "Electromagnetic Induction", "Alternating Current", "Electronics", "Dawn of Modern Physics",
    "Atomic Spectra", "Nuclear Physics"
  ],
  English: ["Reading and Thinking Skills", "Formal and Lexical Aspect of Language", "Writing Skills"],
  "Logical Reasoning": [
    "Critical Thinking", "Letter and Symbols Series", "Logical Deductions",
    "Logical Problems", "Course of Action", "Cause and Effect"
  ]
};

/* Class split follows the usual FSc arrangement. To move a chapter, change the number lists below. */
const XII_BIOLOGY_UNITS = [5, 7, 8, 9, 10, 15, 16];
const classOf = (subject, no) => {
  if (subject === "Biology") return XII_BIOLOGY_UNITS.includes(no) ? "XII" : "XI";
  if (subject === "Chemistry") return no <= 10 ? "XI" : "XII";
  if (subject === "Physics") return no <= 7 ? "XI" : "XII";
  return "LANG";
};

export const CHAPTERS = Object.entries(SYLLABUS).flatMap(([subject, names]) =>
  names.map((name, i) => {
    const no = i + 1;
    const cls = classOf(subject, no);
    return { cls, subject, no, name, key: chapterKey(cls, subject, name) };
  })
);

/* ---------- upload helpers ---------- */

const SUBJECT_ALIASES = {
  bio: "Biology", biology: "Biology",
  chem: "Chemistry", chemistry: "Chemistry",
  phy: "Physics", physics: "Physics",
  eng: "English", english: "English",
  lr: "Logical Reasoning", logic: "Logical Reasoning", logical: "Logical Reasoning",
  logicalreasoning: "Logical Reasoning"
};

export const normSubject = v => SUBJECT_ALIASES[canon(v)] || "";

export function matchChapter(subject, text) {
  const list = CHAPTERS.filter(c => c.subject === subject);
  const raw = String(text ?? "").trim();
  if (!raw) return null;

  const num = raw.match(/^(?:unit|chapter|ch)?\s*\.?\s*(\d{1,2})$/i);
  if (num) return list.find(c => c.no === Number(num[1])) || null;

  const t = canon(raw);
  if (!t) return null;

  return (
    list.find(c => canon(c.name) === t) ||
    list.find(c => t.length >= 5 && (canon(c.name).includes(t) || t.includes(canon(c.name)))) ||
    null
  );
}

/* CSV / TSV text -> array of rows (handles quotes, commas inside quotes, tab-separated paste) */
export function parseTable(text) {
  text = String(text ?? "").replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0] || "";
  const delim = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? "\t" : ",";

  const rows = [];
  let row = [], cell = "", quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i], next = text[i + 1];

    if (quoted) {
      if (ch === '"' && next === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += ch;
  }

  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

/* table rows -> validated MCQ records */
export function buildRecords(table, defaultChapter = null) {
  if (!table || table.length < 2) throw new Error("The file needs a header row and at least one MCQ.");

  const head = table[0].map(canon);
  const col = (...names) => head.findIndex(h => names.includes(h));

  const idx = {
    subject: col("subject"),
    chapter: col("chapter", "unit"),
    q: col("question", "q", "mcq"),
    o: [col("optiona", "a", "option1"), col("optionb", "b", "option2"), col("optionc", "c", "option3"), col("optiond", "d", "option4")],
    ans: col("correctanswer", "answer", "correct", "ans"),
    exp: col("explanation", "solution", "reason")
  };

  if (idx.q < 0 || idx.o.some(i => i < 0) || idx.ans < 0) {
    throw new Error("Columns missing. Needed: Question, OptionA, OptionB, OptionC, OptionD, CorrectAnswer.");
  }

  const get = (r, i) => (i >= 0 ? String(r[i] ?? "").trim() : "");
  const seen = new Set();

  return table.slice(1).map((r, n) => {
    const errors = [];
    const subjText = get(r, idx.subject);
    const chText = get(r, idx.chapter);

    const subject = subjText ? normSubject(subjText) : defaultChapter?.subject || "";
    let chapter = null;

    if (!subject) errors.push(subjText ? "Subject not recognised" : "Subject missing");
    else if (chText) {
      chapter = matchChapter(subject, chText);
      if (!chapter) errors.push("Chapter not in MDCAT list");
    } else if (defaultChapter && defaultChapter.subject === subject) chapter = defaultChapter;
    else errors.push("Chapter missing");

    const q = get(r, idx.q);
    const o = idx.o.map(i => get(r, i));
    if (!q) errors.push("Question missing");
    else if (q.length > 600) errors.push("Question too long");
    if (o.some(x => !x)) errors.push("Option missing");
    else if (o.some(x => x.length > 250)) errors.push("Option too long");

    const m = get(r, idx.ans).match(/^(?:option\s*)?([A-D]|[1-4])$/i);
    let a = -1;
    if (m) a = /[A-D]/i.test(m[1]) ? "ABCD".indexOf(m[1].toUpperCase()) : Number(m[1]) - 1;
    else errors.push("CorrectAnswer must be A, B, C or D");

    const e = get(r, idx.exp).slice(0, 800);

    if (!errors.length) {
      const k = chapter.key + "|" + canon(q);
      if (seen.has(k)) errors.push("Duplicate in this file");
      else seen.add(k);
    }

    return { row: n + 2, subject, chapter, q, o, a, e, errors };
  });
}
