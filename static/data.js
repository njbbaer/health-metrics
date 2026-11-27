// Mock-only storage: seeded fake history kept in localStorage.

const STORE_KEY = "health-metrics-mock-v2";

export function isoDay(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString("en-CA");
}

function seedDb() {
  const s = (weight, reps) => ({ weight, reps, duration: null });
  const t = (duration) => ({ weight: null, reps: null, duration });
  return {
    nextId: 100,
    exercises: [
      { id: 1, name: "Lat Pulldown", kind: "weighted", notes: "Seat 4" },
      { id: 2, name: "Incline DB Press", kind: "weighted", notes: "" },
      { id: 3, name: "Seated Cable Row", kind: "weighted", notes: "" },
      { id: 4, name: "Leg Press", kind: "weighted", notes: "Seat 6, feet high" },
      { id: 5, name: "Pull-up", kind: "bodyweight", notes: "" },
      { id: 6, name: "Plank", kind: "timed", notes: "" },
      { id: 7, name: "Bicep Curl", kind: "weighted", notes: "" },
      { id: 8, name: "Tricep Pushdown", kind: "weighted", notes: "Rope" },
      { id: 9, name: "Leg Extension", kind: "weighted", notes: "" },
      { id: 10, name: "Assisted Dip", kind: "bodyweight", notes: "" },
    ],
    entries: [
      {
        id: 1,
        exerciseId: 1,
        day: isoDay(-9),
        notes: "",
        sets: [s(145, 10), s(145, 9), s(145, 8), s(125, 8)],
      },
      {
        id: 2,
        exerciseId: 3,
        day: isoDay(-9),
        notes: "",
        sets: [s(130, 10), s(130, 10), s(130, 9)],
      },
      { id: 3, exerciseId: 7, day: isoDay(-9), notes: "", sets: [s(30, 10), s(30, 9), s(25, 10)] },
      { id: 4, exerciseId: 2, day: isoDay(-6), notes: "", sets: [s(55, 10), s(55, 9), s(55, 7)] },
      {
        id: 5,
        exerciseId: 8,
        day: isoDay(-6),
        notes: "",
        sets: [s(60, 12), s(60, 11), s(60, 10), s(50, 10)],
      },
      {
        id: 6,
        exerciseId: 5,
        day: isoDay(-6),
        notes: "",
        sets: [s(null, 10), s(null, 8), s(null, 7)],
      },
      {
        id: 7,
        exerciseId: 4,
        day: isoDay(-4),
        notes: "",
        sets: [s(270, 12), s(270, 12), s(270, 10)],
      },
      {
        id: 8,
        exerciseId: 9,
        day: isoDay(-4),
        notes: "",
        sets: [s(110, 12), s(110, 11), s(110, 10)],
      },
      { id: 9, exerciseId: 6, day: isoDay(-4), notes: "", sets: [t(60), t(60), t(45)] },
      {
        id: 10,
        exerciseId: 1,
        day: isoDay(-2),
        notes: "Left elbow felt off",
        sets: [s(150, 10), s(150, 9), s(150, 8), s(130, 8)],
      },
      {
        id: 11,
        exerciseId: 3,
        day: isoDay(-2),
        notes: "",
        sets: [s(135, 10), s(135, 9), s(135, 9)],
      },
      { id: 12, exerciseId: 7, day: isoDay(-2), notes: "", sets: [s(30, 10), s(30, 10), s(30, 8)] },
      {
        id: 13,
        exerciseId: 10,
        day: isoDay(-6),
        notes: "",
        sets: [s(-50, 10), s(-50, 9), s(-50, 8)],
      },
    ],
    cardio: [
      {
        id: 1,
        machine: "treadmill",
        day: isoDay(-9),
        duration: 1200,
        distance: 1.1,
        speed: 3.3,
        incline: 10,
        level: null,
        steps: null,
        notes: "",
      },
      {
        id: 2,
        machine: "stairstepper",
        day: isoDay(-4),
        duration: 1200,
        level: 8,
        steps: 1480,
        distance: null,
        speed: null,
        incline: null,
        notes: "",
      },
      {
        id: 3,
        machine: "stairstepper",
        day: isoDay(-2),
        duration: 1500,
        level: 8,
        steps: 1870,
        distance: null,
        speed: null,
        incline: null,
        notes: "",
      },
    ],
    weighIns: [
      { id: 1, day: isoDay(-9), weight: 183.2, notes: "" },
      { id: 2, day: isoDay(-7), weight: 182.8, notes: "" },
      { id: 3, day: isoDay(-4), weight: 182.6, notes: "" },
      { id: 4, day: isoDay(-2), weight: 182.0, notes: "" },
    ],
    dayNotes: { [isoDay(-4)]: "Short on sleep" },
  };
}

let memoryDb = null;

// Read once when the app opens, like the real app's initial data request. Screens share this
// copy and update when it changes; saves also write it to localStorage.
export function loadDb() {
  if (!memoryDb) {
    const raw = localStorage.getItem(STORE_KEY);
    memoryDb = Alpine.reactive(raw ? JSON.parse(raw) : seedDb());
    memoryDb.dayNotes ??= {};
    if (!raw) saveDb(memoryDb);
  }
  return memoryDb;
}

export function saveDb(db) {
  localStorage.setItem(STORE_KEY, JSON.stringify(db));
}

export function resetDb() {
  localStorage.removeItem(STORE_KEY);
}

export function nextId(db) {
  db.nextId += 1;
  return db.nextId;
}

export function num(v) {
  if (v === null || v === undefined || v === "" || Number.isNaN(Number(v))) return null;
  return Number(v);
}

export function pick(obj, keys) {
  return Object.fromEntries(keys.map((k) => [k, obj[k] ?? null]));
}

// Compares plain data, ignoring key order and treating missing values as null.
export function sameData(a, b) {
  const canon = (v) =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, canon(v[k] ?? null)]),
          )
        : v;
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}

function fmtNum(n) {
  return num(n) === null ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function fmtDuration(sec) {
  if (num(sec) === null) return "—";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

// Added weight shows its sign; negative is assist from an assisted machine.
function fmtSet(set, kind) {
  const w = num(set.weight);
  const added = w ? (w > 0 ? `+${fmtNum(w)}` : `−${fmtNum(-w)}`) : "";
  if (kind === "timed")
    return added ? `${added} ${fmtDuration(set.duration)}` : fmtDuration(set.duration);
  if (kind === "bodyweight") return `${added || "BW"}×${fmtNum(set.reps)}`;
  return `${fmtNum(set.weight)}×${fmtNum(set.reps)}`;
}

export function setParts(sets, kind) {
  return sets.map((set) => fmtSet(set, kind));
}

export const MACHINES = { treadmill: "Treadmill", stairstepper: "Stairstepper" };

export function cardioParts(c) {
  if (c.machine === "stairstepper") {
    return [fmtDuration(c.duration), `Level ${fmtNum(c.level)}`, `${fmtNum(c.steps)} steps`];
  }
  return [
    fmtDuration(c.duration),
    `${fmtNum(c.distance)} mi`,
    `${fmtNum(c.speed)} mph`,
    `${fmtNum(c.incline)}% incline`,
  ];
}

export function weighInParts(w) {
  return [`${fmtNum(w.weight)} lb`];
}

export function dayLabel(day) {
  if (day === isoDay(0)) return "Today";
  if (day === isoDay(-1)) return "Yesterday";
  const year = day.slice(0, 4) === isoDay(0).slice(0, 4) ? undefined : "numeric";
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year,
  });
}

export function daysAgo(day) {
  return Math.round((new Date(`${isoDay(0)}T12:00:00`) - new Date(`${day}T12:00:00`)) / 86400000);
}

export function agoLabel(day) {
  const n = daysAgo(day);
  if (n === 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n < 14) return `${n}d ago`;
  return `${Math.round(n / 7)}w ago`;
}

// Records are ordered by day, then by id within a day. New records use id Infinity.
export function isBefore(a, b) {
  return a.day < b.day || (a.day === b.day && a.id < b.id);
}

export function lastBefore(items, ref) {
  return items.filter((x) => isBefore(x, ref)).sort((x, y) => (isBefore(x, y) ? 1 : -1))[0] ?? null;
}

export function newest(items) {
  return [...items].sort((x, y) => (isBefore(x, y) ? 1 : -1))[0] ?? null;
}
