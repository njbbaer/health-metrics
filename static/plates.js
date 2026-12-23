// The plates that make up a weight.

// In lb, heaviest first. Taking the heaviest that fits each time uses the fewest of these.
const PLATES = [45, 25, 10, 5, 2.5];
// More than a side holds, so a mistyped weight can't ask for endless plates.
const MAX_PER_SIDE = 20;

/**
 * The fewest plates for `weight` split evenly over `sides`: those on each side, heaviest first, and
 * the total `weight` they make on all sides, which is less when plates can't make it exactly
 * or a side is full.
 */
export function platesFor(weight, sides) {
  let left = weight / sides;
  const plates = [];
  for (const plate of PLATES) {
    for (; left >= plate && plates.length < MAX_PER_SIDE; left -= plate) plates.push(plate);
  }
  return { plates, weight: sides * plates.reduce((sum, plate) => sum + plate, 0) };
}
