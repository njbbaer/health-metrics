import { z } from "zod";

// What the API accepts for each record. Saved records add an `id`.

export const day = z.iso.date();
const notes = z.string().trim();
const count = z.int().nonnegative();
const amount = z.number().nonnegative();
const addedWeight = z.number().nullable();

export const kinds = ["weighted", "bodyweight", "timed"] as const;
export type Kind = (typeof kinds)[number];

export const exerciseInput = z.object({
  name: z.string().trim().min(1),
  kind: z.enum(kinds),
  notes,
});
export const exerciseUpdate = exerciseInput.pick({ name: true, notes: true });

// An exercise's kind decides which values its sets record.
const setFor = {
  weighted: z.object({ weight: amount, reps: count, duration: z.null() }),
  bodyweight: z.object({ weight: addedWeight, reps: count, duration: z.null() }),
  timed: z.object({ weight: addedWeight, reps: z.null(), duration: count }),
};

export function entryInput(kind: Kind) {
  return z.object({ exerciseId: z.int(), day, notes, sets: z.array(setFor[kind]).min(1) });
}

export const cardioInput = z.discriminatedUnion("machine", [
  z.object({
    machine: z.literal("stairstepper"),
    day,
    duration: z.int().positive(),
    level: count,
    steps: count,
    distance: z.null(),
    speed: z.null(),
    incline: z.null(),
    notes,
  }),
  z.object({
    machine: z.literal("treadmill"),
    day,
    duration: z.int().positive(),
    level: z.null(),
    steps: z.null(),
    distance: amount,
    speed: amount,
    incline: amount,
    notes,
  }),
]);

export const weighInInput = z.object({ day, weight: z.number().positive(), notes });

export const dayNoteInput = z.object({ notes });

export type ExerciseInput = z.infer<typeof exerciseInput>;
export type EntrySet = { weight: number | null; reps: number | null; duration: number | null };
export type EntryInput = { exerciseId: number; day: string; notes: string; sets: EntrySet[] };
export type CardioInput = z.infer<typeof cardioInput>;
export type WeighInInput = z.infer<typeof weighInInput>;

export type ImageKind = "icon" | "photo";
// An exercise's icon and photo are the URLs they're served at, or null.
export type Exercise = ExerciseInput & { id: number } & Record<ImageKind, string | null>;
// createdAt is when a record was first saved, as an ISO timestamp.
type Logged = { id: number; createdAt: string };
export type Entry = EntryInput & Logged;
export type Cardio = CardioInput & Logged;
export type WeighIn = WeighInInput & Logged;
