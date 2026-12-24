## Days

`day` is the local date in `America/Los_Angeles`.

## Sets

- Weight is what was added: the pin number on stacks and cables, all plates on both sides for bars and plate-loaded machines, and one dumbbell's or kettlebell's weight even when holding two. It leaves out the bar and other built-in weight, which the exercise's notes give when known.
- Sets of `weighted` exercises have `weight_lb` and `reps`. Sets of `bodyweight` exercises have `reps`, and sets of `timed` exercises have `duration_s`. For those two kinds, `weight_lb` is NULL when nothing was added and negative for assist, where −50 means 50 lb of assist. A set's other columns are NULL.
- Reps and durations are per side for exercises done one side at a time.

## Plates

`exercises.plate_sides` is how many places an exercise's plates go: 2 when they're split between two sides, as on a bar or most plate-loaded machines, 1 when they all go in one place, as on a T-bar row, and 0, the default, without plates. Set it on each new exercise that uses plates. Its screen then shows the plates to load for the latest set, or for last time's first set before one has a weight.

## Cardio

Steps, distance, and calories aren't stored. `static/cardio.js` works them out from the intervals: distance from the treadmill's speed, steps from the stairstepper's step rate at each level, and excess calories, above resting, from the work at the weight of the nearest weigh-in.

## Weight Targets

A row in `weight_targets` is the rate of weight change aimed for, in lb a week and negative for losing, from its day until the next row's. Change the target by adding a row for the day the change starts. Keep the old rows, since the weight trend uses them.

## Photos

A photo in `exercise_images` shows an exercise's machine, for identifying it. The app caches a photo by its `created_at`, so a replaced photo needs a new one.

## Icons

`exercises.glyph` names an exercise's icon. A new exercise gets one drawn in the background a few minutes after it's added, which shows the next time the app's data reloads, as on leaving the chat or coming back to the app.

## Tips

A tip in `tips` shows on its exercise's screen when logging a new entry, until it's dismissed.

## Hidden Exercises

A hidden exercise is one the user has stopped doing. The app leaves it out of the add screen, its search, and recommendations, but its entries still show and count. Leave it out too when listing, comparing, or suggesting exercises, unless the user asks about it, but count its sets in history and totals.

When the user stops doing an exercise, hide it if it has entries and delete it if it doesn't. An exercise can't be deleted until its entries are.

## Memories

A row in `memories` is a fact about the user for the chat to keep in mind in later conversations. Leave out what the app's data already records and what matters only today.

Other things the user wants kept belong elsewhere. A detail of an exercise's machine or setup goes in `exercises.notes`. A temporary reminder for when they log an exercise goes in `tips`. Something about one entry, cardio session, or weigh-in goes in its `notes`, and something about a whole day goes in `day_notes`.

Write each memory as one short declarative fact. When the time since or until a date matters, put the date in `day`, not in the text. Date a pregnancy from its start, 280 days before its due date.

## Muscles

The add screen recommends exercises that balance training across the muscles in `muscles`. A muscle's importance sets its share of training relative to the others. `exercise_muscles` gives how much one set of an exercise counts as a set for each muscle it works.

An importance of 1 is a typical muscle, and 2 aims for twice its sets. Most are 0.5 to 1.5. Go up to 3 only for a few muscles the user has a particular reason to focus on. Don't tune importance to get a muscle highlighted, since a highlight only means it's behind the others right now.

Give each new exercise its muscles, and the columns under Set Cost, in the production database, as for any other data change:

- 1 is a full set, as much as a set of an exercise aimed at that muscle. A muscle that assists gets about 0.5, as in fractional set counting. Muscles holding a heavy load, like grip on a deadlift, get some credit, as do muscles working hard to brace or balance, like the abductors in a split squat. Leave out muscles that only lightly steady the body.
- Judge from the exercise's machine and setup, and from growth studies over muscle-activity ones where they exist. Check the values against published research.
- The muscle list is the same for everyone. Change a muscle's importance to fit the user, but don't add or remove muscles or change their sizes.

## Set Cost

Recommendations divide what a set gives by its cost in time and energy, where a hard set of leg curls is about 1 and a trap bar deadlift about 2.5. The app works out the cost, which `recommendations()` gives, from the exercise's muscles, the plates last used, and two columns to set:

- `one_sided` is 1 when a set is done on one side and then the other, like a split squat. Alternating sides each rep, like a hammer curl, is 0.
- `strain`, from 0 to 1, is how much the whole body braces against a heavy load, beyond the muscles worked. A heavy deadlift is 1, a barbell row is about 0.5, and most exercises are 0, including machines and dumbbells.

## Practice

`exercises.practice`, from 0 to 1, brings an exercise back in recommendations the longer it goes undone. It's how much a set counts as practice of the exercise itself, where 1 is as much as a full set for an average muscle.

Most exercises have 0, the default. Give practice only to a handful the user wants to stay good at for themselves, like free-weight lifts for practical strength, since each takes turns from the rest. Start at 0.15, or up to 0.5 for a costly lift the user wants to do often to raise their numbers. How often that brings a lift back depends on its cost and how many exercises they do a session, so don't promise a schedule.

## Exercise Names

- Names are "Equipment movement" in sentence case and singular, e.g. "Dumbbell hammer curl". Equipment is a word like barbell, dumbbell, trap bar, cable, or machine. The movement is its common name.
- Brand, model, attachment, grip, seat setting, and bar weight go in the exercise's notes, in that order, as one comma-separated line with no period, e.g. "Matrix, feet 3, hips 1, back 5". The brand goes in the name when it's needed to tell apart two machines for the same movement.
- "Farmer carry" has no equipment word. It covers carries with kettlebells, plates, or dumbbells.
