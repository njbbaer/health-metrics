import { z } from "zod";

// What the API accepts for each record. Saved records add an `id`.

export const day = z.iso.date();
const notes = z.string().trim();
const count = z.int().nonnegative();
const amount = z.number().nonnegative();
const addedWeight = z.number().nullable();

const kinds = ["weighted", "bodyweight", "timed"] as const;
export type Kind = (typeof kinds)[number];

const exerciseInput = z.object({
  name: z.string().trim().min(1),
  kind: z.enum(kinds),
  notes,
});
export const exerciseUpdate = exerciseInput.pick({ name: true, notes: true });
export const tipInput = z.object({ text: z.string().trim().min(1) });

// An exercise's kind decides which values its sets record.
const setFor = {
  weighted: z.object({ weight: amount, reps: count, duration: z.null() }),
  bodyweight: z.object({ weight: addedWeight, reps: count, duration: z.null() }),
  timed: z.object({ weight: addedWeight, reps: z.null(), duration: count }),
};

export function entryInput(kind: Kind) {
  return z.object({ exerciseId: z.int(), day, notes, sets: z.array(setFor[kind]).min(1) });
}

// A machine decides which settings its intervals record. Levels are the ClimbMill's 1 to 25.
const intervalFor = {
  stairstepper: z.object({
    start: count,
    level: z.int().min(1).max(25),
    speed: z.null(),
    incline: z.null(),
  }),
  treadmill: z.object({ start: count, level: z.null(), speed: amount, incline: amount }),
};

function cardioFor<M extends keyof typeof intervalFor>(machine: M) {
  return z.object({
    machine: z.literal(machine),
    day,
    duration: z.int().positive(),
    intervals: z.array(intervalFor[machine]).min(1),
    notes,
  });
}

export const cardioInput = z
  .discriminatedUnion("machine", [cardioFor("stairstepper"), cardioFor("treadmill")])
  .refine(
    ({ duration, intervals }) => {
      const starts = intervals.map((interval) => interval.start);
      return (
        starts[0] === 0 &&
        starts.every((start, i) => i === 0 || start > starts[i - 1]) &&
        (starts.at(-1) ?? 0) < duration
      );
    },
    {
      message: "Intervals must start at 0 and go in order, all before the session ends",
      path: ["intervals"],
    },
  );

export const weighInInput = z.object({ day, weight: z.number().positive(), notes });

export const dayNoteInput = z.object({ notes });

export type ExerciseInput = z.infer<typeof exerciseInput>;
export type EntrySet = { weight: number | null; reps: number | null; duration: number | null };
export type EntryInput = { exerciseId: number; day: string; notes: string; sets: EntrySet[] };
export type CardioInput = z.infer<typeof cardioInput>;
export type CardioInterval = CardioInput["intervals"][number];
export type WeighInInput = z.infer<typeof weighInInput>;

// The types of image Claude reads, which exercises' and chat photos are kept to.
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];
export type Tip = { id: number; text: string };
// A muscle's size is relative to the glutes or quads.
export type Muscle = { id: number; name: string; importance: number; size: number };
// How much one set of an exercise counts as a set for a muscle, where 1 is a full set.
export type MuscleWorked = { muscleId: number; fraction: number };
// An exercise's glyph names one of the drawn icons or is null. Its photo is its URL or null, its
// tips are those not yet dismissed, oldest first, and its muscles come most worked first.
// `practice` is how much a set counts as practice of the exercise itself, from 0 to 1. `plateSides`
// is how many places its plates go, 0 without any. `oneSided` is whether a set is done on one side
// and then the other. `strain` is how much a set strains the whole body, from 0 to 1.
export type Exercise = ExerciseInput & {
  id: number;
  practice: number;
  plateSides: number;
  oneSided: boolean;
  strain: number;
  hidden: boolean;
  glyph: string | null;
  photo: string | null;
  tips: Tip[];
  muscles: MuscleWorked[];
};
// createdAt is when a record was first saved, as an ISO timestamp.
type Logged = { id: number; createdAt: string };
export type Entry = EntryInput & Logged;
export type Cardio = CardioInput & Logged;
export type WeighIn = WeighInInput & Logged;
// The rate of weight change aimed for, in lb a week, from `day` until the next target's.
export type WeightTarget = { day: string; rate: number };
