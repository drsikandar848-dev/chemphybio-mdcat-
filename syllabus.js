/* CHEMPHYBIO — PMDC MDCAT Uniform Curriculum 2025 (official unit list) */
export const SUBJECTS = [
  {
    key: "Biology", short: "BIO", mcqs: 81, pct: 45, color: "#2fd6a3",
    units: [
      "Acellular Life", "Bioenergetics", "Biological Molecules", "Cell Structure & Function",
      "Coordination & Control", "Enzymes", "Evolution", "Reproduction",
      "Support & Movement", "Inheritance", "Circulation", "Immunity",
      "Respiration", "Digestion", "Homeostasis", "Biotechnology"
    ]
  },
  {
    key: "Chemistry", short: "CHE", mcqs: 45, pct: 25, color: "#4da3ff",
    units: [
      "Fundamental Concepts of Chemistry", "Atomic Structure", "Gases", "Liquids", "Solids",
      "Chemical Equilibrium", "Reaction Kinetics", "Thermochemistry & Energetics",
      "Electrochemistry", "Chemical Bonding", "S- and P-Block Elements", "Transition Elements",
      "Fundamental Principles of Organic Chemistry", "Chemistry of Hydrocarbons", "Alkyl Halides",
      "Alcohols and Phenols", "Aldehydes and Ketones", "Carboxylic Acids",
      "Macromolecules", "Industrial Chemistry"
    ]
  },
  {
    key: "Physics", short: "PHY", mcqs: 36, pct: 20, color: "#f2b84b",
    units: [
      "Vectors and Equilibrium", "Force and Motion", "Work and Energy",
      "Rotational and Circular Motion", "Fluid Dynamics", "Waves", "Thermodynamics",
      "Electrostatics", "Current Electricity", "Electromagnetism", "Electromagnetic Induction",
      "Alternating Current", "Electronics", "Dawn of Modern Physics", "Atomic Spectra",
      "Nuclear Physics"
    ]
  },
  {
    key: "English", short: "ENG", mcqs: 9, pct: 5, color: "#ff7ab8",
    units: [
      "Reading and Thinking Skills",
      "Formal and Lexical Aspect of Language",
      "Writing Skills"
    ]
  },
  {
    key: "Logical Reasoning", short: "LOG", mcqs: 9, pct: 5, color: "#a58bff",
    units: [
      "Critical Thinking", "Letter and Symbols Series", "Logical Deductions",
      "Logical Problems", "Course of Action", "Cause and Effect"
    ]
  }
];

export const SUBJECT_KEYS = SUBJECTS.map((s) => s.key);

export const BLUEPRINT = {
  total: 180, hours: 3, passMbbs: 55, passBds: 50, easy: 15, moderate: 70, hard: 15
};

export function subjectMeta(key) {
  return SUBJECTS.find((s) => s.key === key);
}

export function totalUnits() {
  return SUBJECTS.reduce((n, s) => n + s.units.length, 0);
}

/* Firestore document id for one unit, e.g. biology_u01, logical-reasoning_u03 */
export function unitId(subject, no) {
  return String(subject).toLowerCase().replace(/[^a-z]+/g, "-") +
    "_u" + String(no).padStart(2, "0");
}
