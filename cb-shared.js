/* CHEMPHYBIO — shared helpers: roles, activity, chapters, countdown, streak */
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { doc, getDoc, setDoc, addDoc, collection, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { subjectMeta } from "./syllabus.js";

export const ADMIN_UID = "JIiL8pKKWQbzNJuUR9mvrp0tGhr1";
export const $ = (id) => document.getElementById(id);

export function esc(value = "") {
  return String(value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[c]);
}

export function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const norm = (t) => String(t || "").toLowerCase().replace(/\s+/g, " ").trim();

export const ls = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
};

export function readJSON(key, fallback) {
  try {
    const v = JSON.parse(ls.get(key));
    return v ?? fallback;
  } catch (e) { return fallback; }
}

export function dateKey(d) {
  return d.getFullYear() + "-" +
    String(d.getMonth() + 1).padStart(2, "0") + "-" +
    String(d.getDate()).padStart(2, "0");
}
export const todayKey = () => dateKey(new Date());

export function fmtTime(ts) {
  if (!ts) return "—";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return isNaN(d) ? "—" : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export function isValidQuestion(q) {
  return !!q &&
    typeof q.question === "string" &&
    Array.isArray(q.options) && q.options.length === 4 &&
    Number.isInteger(Number(q.answer)) &&
    Number(q.answer) >= 0 && Number(q.answer) <= 3;
}

export function toast(message) {
  let t = $("cbToast");
  if (!t) {
    t = document.createElement("div");
    t.id = "cbToast";
    t.className = "cb-toast";
    document.body.appendChild(t);
  }
  t.textContent = message;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), 2600);
}

/* ---------- ROLE STATE ---------- */
export const state = { user: null, isOwner: false, sub: null, ready: false };
const listeners = [];

export function onRole(fn) {
  listeners.push(fn);
  if (state.ready) {
    try { fn(state); } catch (e) { console.error(e); }
  }
}

onAuthStateChanged(auth, async (user) => {
  state.user = user;
  state.isOwner = !!user && user.uid === ADMIN_UID;
  state.sub = null;

  if (user && !state.isOwner && user.email) {
    try {
      const snap = await getDoc(doc(db, "subAdmins", user.email.toLowerCase()));
      if (snap.exists() && snap.data().active === true) state.sub = snap.data();
    } catch (e) { /* normal student */ }
  }

  state.ready = true;
  listeners.forEach((fn) => {
    try { fn(state); } catch (e) { console.error(e); }
  });
});

/* ---------- ACTIVITY LOG ---------- */
export async function logActivity(type, detail = "", extra = {}) {
  const user = auth.currentUser;
  if (!user || state.isOwner) return;

  try {
    await setDoc(doc(db, "studentProgress", user.uid), {
      uid: user.uid,
      name: user.displayName || "",
      email: (user.email || "").toLowerCase(),
      photoURL: user.photoURL || "",
      lastActivity: serverTimestamp(),
      lastActivityType: type,
      lastActivityDetail: String(detail).slice(0, 140),
      ...extra
    }, { merge: true });

    await addDoc(collection(db, "studentProgress", user.uid, "activity"), {
      type,
      detail: String(detail).slice(0, 200),
      at: serverTimestamp()
    });
  } catch (e) {
    console.warn("Activity log skipped:", e.message);
  }
}

/* ---------- CHAPTER INDEX (1 read) ---------- */
let indexCache = null;

export async function loadChapterIndex(force = false) {
  if (indexCache && !force) return indexCache;
  const empty = { counts: {}, stamps: {}, syllabus: {} };
  if (!auth.currentUser) return empty;

  try {
    const snap = await getDoc(doc(db, "chapterIndex", "main"));
    const data = snap.exists() ? snap.data() : {};
    indexCache = {
      counts: data.counts || {},
      stamps: data.stamps || {},
      syllabus: data.syllabus || {}
    };
    return indexCache;
  } catch (e) {
    console.warn("Chapter index error:", e.message);
    return empty;
  }
}

export function getUnits(index, subject) {
  const custom = index?.syllabus?.[subject];
  if (Array.isArray(custom) && custom.length) return custom;
  return subjectMeta(subject)?.units || [];
}

export function clearChapterCache(id) { ls.del("cb_ch_" + id); }

export async function loadChapterQuestions(id, count, stamp) {
  const key = "cb_ch_" + id;
  const cached = readJSON(key, null);
  if (cached && cached.count === count && cached.stamp === (stamp || 0) &&
      Array.isArray(cached.questions)) {
    return cached.questions;
  }

  const snap = await getDoc(doc(db, "chapterBank", id));
  const questions = snap.exists() ? (snap.data().questions || []) : [];
  ls.set(key, JSON.stringify({ count: questions.length, stamp: stamp || 0, questions }));
  return questions;
}

/* ---------- SYLLABUS TRACKER (local, synced by cb-student) ---------- */
export function getDone() { return readJSON("cb_done", {}); }
export function setDone(map) { ls.set("cb_done", JSON.stringify(map)); }
export const doneKey = (subject, no) => subject + ":" + no;
export function doneCount() {
  return Object.values(getDone()).filter(Boolean).length;
}

/* ---------- STUDY STREAK ---------- */
export function markStudyDay() {
  const days = new Set(readJSON("cb_days", []));
  days.add(todayKey());
  ls.set("cb_days", JSON.stringify([...days].slice(-400)));
}

export function getStreak() {
  const days = new Set(readJSON("cb_days", []));
  const d = new Date();
  if (!days.has(dateKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dateKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/* ---------- EXAM COUNTDOWN (siteContent/countdown, public read) ---------- */
const CD_DEFAULT = {
  label: "MDCAT 2027",
  ts: new Date("2027-08-15T10:00:00+05:00").getTime(),
  official: false
};
let cdCache = null;

export async function loadCountdown() {
  if (cdCache) return cdCache;
  try {
    const snap = await getDoc(doc(db, "siteContent", "countdown"));
    if (snap.exists() && Number(snap.data().ts) > 0) {
      const d = snap.data();
      cdCache = { label: d.label || CD_DEFAULT.label, ts: Number(d.ts), official: d.official === true };
      return cdCache;
    }
  } catch (e) { /* use default */ }
  cdCache = { ...CD_DEFAULT };
  return cdCache;
}

export function setCountdownCache(v) { cdCache = v; }
