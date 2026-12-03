/** Half-up (away from zero) rounding to `dp` decimals, with a relative epsilon to defeat binary representation artefacts. */
export function roundHalfUp(x: number, dp: number): number {
  const p = 10 ** dp;
  const s = Math.sign(x);
  return (s * Math.round(Math.abs(x) * p * (1 + Number.EPSILON))) / p;
}
