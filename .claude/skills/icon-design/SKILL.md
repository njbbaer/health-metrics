---

name: icon-design
description: Draw or change the app's icons in templates/index.html.
---

## Style

- Follow Tabler's line style, keeping paths within 2–22.
- Equipment uses `style="stroke:var(--icon-equipment)"` and the person the text color, drawn back to front.
- Show a stick figure doing the movement, built like the treadmill's runner.
- Draw the same equipment the same way in every icon, and the figure in the same proportions.
- Bend joints at natural angles rather than right angles.
- Choose the view that shows what sets the exercise apart, and leave out detail that won't read at 32 px.
- Leave a small gap between the far leg and the hip, and let feet hover about 0.6 above what they stand on.
- A shape in front of another hides it, and shapes otherwise stay at least 0.5 apart. A hand covers what it grips.
- Center the visual weight horizontally.

## Working

- If the exercise has a photo in `exercise_images`, draw its machine as a simplified version of it, carefully working out how each part attaches and moves.
- Render drafts with `node .claude/skills/icon-design/preview.mjs <drafts> <out.png>`, which prints each one's visual center and extent. Look at each render before showing it, then open it with `xdg-open`.
- Check the finished icon at real size in the dev app.
- After deploying a new icon, set it on the exercises it fits in each person's production database.
