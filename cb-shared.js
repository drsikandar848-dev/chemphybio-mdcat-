/* CHEMPHYBIO — shared helpers: roles, activity log, chapter loading (free-tier friendly) */
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { doc, getDoc, setDoc, addDoc, collection, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { DEFAULT_SYLLABUS } from "./syllabus.js";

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

export function todayKey() {
  const d = new Date();
  return d.getFullYear() + "-" +
    String(d.getMonth() + 1).padStart(2, "0") + "-" +
    String(d.getDate()).padStart(2, "0");
}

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
    } catch (e) { /* normal student: no sub-admin access */ }
  }

  state.ready = true;
  listeners.forEach((fn) => {
    try { fn(state); } catch (e) { console.error(e); }
  });
});

/* ---------- ACTIVITY LOG (few writes = free tier safe) ---------- */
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

export function getChapters(index, cls, subject) {
  const custom = index?.syllabus?.[`${cls}_${subject}`];
  if (Array.isArray(custom) && custom.length) return custom;
  return DEFAULT_SYLLABUS[`${cls}|${subject}`] || [];
}

/* ---------- CHAPTER MCQs (1 read, then cached on phone) ---------- */
export function clearChapterCache(id) {
  try { localStorage.removeItem("cb_ch_" + id); } catch (e) { /* ignore */ }
}

export async function loadChapterQuestions(id, count, stamp) {
  const key = "cb_ch_" + id;

  try {
    const cached = JSON.parse(localStorage.getItem(key) || "null");
    if (cached && cached.count === count && cached.stamp === (stamp || 0) &&
        Array.isArray(cached.questions)) {
      return cached.questions;
    }
  } catch (e) { /* ignore */ }

  const snap = await getDoc(doc(db, "chapterBank", id));
  const questions = snap.exists() ? (snap.data().questions || []) : [];

  try {
    localStorage.setItem(key, JSON.stringify({
      count: questions.length,
      stamp: stamp || 0,
      questions
    }));
  } catch (e) { /* storage full: ignore */ }

  return questions;
    }
