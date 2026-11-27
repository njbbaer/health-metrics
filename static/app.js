// Alpine components for the app's screens.

import Alpine from "./alpine.js";
import { ApiError, problem, request } from "./api.js";
import {
  agoLabel,
  cardioParts,
  dayLabel,
  daysAgo,
  getData,
  isBefore,
  isoDay,
  lastBefore,
  loadData,
  MACHINES,
  newest,
  num,
  pick,
  sameData,
  setParts,
  weighInParts,
} from "./data.js";
import { deleteImage, getImage, putImage } from "./images.js";
import {
  FEED,
  goBack,
  keepForm,
  keptForm,
  matchRoute,
  registerForm,
  restoreScroll,
  returnToFeed,
  saveScroll,
} from "./router.js";

// Icons are only shown small, so they're stored at most this many pixels on a side.
const ICON_SIZE = 256;

async function shrinkImage(blob, size) {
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
  return canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
}

// Icon URLs by exercise ID, loaded once when the app opens.
async function loadIcons() {
  const ids = getData().exercises.map((e) => e.id);
  const blobs = await Promise.all(ids.map((id) => getImage(id, "icon")));
  ids.forEach((id, i) => {
    if (blobs[i]) Alpine.store("icons")[id] = URL.createObjectURL(blobs[i]);
  });
}

// The db list each form screen's records live in.
const RECORDS = { entry: "entries", cardio: "cardio", weighIn: "weighIns" };

// True when a screen's record or exercise doesn't exist, e.g. an entry deleted before going
// forward to it.
function isMissing(route) {
  const db = getData();
  const has = (list, id) => list.some((x) => x.id === id);
  if (route.id) return !has(db[RECORDS[route.name]], route.id);
  return route.name === "entry" && !has(db.exercises, Number(route.query.exercise));
}

function feedDays(db) {
  const exById = Object.fromEntries(db.exercises.map((e) => [e.id, e]));
  const byDay = new Map([[isoDay(0), []]]);
  const itemsFor = (day) => {
    if (!byDay.has(day)) byDay.set(day, []);
    return byDay.get(day);
  };
  const logged = (list) => [...list].sort((a, b) => a.id - b.id);

  // Each day lists its exercises, then cardio, then the weigh-in, each in the order logged.
  for (const e of logged(db.entries)) {
    const ex = exById[e.exerciseId];
    itemsFor(e.day).push({
      key: `e${e.id}`,
      href: `/entries/${e.id}`,
      icon: Alpine.store("icons")[ex.id],
      glyph: "dumbbell",
      title: ex.name,
      parts: setParts(e.sets, ex.kind),
      note: e.notes,
    });
  }
  for (const c of logged(db.cardio)) {
    itemsFor(c.day).push({
      key: `c${c.id}`,
      href: `/cardio/${c.id}`,
      glyph: c.machine,
      title: MACHINES[c.machine],
      parts: cardioParts(c),
      note: c.notes,
    });
  }
  for (const w of logged(db.weighIns)) {
    itemsFor(w.day).push({
      key: `w${w.id}`,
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
      items: byDay.get(day),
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

function pickerPage() {
  const db = getData();
  const lastDone = {};
  for (const e of db.entries) {
    const cur = lastDone[e.exerciseId];
    if (!cur || isBefore(cur, e)) lastDone[e.exerciseId] = e;
  }
  const exercises = db.exercises
    .map((ex) => {
      const last = lastDone[ex.id];
      return {
        ...ex,
        last,
        label: last ? agoLabel(last.day) : "New",
        doneToday: last ? daysAgo(last.day) === 0 : false,
      };
    })
    .sort((a, b) => {
      if (a.last && b.last) return isBefore(a.last, b.last) ? 1 : -1;
      if (a.last) return -1;
      if (b.last) return 1;
      return a.name.localeCompare(b.name);
    });

  return {
    q: "",
    choosingKind: false,
    error: "",
    exercises,
    get query() {
      return this.q.trim();
    },
    get filtered() {
      const q = this.query.toLowerCase();
      return q ? this.exercises.filter((e) => e.name.toLowerCase().includes(q)) : this.exercises;
    },
    get canCreate() {
      const q = this.query.toLowerCase();
      return q !== "" && !this.exercises.some((e) => e.name.toLowerCase() === q);
    },
    async create(kind) {
      try {
        const exercise = await request("POST", "/api/exercises", {
          name: this.query,
          kind,
          notes: "",
        });
        getData().exercises.push(exercise);
        navigation.navigate(`/entries/new?exercise=${exercise.id}`);
      } catch (error) {
        this.error = `Couldn't create the exercise. ${problem(error)}`;
      }
    },
  };
}

// The parts the Exercise, Cardio, and Weigh-in screens share. Each screen adds `values()`, what
// Save stores; `fill()`, which fills the form from its record or, on a new form, from last time;
// `history()`, the records its Last time box picks from; and `parts()`, which formats a record as
// pills. `keep` names the screen's own state that's kept with its history entry.
function formPage({ record, collection, path, keep }, screen) {
  const base = {
    record,
    today: isoDay(0),
    day: record ? record.day : isoDay(0),
    notes: record ? record.notes : "",
    last: null,
    dirty: false,
    saving: false,
    error: "",
    // What the next tap confirms: "delete" for the entry, or a set's key for that set.
    armed: null,
    done: false,

    init() {
      registerForm(this);
      const kept = keptForm();
      if (kept) this.restore(kept);
      this.refreshLast();
      if (!kept) this.fill();
    },
    restore(kept) {
      Object.assign(this, kept);
    },
    // Unsaved edits, or null once saved or deleted.
    formState() {
      return this.done
        ? null
        : JSON.parse(JSON.stringify(pick(this, ["day", "notes", "dirty", ...keep])));
    },
    savedValues() {
      return pick(record, Object.keys(this.values()));
    },
    // A new record can always be saved, since an untouched copy of last time is valid.
    get hasChanges() {
      return !record || !sameData(this.values(), this.savedValues());
    },
    refreshLast() {
      this.last = lastBefore(this.history(), { day: this.day, id: record ? record.id : Infinity });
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
      if (!record && !this.dirty) this.fill();
    },
    touch() {
      this.dirty = true;
      this.error = "";
      this.armed = null;
    },
    bump(target, field, dir) {
      const next = Math.round(((Number(target[field.key]) || 0) + dir * field.step) * 100) / 100;
      target[field.key] = field.signed ? next : Math.max(0, next);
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

// `step` is the −/+ increment, and `whole` fields only take whole numbers. Added weight is
// optional and can go below zero, which means assist from an assisted machine.
const ADDED_WEIGHT = { key: "weight", label: "added lb", step: 5, optional: true, signed: true };

const SET_FIELDS = {
  weighted: [
    { key: "weight", label: "lb", step: 5 },
    { key: "reps", label: "reps", step: 1, whole: true },
  ],
  bodyweight: [{ key: "reps", label: "reps", step: 1, whole: true }, ADDED_WEIGHT],
  timed: [{ key: "duration", label: "seconds", step: 15, whole: true }, ADDED_WEIGHT],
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

function keyed(set) {
  rowKey += 1;
  return { ...set, key: rowKey };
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

  return formPage(
    { record, collection: "entries", path: "/entries", keep: ["rows"] },
    {
      exercise,
      fields: SET_FIELDS[exercise.kind],
      rows: [],
      get iconUrl() {
        return Alpine.store("icons")[exercise.id] ?? null;
      },
      // The exercise dialog's edits. An image is undefined when unchanged and null when removed.
      draft: { name: "", notes: "" },
      editSaving: false,
      editError: "",

      restore(kept) {
        Object.assign(this, kept, { rows: kept.rows.map(keyed) });
      },
      history() {
        return db.entries.filter((e) => e.exerciseId === exercise.id);
      },
      parts(entry) {
        return setParts(entry.sets, exercise.kind);
      },
      fill() {
        const src = record ?? this.last;
        this.rows = src ? src.sets.map(keyed) : [emptySet()];
      },
      values() {
        return {
          exerciseId: exercise.id,
          day: this.day,
          notes: this.notes,
          sets: storedSets(this.rows, exercise.kind),
        };
      },
      savedValues() {
        return {
          ...pick(record, ["exerciseId", "day", "notes"]),
          sets: storedSets(record.sets, exercise.kind),
        };
      },
      addSet() {
        const lastRow = this.rows[this.rows.length - 1];
        this.rows.push(lastRow ? keyed(lastRow) : emptySet());
        this.touch();
        this.$nextTick(() =>
          this.$refs.addSet?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
        );
      },
      // The first tap arms a set's remove button and the second removes the set.
      removeRow(i) {
        const key = this.rows[i].key;
        if (this.armed !== key) {
          this.armed = key;
          return;
        }
        this.rows.splice(i, 1);
        this.touch();
      },

      async openEdit() {
        this.draft = {
          name: exercise.name,
          notes: exercise.notes,
          icon: undefined,
          photo: undefined,
          iconUrl: this.iconUrl,
          photoUrl: null,
        };
        this.editError = "";
        this.$refs.nameInput.setCustomValidity("");
        this.$refs.editDialog.showModal();
        // showModal focuses the name field, which would open the keyboard.
        this.$refs.editDialog.focus();
        const photo = await getImage(exercise.id, "photo");
        if (photo && this.draft.photo === undefined)
          this.draft.photoUrl = URL.createObjectURL(photo);
      },
      async iconChosen(event) {
        const file = event.target.files[0];
        event.target.value = "";
        if (!file) return;
        this.draft.icon = await shrinkImage(file, ICON_SIZE);
        this.draft.iconUrl = URL.createObjectURL(this.draft.icon);
      },
      photoChosen(event) {
        const file = event.target.files[0];
        event.target.value = "";
        if (!file) return;
        this.draft.photo = file;
        this.draft.photoUrl = URL.createObjectURL(file);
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
        this.editSaving = true;
        try {
          const saved = await request("PUT", `/api/exercises/${exercise.id}`, {
            name,
            notes: this.draft.notes,
          });
          for (const kind of ["icon", "photo"]) {
            if (this.draft[kind] === null) await deleteImage(exercise.id, kind);
            else if (this.draft[kind]) await putImage(exercise.id, kind, this.draft[kind]);
          }
          Object.assign(exercise, saved);
          if (this.draft.icon === null) delete Alpine.store("icons")[exercise.id];
          else if (this.draft.icon) Alpine.store("icons")[exercise.id] = this.draft.iconUrl;
          this.$refs.editDialog.close();
        } catch (error) {
          if (error instanceof ApiError && error.status === 409) {
            this.$refs.nameInput.setCustomValidity("An exercise with that name already exists.");
            this.$refs.nameInput.reportValidity();
          } else {
            this.editError = `Couldn't save the exercise. ${problem(error)}`;
          }
        } finally {
          this.editSaving = false;
        }
      },
    },
  );
}

// Fields without a `step` are typed in rather than stepped.
const MINUTES = { key: "minutes", label: "minutes", step: 1 };

const CARDIO_FIELDS = {
  stairstepper: [
    MINUTES,
    { key: "level", label: "level", step: 1, whole: true },
    { key: "steps", label: "steps", whole: true },
  ],
  treadmill: [
    MINUTES,
    { key: "speed", label: "mph", step: 0.1 },
    { key: "incline", label: "incline %", step: 0.5 },
    { key: "distance", label: "distance (mi)" },
  ],
};

function cardioPage(route) {
  const db = getData();
  const record = route.id ? db.cardio.find((c) => c.id === route.id) : null;

  return formPage(
    { record, collection: "cardio", path: "/cardio", keep: ["machine", "form"] },
    {
      machines: MACHINES,
      machine: record ? record.machine : (newest(db.cardio)?.machine ?? "stairstepper"),
      form: {},
      get fields() {
        return CARDIO_FIELDS[this.machine];
      },
      history() {
        return db.cardio.filter((c) => c.machine === this.machine);
      },
      parts: cardioParts,
      // Duration, level, speed, and incline carry over from last time; steps and distance don't.
      fill() {
        const own = record?.machine === this.machine ? record : null;
        const src = own ?? this.last;
        this.form = {
          minutes: src ? src.duration / 60 : null,
          level: src?.level ?? null,
          speed: src?.speed ?? null,
          incline: src?.incline ?? null,
          steps: own?.steps ?? null,
          distance: own?.distance ?? null,
        };
      },
      values() {
        const f = this.form;
        const stairs = this.machine === "stairstepper";
        return {
          machine: this.machine,
          day: this.day,
          duration: Math.round(num(f.minutes) * 60),
          level: stairs ? num(f.level) : null,
          steps: stairs ? num(f.steps) : null,
          speed: stairs ? null : num(f.speed),
          incline: stairs ? null : num(f.incline),
          distance: stairs ? null : num(f.distance),
          notes: this.notes,
        };
      },
      machineChanged() {
        this.refreshLast();
        this.fill();
        this.dirty = false;
      },
    },
  );
}

const WEIGHT_FIELD = { key: "weight", label: "lb", step: 0.2 };

function weighInPage(route) {
  const db = getData();
  const record = route.id ? db.weighIns.find((w) => w.id === route.id) : null;

  return formPage(
    { record, collection: "weighIns", path: "/weigh-ins", keep: ["form"] },
    {
      field: WEIGHT_FIELD,
      form: {},
      history() {
        return db.weighIns;
      },
      parts: weighInParts,
      fill() {
        this.form = { weight: (record ?? this.last)?.weight ?? null };
      },
      values() {
        return { day: this.day, weight: num(this.form.weight), notes: this.notes };
      },
    },
  );
}

// The root component: which screen is showing, switched in place by the router.
function app() {
  return {
    route: matchRoute(location.href) ?? FEED,
    // The page's markup calls these directly, and every screen inherits them.
    dayLabel,
    goBack,

    init() {
      loadIcons();
      window.addEventListener("pagehide", () => keepForm(this.route.name));
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") keepForm(this.route.name);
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
        const route = matchRoute(event.destination.url);
        if (!route) return;
        saveScroll();
        keepForm(this.route.name);
        event.intercept({
          scroll: "manual",
          handler: async () => {
            // A deleted or unknown record shows the feed instead.
            if (isMissing(route)) {
              this.route = FEED;
              returnToFeed();
              return;
            }
            this.route = route;
            // x-show reveals the feed on the next animation frame, so restore after it.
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
  };
}

Alpine.store("icons", {});
Alpine.data("app", app);
Alpine.data("feedPage", feedPage);
Alpine.data("pickerPage", pickerPage);
Alpine.data("exercisePage", exercisePage);
Alpine.data("cardioPage", cardioPage);
Alpine.data("weighInPage", weighInPage);

// Alpine starts once the data has loaded, so every screen is built with it.
if (
  await loadData().then(
    () => true,
    () => false,
  )
)
  Alpine.start();
else document.getElementById("load-error").hidden = false;
