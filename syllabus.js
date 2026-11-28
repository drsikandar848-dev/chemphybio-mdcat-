/* CHEMPHYBIO — chapter list (editable from Control Hub -> Chapters) */
export const CLASSES = ["XI", "XII"];
export const SUBJECTS = ["Biology", "Chemistry", "Physics"];

export const DEFAULT_SYLLABUS = {
  "XI|Biology": [
    "Acellular Life",
    "Biodiversity (Variety of Life)",
    "Bioenergetics",
    "Biological Molecules",
    "Enzymes",
    "Cell Biology",
    "Nutrition",
    "Gaseous Exchange",
    "Transport"
  ],
  "XII|Biology": [
    "Support and Movement",
    "Coordination and Control",
    "Reproduction",
    "Variation and Genetics",
    "Evolution",
    "Homeostasis",
    "Biotechnology"
  ],
  "XI|Chemistry": [
    "Fundamental Concepts",
    "Atomic Structure",
    "Gases",
    "Liquids",
    "Solids",
    "Chemical Equilibrium",
    "Reaction Kinetics",
    "Thermochemistry",
    "Electrochemistry",
    "Chemical Bonding"
  ],
  "XII|Chemistry": [
    "s- and p-Block Elements",
    "Transition Elements",
    "Fundamentals of Organic Chemistry",
    "Hydrocarbons",
    "Alkyl Halides",
    "Alcohols and Phenols",
    "Aldehydes and Ketones",
    "Carboxylic Acids",
    "Macromolecules",
    "Industrial Chemistry"
  ],
  "XI|Physics": [
    "Measurements",
    "Vectors and Equilibrium",
    "Force and Motion",
    "Work and Energy",
    "Rotational and Circular Motion",
    "Waves",
    "Thermodynamics"
  ],
  "XII|Physics": [
    "Electrostatics",
    "Current Electricity",
    "Electromagnetism",
    "Electromagnetic Induction",
    "Alternating Current",
    "Physics of Solids and Electronics",
    "Dawn of Modern Physics",
    "Atomic Spectra",
    "Nuclear Physics"
  ]
};

export function slug(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function chapterId(cls, subject, chapter) {
  return `${cls}_${String(subject).toLowerCase()}_${slug(chapter)}`;
    }
