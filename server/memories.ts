// A person's memories as their chat sees them, which Claude Code sessions are also shown.

import type { DatabaseSync } from "node:sqlite";

/** Today's local date. The container's TZ sets it to the app's time zone. */
export const localDay = () => new Date().toLocaleDateString("en-CA");

/** The memories as a list, each dated one starting with its day and how long ago or until it is. */
export function memoryList(db: DatabaseSync, today = localDay()) {
  const memories = db.prepare("SELECT day, text FROM memories ORDER BY id").all() as Memory[];
  return (
    memories
      .map(({ day, text }) => (day ? `- ${day}, ${howLong(day, today)}: ${text}` : `- ${text}`))
      .join("\n") || "None yet."
  );
}

type Memory = { day: string | null; text: string };

/**
 * How long ago or until `day` is from `today`, in whole years once that's a year or more, or else
 * in weeks and days.
 */
export function howLong(day: string, today: string) {
  if (day === today) return "today";
  const [from, to] = day < today ? [day, today] : [today, day];
  const years =
    Number(to.slice(0, 4)) - Number(from.slice(0, 4)) - Number(to.slice(5) < from.slice(5));
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  const span = years
    ? count(years, "year")
    : [count(Math.floor(days / 7), "week"), count(days % 7, "day")].filter(Boolean).join(" ");
  return day < today ? `${span} ago` : `in ${span}`;
}

// A count of a unit, like "2 weeks", or nothing for none.
function count(n: number, unit: string) {
  return n ? `${n} ${unit}${n === 1 ? "" : "s"}` : "";
}
