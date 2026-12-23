// Alpine components for the app's screens.

import Alpine from "./alpine.js";
import { outdated, problem, request } from "./api.js";
import { intervalLengths } from "./cardio.js";
import {
  agoLabel,
  cardioParts,
  dayLabel,
  daysAgo,
  fetchData,
  fmtDuration,
  fmtNum,
  fmtSigned,
  getData,
  isoDay,
  lastBefore,
  loadData,
  MACHINES,
  newest,
  num,
  pick,
  replaceData,
  sameData,
  setParts,
  trendParts,
  weighInParts,
} from "./data.js";
import { Marked } from "./marked.js";
import { platesFor } from "./plates.js";
import { recommendations } from "./recommend.js";
import {
  FEED,
  goBack,
  holdForm,
  keepForm,
  keptForm,
  matchRoute,
  registerForm,
  restoreScroll,
  returnToFeed,
  saveScroll,
} from "./router.js";
import { trend } from "./trend.js";

// How each kind of image is shrunk before it's uploaded. Icons are only shown small. Claude
// scales a 4:3 photo down to 2212 px on its long side, so a photo needs no more.
const SHRINK = { icon: { size: 256, quality: 0.9 }, photo: { size: 2212, quality: 0.8 } };

async function shrinkImage(blob, { size, quality }) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(
    Math.round(bitmap.width * scale),
    Math.round(bitmap.height * scale),
  );
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/webp", quality });
}

// The glyph an exercise shows: its own when drawn, and otherwise the dumbbell.
function glyphOf(exercise) {
  const { glyph } = exercise;
  return glyph && document.getElementById(`icon-${glyph}`) ? glyph : "dumbbell";
}

// The db list each form screen's records live in.
const RECORDS = { entry: "entries", cardio: "cardio", weighIn: "weighIns" };

// True when a screen's record, exercise, or machine doesn't exist, e.g. an entry deleted before
// going forward to it.
function isMissing(route) {
  const db = getData();
  const has = (list, id) => list.some((x) => x.id === id);
  if (route.id) return !has(db[RECORDS[route.name]], route.id);
  if (route.name === "entry") return !has(db.exercises, Number(route.query.exercise));
  if (route.name === "cardio") return !Object.hasOwn(MACHINES, route.query.machine);
  return false;
}

function feedDays(db) {
  const exById = Object.fromEntries(db.exercises.map((e) => [e.id, e]));
  const byDay = new Map([[isoDay(0), []]]);
  const itemsFor = (day) => {
    if (!byDay.has(day)) byDay.set(day, []);
    return byDay.get(day);
  };

  for (const e of db.entries) {
    const ex = exById[e.exerciseId];
    itemsFor(e.day).push({
      key: `e${e.id}`,
      createdAt: e.createdAt,
      href: `/entries/${e.id}`,
      icon: ex.icon,
      glyph: glyphOf(ex),
      title: ex.name,
      parts: setParts(e.sets, ex.kind),
      note: e.notes,
    });
  }
  for (const c of db.cardio) {
    itemsFor(c.day).push({
      key: `c${c.id}`,
      createdAt: c.createdAt,
      href: `/cardio/${c.id}`,
      glyph: c.machine,
      title: MACHINES[c.machine],
      parts: cardioParts(c, db.weighIns),
      note: c.notes,
    });
  }
  for (const w of db.weighIns) {
    itemsFor(w.day).push({
      key: `w${w.id}`,
      createdAt: w.createdAt,
      href: `/weigh-ins/${w.id}`,
      glyph: "weigh-in",
      title: "Weigh-in",
      parts: weighInParts(w),
      note: w.notes,
    });
  }
  Object.keys(db.dayNotes).forEach(itemsFor);

  return [...byDay.keys()]
    .sort()
    .reverse()
    .map((day) => ({
      day,
      label: dayLabel(day),
      note: db.dayNotes[day] ?? "",
      // The most recently logged comes first.
      items: byDay.get(day).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    }));
}

function feedPage() {
  return {
    // The day whose note the dialog edits.
    noteDay: { day: "", label: "" },
    noteDraft: "",
    noteError: "",
    get days() {
      return feedDays(getData());
    },
    openNote(day) {
      this.noteDay = day;
      this.noteDraft = day.note;
      this.noteError = "";
      this.$refs.noteDialog.showModal();
    },
    async saveNote() {
      const { day } = this.noteDay;
      try {
        const { notes } = await request("PUT", `/api/days/${day}/note`, { notes: this.noteDraft });
        if (notes) getData().dayNotes[day] = notes;
        else delete getData().dayNotes[day];
        this.$refs.noteDialog.close();
      } catch (error) {
        this.noteError = `Couldn't save the note. ${problem(error)}`;
      }
    },
  };
}

// When something was last done, how long ago that was, and whether it was today.
function recency(last) {
  return {
    last,
    label: last ? agoLabel(last.day) : "New",
    doneToday: last ? daysAgo(last.day) === 0 : false,
  };
}

// Most recently done first, by day then by when logged. Never-done rows come last, by name.
function byRecency(a, b) {
  if (a.last && b.last) {
    return b.last.day.localeCompare(a.last.day) || b.last.createdAt.localeCompare(a.last.createdAt);
  }
  if (a.last) return -1;
  if (b.last) return 1;
  return a.name.localeCompare(b.name);
}

function addPage() {
  const db = getData();
  const entriesByExercise = Map.groupBy(db.entries, (e) => e.exerciseId);
  const recommended = new Map(recommendations(db, isoDay(0)).exercises.map((r) => [r.id, r]));
  // Hidden exercises are left out, even from search.
  const exercises = db.exercises
    .filter((ex) => !ex.hidden)
    .map((ex) => ({
      key: `e${ex.id}`,
      name: ex.name,
      href: `/entries/new?exercise=${ex.id}`,
      icon: ex.icon,
      glyph: glyphOf(ex),
      score: recommended.get(ex.id).score,
      pills: recommended.get(ex.id).pills,
      practiceDue: recommended.get(ex.id).practiceDue,
      ...recency(newest(entriesByExercise.get(ex.id) ?? [])),
    }));
  // Cardio and weigh-ins have a row of their own at the top, in fixed places.
  const others = [
    ...Object.entries(MACHINES).map(([machine, name]) => ({
      key: machine,
      name,
      href: `/cardio/new?machine=${machine}`,
      glyph: machine,
      pills: [],
      ...recency(newest(db.cardio.filter((c) => c.machine === machine))),
    })),
    {
      key: "weigh-in",
      name: "Weigh-in",
      href: "/weigh-ins/new",
      glyph: "weigh-in",
      pills: [],
      ...recency(newest(db.weighIns)),
    },
  ];
  // The exercises that would help most come first, then the rest by when they were last done. The
  // list leaves out what's done today, which a search still finds.
  const rows = [...exercises, ...others].sort(
    (a, b) => (b.score ?? 0) - (a.score ?? 0) || byRecency(a, b),
  );
  const toDo = rows.filter((row) => exercises.includes(row) && !row.doneToday);

  return {
    q: "",
    others,
    get searching() {
      return this.q.trim() !== "";
    },
    get filtered() {
      const q = this.q.trim().toLowerCase();
      return q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : toDo;
    },
  };
}

// The parts the Exercise, Cardio, and Weigh-in screens share. Each screen adds `title` and `glyph`
// for its header, `values()` for what Save stores, `fill()` to fill the form from its record or a
// starting point, `history()` for the records Last time picks from, and `parts()` to show a record
// as pills. `keep` names state kept with its history entry, like the sets or intervals in `rows`.
function formBase({ record, collection, path, keep }, screen) {
  // What Save would store before any edits, to tell whether there are unsaved ones.
  let pristine;
  const base = {
    record,
    // The header shows the icon when there is one, and otherwise the glyph.
    icon: null,
    canSave: true,
    today: isoDay(0),
    day: record ? record.day : isoDay(0),
    notes: record ? record.notes : "",
    last: null,
    saving: false,
    error: "",
    // What the next tap confirms: "delete" for the entry, or a row's key for that row.
    armed: null,
    done: false,

    init() {
      registerForm(this);
      this.fill();
      pristine = this.values();
      const kept = keptForm();
      if (kept) this.restore(kept);
      this.refreshLast();
    },
    restore(kept) {
      Object.assign(this, kept, kept.rows ? { rows: kept.rows.map(keyed) } : {});
    },
    // Unsaved edits, null once saved or deleted, copied plain since history can't hold proxies.
    formState() {
      return this.done ? null : JSON.parse(JSON.stringify(pick(this, ["day", "notes", ...keep])));
    },
    // The first try at leaving with unsaved edits stays and flashes Save, and the next one leaves.
    hold() {
      if (this.done || this.armed === "leave" || sameData(this.values(), pristine)) return false;
      this.armed = "leave";
      return true;
    },
    // A new form always shows Save, and its required fields block saving until they're filled.
    get hasChanges() {
      if (!record) return true;
      const values = this.values();
      return !sameData(values, pick(record, Object.keys(values)));
    },
    // The record itself is left out: until it's saved, its copy keeps its old day, which is
    // before the new one when it's moved later.
    refreshLast() {
      const others = this.history().filter((x) => x.id !== record?.id);
      this.last = lastBefore(others, { day: this.day, id: record ? record.id : Infinity });
    },
    get lastParts() {
      return this.last ? this.parts(this.last) : [];
    },
    get lastHref() {
      return this.last ? `${path}/${this.last.id}` : "";
    },
    pickDate() {
      this.$refs.date.showPicker();
    },
    setDay(event) {
      // The date picker's clear button would leave no date.
      if (!event.target.value) {
        event.target.value = this.day;
        return;
      }
      this.day = event.target.value;
      this.refreshLast();
      this.touch();
    },
    // An edit clears the last error and disarms what the next tap would confirm.
    touch() {
      this.error = "";
      this.armed = null;
    },
    bump(target, field, dir) {
      const next = Math.round(((Number(target[field.key]) || 0) + dir * field.step) * 100) / 100;
      target[field.key] = field.signed
        ? next
        : Math.min(field.max ?? Infinity, Math.max(field.min ?? 0, next));
      this.touch();
    },
    // The first tap arms a row's remove button and the second removes the row.
    removeRow(i) {
      const key = this.rows[i].key;
      if (this.armed !== key) {
        this.armed = key;
        return;
      }
      this.rows.splice(i, 1);
      this.touch();
    },
    async save() {
      this.saving = true;
      this.error = "";
      try {
        const saved = record
          ? await request("PUT", `/api${path}/${record.id}`, this.values())
          : await request("POST", `/api${path}`, this.values());
        if (record) Object.assign(record, saved);
        else getData()[collection].push(saved);
        this.done = true;
        returnToFeed();
      } catch (error) {
        this.error = `Couldn't save. ${problem(error)}`;
        this.saving = false;
      }
    },
    async remove() {
      if (this.armed !== "delete") {
        this.armed = "delete";
        return;
      }
      try {
        await request("DELETE", `/api${path}/${record.id}`);
        const db = getData();
        db[collection] = db[collection].filter((x) => x.id !== record.id);
        this.done = true;
        returnToFeed();
      } catch (error) {
        this.armed = null;
        this.error = `Couldn't delete. ${problem(error)}`;
      }
    },
  };
  return Object.defineProperties(base, Object.getOwnPropertyDescriptors(screen));
}

// `step` is the −/+ increment and `whole` fields take only whole numbers. Values stay between
// `min`, 0 unless given, and `max`, except added weight, which is optional and negative for assist.
const ADDED_WEIGHT = { key: "weight", label: "added lb", step: 5, optional: true, signed: true };

const SET_FIELDS = {
  weighted: [
    { key: "weight", label: "lb", step: 5 },
    { key: "reps", label: "reps", step: 1, whole: true },
  ],
  bodyweight: [{ key: "reps", label: "reps", step: 1, whole: true }, ADDED_WEIGHT],
  timed: [{ key: "duration", label: "seconds", step: 5, whole: true }, ADDED_WEIGHT],
};

// Sets as they're stored. Added weight of 0 means none.
function storedSets(sets, kind) {
  return sets.map((r) => ({
    weight: kind === "weighted" ? num(r.weight) : num(r.weight) || null,
    reps: num(r.reps),
    duration: num(r.duration),
  }));
}

let rowKey = 0;

function keyed(row) {
  rowKey += 1;
  return { ...row, key: rowKey };
}

function emptySet() {
  return keyed({ weight: null, reps: null, duration: null });
}

function exercisePage(route) {
  const db = getData();
  const record = route.id ? db.entries.find((e) => e.id === route.id) : null;
  const exercise = db.exercises.find(
    (e) => e.id === (record ? record.exerciseId : Number(route.query.exercise)),
  );

  return formBase(
    { record, collection: "entries", path: "/entries", keep: ["rows"] },
    {
      get title() {
        return exercise.name;
      },
      get icon() {
        return exercise.icon;
      },
      glyph: glyphOf(exercise),
      fields: SET_FIELDS[exercise.kind],
      rows: [],
      get canSave() {
        return this.rows.length > 0;
      },
      // The exercise dialog's edits. An image is undefined when unchanged and null when removed.
      // `tips` has null ids on new ones, `dismissed` the ids to dismiss, and `tip` the one typed.
      draft: { name: "", notes: "", tips: [], dismissed: [], tip: "" },
      editBusy: false,
      editError: "",

      // Tips are for next time, so a saved entry doesn't show them.
      get tips() {
        return record ? [] : exercise.tips;
      },
      async dismissTip(tip) {
        try {
          await request("DELETE", `/api/tips/${tip.id}`);
          exercise.tips = exercise.tips.filter((t) => t.id !== tip.id);
        } catch (error) {
          this.error = `Couldn't dismiss the tip. ${problem(error)}`;
        }
      },

      usesPlates: exercise.plateSides > 0,
      bothSides: exercise.plateSides === 2,
      // The plates for the latest set with a weight, or before there is one, last time's first set.
      // The bar is empty when there's neither.
      get plateHint() {
        const latest = this.rows.findLast((row) => num(row.weight) !== null);
        const target = num((latest ?? this.last?.sets[0])?.weight);
        if (target === null) return { label: "Plates", plates: [], description: "No plates" };
        const { plates, weight } = platesFor(target, exercise.plateSides);
        const total = weight === target ? fmtNum(target) : `${fmtNum(weight)} of ${fmtNum(target)}`;
        const side = this.bothSides ? " on each side" : "";
        return {
          label: `Plates · ${total} lb`,
          plates,
          description: plates.length ? plates.join(", ") + side : "No plates",
        };
      },

      history() {
        return db.entries.filter((e) => e.exerciseId === exercise.id);
      },
      parts(entry) {
        return setParts(entry.sets, exercise.kind);
      },
      fill() {
        this.rows = record ? record.sets.map(keyed) : [emptySet()];
      },
      values() {
        return {
          exerciseId: exercise.id,
          day: this.day,
          notes: this.notes,
          sets: storedSets(this.rows, exercise.kind),
        };
      },
      addSet() {
        const lastRow = this.rows.at(-1);
        this.rows.push(lastRow ? keyed(lastRow) : emptySet());
        this.touch();
        this.$nextTick(() =>
          this.$refs.addSet?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
        );
      },

      openEdit() {
        this.draft = {
          name: exercise.name,
          notes: exercise.notes,
          icon: undefined,
          photo: undefined,
          iconUrl: exercise.icon,
          photoUrl: exercise.photo,
          tips: exercise.tips.map(keyed),
          dismissed: [],
          tip: "",
        };
        this.editError = "";
        this.$refs.nameInput.setCustomValidity("");
        this.$refs.editDialog.showModal();
        // showModal focuses the name field, which would open the keyboard.
        this.$refs.editDialog.focus();
      },
      async imageChosen(event, kind) {
        const file = event.target.files[0];
        event.target.value = "";
        if (!file) return;
        // Save waits while the image is shrunk, so it can't save without it.
        this.editBusy = true;
        this.editError = "";
        try {
          this.draft[kind] = await shrinkImage(file, SHRINK[kind]);
          this.draft[`${kind}Url`] = URL.createObjectURL(this.draft[kind]);
        } catch {
          this.editError = "Couldn't read that image.";
        } finally {
          this.editBusy = false;
        }
      },
      addDraftTip() {
        const text = this.draft.tip.trim();
        if (text) this.draft.tips.push(keyed({ id: null, text }));
        this.draft.tip = "";
      },
      dismissDraftTip(tip) {
        if (tip.id !== null) this.draft.dismissed.push(tip.id);
        this.draft.tips = this.draft.tips.filter((t) => t.key !== tip.key);
      },
      removeImage(kind) {
        this.draft[kind] = null;
        this.draft[`${kind}Url`] = null;
      },
      async saveEdit() {
        const name = this.draft.name.trim();
        const taken = db.exercises.some(
          (e) => e.id !== exercise.id && e.name.toLowerCase() === name.toLowerCase(),
        );
        if (!name || taken) {
          this.$refs.nameInput.setCustomValidity(
            name ? "An exercise with that name already exists." : "Enter a name.",
          );
          this.$refs.nameInput.reportValidity();
          return;
        }
        this.addDraftTip();
        this.editBusy = true;
        // Each change applies once the server has it, so saving after a failure redoes only the
        // rest. The name goes first, so a duplicate is caught before any image uploads.
        try {
          Object.assign(
            exercise,
            await request("PUT", `/api/exercises/${exercise.id}`, {
              name,
              notes: this.draft.notes,
            }),
          );
          for (const kind of ["icon", "photo"]) {
            const url = `/api/exercises/${exercise.id}/images/${kind}`;
            if (this.draft[kind] === null && exercise[kind]) {
              await request("DELETE", url);
              exercise[kind] = null;
            } else if (this.draft[kind]) {
              Object.assign(exercise, await request("PUT", url, this.draft[kind]));
              this.draft[kind] = undefined;
            }
          }
          for (const id of this.draft.dismissed) {
            await request("DELETE", `/api/tips/${id}`);
            exercise.tips = exercise.tips.filter((t) => t.id !== id);
          }
          for (const tip of this.draft.tips.filter((t) => t.id === null)) {
            const url = `/api/exercises/${exercise.id}/tips`;
            Object.assign(exercise, await request("POST", url, { text: tip.text }));
            // Tips come back oldest first, so the one just added is last.
            tip.id = exercise.tips.at(-1).id;
          }
          this.$refs.editDialog.close();
        } catch (error) {
          this.editError = `Couldn't save the exercise. ${problem(error)}`;
        } finally {
          this.editBusy = false;
        }
      },
    },
  );
}

const INTERVAL_FIELDS = {
  stairstepper: [{ key: "level", label: "level", step: 1, whole: true, min: 1, max: 25 }],
  treadmill: [
    { key: "speed", label: "mph", step: 1 },
    { key: "incline", label: "incline %", step: 0.5 },
  ],
};

// The form shows times in minutes, to two decimals, and saves them in whole seconds. Rounding to
// two decimals moves a time by at most 0.3 seconds, so a saved time comes back unchanged.
function toMinutes(seconds) {
  return Math.round((seconds / 60) * 100) / 100;
}

function toSeconds(minutes) {
  return Math.round(num(minutes) * 60);
}

function cardioPage(route) {
  const db = getData();
  const record = route.id ? db.cardio.find((c) => c.id === route.id) : null;
  const machine = record ? record.machine : route.query.machine;

  return formBase(
    { record, collection: "cardio", path: "/cardio", keep: ["rows"] },
    {
      title: MACHINES[machine],
      glyph: machine,
      fields: INTERVAL_FIELDS[machine],
      rows: [],
      history() {
        return db.cardio.filter((c) => c.machine === machine);
      },
      parts: (c) => cardioParts(c, db.weighIns),
      // Each row is an interval, with how many minutes it ran.
      fill() {
        const lengths = record ? intervalLengths(record) : [];
        this.rows = record
          ? record.intervals.map(({ level, speed, incline }, i) =>
              keyed({ minutes: toMinutes(lengths[i]), level, speed, incline }),
            )
          : [keyed({ minutes: null, level: null, speed: null, incline: null })];
      },
      values() {
        const stairs = machine === "stairstepper";
        let start = 0;
        const intervals = this.rows.map((row) => {
          const interval = {
            start,
            level: stairs ? num(row.level) : null,
            speed: stairs ? null : num(row.speed),
            incline: stairs ? null : num(row.incline),
          };
          start += toSeconds(row.minutes);
          return interval;
        });
        return { machine, day: this.day, duration: start, intervals, notes: this.notes };
      },
      get started() {
        return this.rows.some((row) => num(row.minutes) !== null);
      },
      get duration() {
        return fmtDuration(this.started ? this.values().duration : null);
      },
      // When each interval ends, up to the first one without a length.
      get ends() {
        const ends = [];
        let end = 0;
        for (const row of this.rows) {
          if (num(row.minutes) === null) break;
          end += toSeconds(row.minutes);
          ends.push(fmtDuration(end));
        }
        return ends;
      },
      // A new interval keeps the settings of the one before it, and its length is typed in.
      addInterval() {
        this.rows.push(keyed({ ...this.rows.at(-1), minutes: null }));
        this.touch();
        this.$nextTick(() =>
          [...this.$refs.intervals.querySelectorAll("[data-length]")].at(-1).focus(),
        );
      },
    },
  );
}

const WEIGHT_FIELD = { key: "weight", label: "lb", step: 0.2 };

function weighInPage(route) {
  const db = getData();
  const record = route.id ? db.weighIns.find((w) => w.id === route.id) : null;

  return formBase(
    { record, collection: "weighIns", path: "/weigh-ins", keep: ["form"] },
    {
      title: "Weigh-in",
      glyph: "weigh-in",
      weightField: WEIGHT_FIELD,
      form: {},
      history() {
        return db.weighIns;
      },
      parts: weighInParts,
      // The trend as of the form's day from saved weigh-ins, so it holds still while typing.
      get trendPills() {
        const t = trend(db.weighIns, db.weightTargets, this.day);
        return t && trendParts(t);
      },
      get trendLabel() {
        const target = db.weightTargets.findLast((t) => t.day <= this.day);
        return target ? `Trend · target ${fmtSigned(target.rate)} lb/wk` : "Trend";
      },
      fill() {
        this.form = { weight: record?.weight ?? null };
      },
      values() {
        return { day: this.day, weight: num(this.form.weight), notes: this.notes };
      },
    },
  );
}

// The server pings the chat's stream every 5 seconds, so one that's quiet for longer has dropped.
const QUIET_MS = 10_000;

const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// A reply's Markdown as HTML. Raw HTML shows as text and images as their descriptions, since a
// reply can quote a web page. Links open outside the app.
const replyMarkdown = new Marked({
  breaks: true,
  renderer: {
    html: ({ text }) => escapeHtml(text),
    image: ({ text }) => escapeHtml(text),
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      if (!/^https?:\/\//i.test(href)) return text;
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${text}</a>`;
    },
  },
});

// The chat with Claude. The server keeps the conversation, replying even with the screen closed, so
// the screen follows its copy. Data reloads after each reply, since a reply can change it.
function chatPage() {
  // The stream from the server, the countdown to replacing it, and whether the screen has closed.
  let events = null;
  let quiet = 0;
  let closed = false;
  // The scrolling conversation, and whether it's scrolled to its end, where it stays as it grows or
  // the screen shrinks for the keyboard.
  let log = null;
  let pinned = true;
  const scrollToEnd = () => {
    log.scrollTop = log.scrollHeight;
  };
  const resized = new ResizeObserver(() => {
    if (pinned) scrollToEnd();
  });
  return {
    loaded: false,
    // Whether the stream has been heard from lately.
    connected: true,
    messages: [],
    // Whether a reply is being written, what it's doing when not writing, and why the last failed.
    busy: false,
    status: "",
    error: "",
    draft: "",
    // The next message's photos, each with a URL for its preview.
    photos: [],
    // Whether chosen photos are still being shrunk.
    reading: false,
    sending: false,
    // Why the screen's own last request failed.
    problem: "",

    init() {
      this.listen();
      log = this.$refs.log;
      log.addEventListener("scroll", () => {
        pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 4;
      });
      resized.observe(log);
      resized.observe(this.$refs.conversation);
    },
    destroy() {
      closed = true;
      events.close();
      clearTimeout(quiet);
      resized.disconnect();
      for (const photo of this.photos) URL.revokeObjectURL(photo.url);
    },
    // Opens a stream from the server, and a new one whenever it goes quiet, since a dropped
    // connection can go unnoticed. A new stream starts with the whole conversation.
    listen() {
      events?.close();
      events = new EventSource("/api/chat");
      const wait = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => {
          this.connected = false;
          this.listen();
        }, QUIET_MS);
      };
      const on = (name, handle) =>
        events.addEventListener(name, (event) => {
          this.connected = true;
          wait();
          handle(event);
        });
      on("state", (event) => {
        const wasBusy = this.busy;
        this.follow(() => Object.assign(this, JSON.parse(event.data), { loaded: true }));
        // Once the screen closes, the feed reloads the data itself, as a form may have opened.
        if (wasBusy && !this.busy) {
          fetchData().then(
            (fresh) => {
              if (!closed) replaceData(fresh);
            },
            () => {},
          );
        }
      });
      on("text", (event) => {
        this.follow(() => {
          this.messages.at(-1).text += JSON.parse(event.data);
        });
      });
      on("ping", () => {});
      wait();
    },
    follow(change) {
      change();
      if (pinned) this.$nextTick(scrollToEnd);
    },
    markdown(text) {
      return replyMarkdown.parse(text);
    },
    async photosChosen(event) {
      const files = [...event.target.files];
      event.target.value = "";
      this.reading = true;
      this.problem = "";
      try {
        for (const file of files) {
          const blob = await shrinkImage(file, SHRINK.photo);
          this.photos.push({ blob, url: URL.createObjectURL(blob) });
        }
      } catch {
        this.problem = "Couldn't read that photo.";
      } finally {
        this.reading = false;
      }
    },
    removePhoto(i) {
      URL.revokeObjectURL(this.photos[i].url);
      this.photos.splice(i, 1);
    },
    setPhotos(blobs) {
      for (const photo of this.photos) URL.revokeObjectURL(photo.url);
      this.photos = blobs.map((blob) => ({ blob, url: URL.createObjectURL(blob) }));
    },
    // Whether there's a message or photo to send and nothing else under way.
    get canSend() {
      return (
        !this.busy &&
        !this.reading &&
        !this.sending &&
        Boolean(this.draft.trim() || this.photos.length)
      );
    },
    // With a mouse or trackpad, Enter sends unless Shift is held. On a phone, it starts a new line.
    enter(event) {
      if (event.shiftKey || event.isComposing || !matchMedia("(pointer: fine)").matches) return;
      event.preventDefault();
      if (this.canSend) event.target.form.requestSubmit();
    },
    async send() {
      pinned = true;
      scrollToEnd();
      await this.ask("Couldn't send", async () => {
        const form = new FormData();
        form.append("text", this.draft);
        for (const photo of this.photos) form.append("photo", photo.blob);
        await request("POST", "/api/chat", form);
        this.draft = "";
        this.setPhotos([]);
      });
    },
    // Where your last message is, the one you can edit.
    get lastSent() {
      return this.messages.findLastIndex((message) => message.role === "user");
    },
    // Takes back your last message and the reply to it, and puts the message back in the box. A
    // right-click with text selected is left to the browser, to copy it.
    edit(event) {
      if (String(getSelection())) return;
      event.preventDefault();
      if (this.sending || this.reading) return;
      return this.ask("Couldn't edit", async () => {
        const { text, photos } = await request("POST", "/api/chat/take-back");
        this.draft = text;
        const blobs = await Promise.all(
          photos.map((id) => fetch(`/api/chat/photos/${id}`).then((response) => response.blob())),
        );
        this.setPhotos(blobs);
      });
    },
    stop() {
      return this.ask("Couldn't stop", () => request("POST", "/api/chat/stop"));
    },
    newChat() {
      return this.ask("Couldn't start a new chat", () => request("DELETE", "/api/chat"));
    },
    async ask(failure, run) {
      this.sending = true;
      this.problem = "";
      try {
        await run();
      } catch (error) {
        this.problem = `${failure}. ${problem(error)}`;
      } finally {
        this.sending = false;
      }
    },
  };
}

// The root component: which screen is showing, switched in place by the router.
function app() {
  // The chat's stream, followed after leaving it until its reply ends.
  let replyWatch = null;
  return {
    route: matchRoute(location.href) ?? FEED,
    // Set on returning to the app or leaving the chat, since the data may have changed elsewhere
    // or a new day begun.
    stale: false,
    // The page's markup calls these directly, and every screen inherits them.
    dayLabel,
    goBack,

    init() {
      window.addEventListener("pagehide", () => keepForm(this.route.name));
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          keepForm(this.route.name);
        } else {
          this.stale = true;
          this.comeBack();
        }
      });
      navigation.addEventListener("navigate", (event) => {
        // Reloads stay real reloads, so they re-read the data.
        if (
          !event.canIntercept ||
          event.hashChange ||
          event.downloadRequest ||
          event.navigationType === "reload"
        )
          return;
        // A link keeps the form behind you in history, so only going back or forward is held.
        if (event.cancelable && event.navigationType !== "push" && holdForm(this.route.name)) {
          event.preventDefault();
          return;
        }
        const route = matchRoute(event.destination.url);
        if (!route) return;
        saveScroll();
        keepForm(this.route.name);
        if (this.route.name === "chat") {
          this.stale = true;
          this.reloadAfterReply();
        }
        event.intercept({
          scroll: "manual",
          handler: async () => {
            // After a deploy, changing screens loads the page fresh, with the new code.
            if (outdated) return location.reload();
            // A deleted or unknown record shows the feed instead.
            if (isMissing(route)) {
              this.route = FEED;
              returnToFeed();
              return;
            }
            this.route = route;
            this.refresh();
            // x-show reveals elements on the next animation frame, so the screen reaches its full
            // height after it. Restoring sooner could cut the scroll position short.
            await this.$nextTick();
            await new Promise(requestAnimationFrame);
            if (event.navigationType === "traverse") restoreScroll();
          },
        });
      });
      if (isMissing(this.route)) {
        this.route = FEED;
        returnToFeed();
      }
    },
    // After a deploy, coming back to the app loads the page fresh, with the new code. A form's
    // unsaved edits come back with it, as on any reload.
    async comeBack() {
      await request("GET", "/api/version").catch(() => {});
      if (outdated) return location.reload();
      this.refresh();
    },
    // A reply can change the data, even after the chat closes, so the chat's stream is followed
    // until a reply still going ends, and then the data reloads.
    reloadAfterReply() {
      replyWatch?.close();
      const events = new EventSource("/api/chat");
      replyWatch = events;
      let replying = false;
      events.addEventListener("state", (event) => {
        if (JSON.parse(event.data).busy) {
          replying = true;
          return;
        }
        events.close();
        if (replying) {
          this.stale = true;
          this.refresh();
        }
      });
    },
    // Reloads stale data in the background and swaps it in on the feed. Forms and the Add screen
    // point into the data they were built from, so it waits until you're back on the feed.
    async refresh() {
      if (!this.stale || this.route.name !== "feed") return;
      const fresh = await fetchData().catch(() => null);
      if (fresh && this.stale && this.route.name === "feed") {
        replaceData(fresh);
        this.stale = false;
      }
    },
  };
}

// The Exercise, Cardio, and Weigh-in screens share one page, which builds the screen for its route.
const FORM_PAGES = { entry: exercisePage, cardio: cardioPage, weighIn: weighInPage };

Alpine.data("app", app);
Alpine.data("feedPage", feedPage);
Alpine.data("addPage", addPage);
Alpine.data("chatPage", chatPage);
Alpine.data("formPage", (route) => FORM_PAGES[route.name](route));

// Alpine starts once the data has loaded, so every screen is built with it.
loadData().then(
  () => Alpine.start(),
  () => {
    document.getElementById("load-error").hidden = false;
  },
);
