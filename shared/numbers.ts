/**
 * A number to `digits` decimal places, for showing. Anything that rounds to
 * zero shows as zero, never "-0.000": floating-point noise in a total that is
 * really zero shouldn't carry a sign.
 */
export function fixed(v: number, digits: number): string {
  const s = v.toFixed(digits);
  return Number(s) === 0 ? (0).toFixed(digits) : s;
}
