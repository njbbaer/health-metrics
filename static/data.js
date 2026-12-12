// The app's data, loaded from the server when the app opens and kept in memory, so switching
// screens never waits on the network. Screens update when it changes.

import Alpine from "./alpine.js";
import { request } from "./api.js";

export function isoDay(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString("en-CA");
}

let data = null;

export function fetchData() {
  return request("GET", "/api/data");
}

export async function loadData() {
  data = Alpine.reactive(await fetchData());
}

// Puts freshly fetched data in place of the old. The object stays the same, so the screens
// showing it update.
export function replaceData(fresh) {
  Object.assign(data, fresh);
}

export function getData() {
  return data;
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

// A number with its sign, written with a true minus.
export function fmtSigned(n) {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${fmtNum(Math.abs(n))}`;
}

// Like a stopwatch: m:ss, or h:mm:ss from an hour on.
export function fmtDuration(sec) {
  if (num(sec) === null) return "—";
  const pad = (n) => String(n).padStart(2, "0");
  const h = Math.floor(sec / 3600);
  const m = Math.floor(sec / 60) % 60;
  const s = Math.round(sec % 60);
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// Added weight shows its sign; negative is assist from an assisted machine.
function fmtSet(set, kind) {
  const w = num(set.weight);
  const added = w ? fmtSigned(w) : "";
  if (kind === "timed")
    return added ? `${added} ${fmtDuration(set.duration)}` : fmtDuration(set.duration);
  if (kind === "bodyweight") return `${added || "BW"}×${fmtNum(set.reps)}`;
  return `${fmtNum(set.weight)}×${fmtNum(set.reps)}`;
}

export function setParts(sets, kind) {
  return sets.map((set) => fmtSet(set, kind));
}

export const MACHINES = { treadmill: "Treadmill", stairstepper: "Stairstepper" };

// The step rate at each level of the gym's Matrix ClimbMill, from Matrix's manual.
const STEPS_PER_MINUTE = [
  24, 30, 36, 42, 48, 54, 60, 66, 72, 78, 84, 90, 96, 102, 108, 114, 120, 126, 132, 138, 143, 148,
  153, 158, 162,
];

// How many seconds each interval ran: until the next one starts, or the last until the end.
export function intervalLengths(c) {
  return c.intervals.map(
    (interval, i) => (c.intervals[i + 1]?.start ?? c.duration) - interval.start,
  );
}

// The session's minutes and its total, worked out from its intervals: steps, or miles on the
// treadmill.
export function cardioParts(c) {
  const lengths = intervalLengths(c);
  const sum = (perSecond) =>
    c.intervals.reduce((total, x, i) => total + perSecond(x) * lengths[i], 0);
  const total =
    c.machine === "stairstepper"
      ? `${fmtNum(Math.round(sum((x) => STEPS_PER_MINUTE[x.level - 1] / 60)))} steps`
      : `${fmtNum(sum((x) => x.speed / 3600))} mi`;
  return [fmtDuration(c.duration), total];
}

export function weighInParts(w) {
  return [`${fmtNum(w.weight)} lb`];
}

// A weight trend as pills: the true weight, and its rate with the margin the true rate is 95%
// likely to be within, all to a tenth.
export function trendParts(t) {
  const tenth = (n) => Math.round(n * 10) / 10;
  const margin = fmtNum(tenth(1.96 * t.rateSd));
  return [`${fmtNum(tenth(t.weight))} lb`, `${fmtSigned(tenth(t.rate))} ± ${margin} lb/wk`];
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
function isBefore(a, b) {
  return a.day < b.day || (a.day === b.day && a.id < b.id);
}

export function newest(items) {
  return items.reduce((latest, x) => (latest && isBefore(x, latest) ? latest : x), null);
}

export function lastBefore(items, ref) {
  return newest(items.filter((x) => isBefore(x, ref)));
}
