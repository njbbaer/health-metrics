## Icons

An exercise's icon is a line drawing on a 24-unit grid, shown at 32 px. Its markup is the shapes inside a group with `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`, using only shapes like `path` and `circle`. Everyone who uses the app shares the icons, so changing one changes it on every exercise that uses it.

### Style

- Follow Tabler's line style, keeping paths within 2–22.
- Equipment uses `style="stroke:var(--icon-equipment)"` and the person the text color, drawn back to front.
- Show a stick figure doing the movement, built like the treadmill's runner.
- Draw the same equipment the same way in every icon, and the figure in the same proportions.
- Bend joints at natural angles rather than right angles.
- Choose the view that shows what sets the exercise apart, and leave out detail that won't read at 32 px.
- When the legs are well apart and one is in front of the other, leave a small gap between the hip and the leg behind.
- Let feet hover about 0.6 above what they stand on.
- A shape in front of another hides it, and shapes otherwise stay at least 0.5 apart. A hand covers what it grips.
- Center the visual weight horizontally.

### Working

- Use an existing icon when it shows the same movement on the same kind of equipment, even if its name differs a little.
- Otherwise, find the icons with the same equipment or a similar pose, and copy their shapes and proportions.
- If the exercise has a photo, draw its machine as a simplified version of it, carefully working out how each part attaches and moves.
- Render drafts and look closely at each one, at real size and enlarged, before saving. A render gives each draft's horizontal visual center and the extent of its paths.
- Name a new icon after its exercise, like `cable-face-pull`, and set the exercise's `glyph` to it.
- Save a change under a new name when it fits one exercise but not the others that share its icon.
