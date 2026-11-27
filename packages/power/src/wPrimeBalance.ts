import type { Stream } from "@trainload/core";

/**
 * W′ balance, second by second (Skiba et al., 2015, differential model).
 *
 * Above CP the "battery" drains linearly with the watts above CP:
 *     W′bal -= (P − CP) · 1 s
 * Below CP it recharges, fast when it's nearly empty and slow when it's nearly full:
 *     W′bal += (CP − P) · (W′ − W′bal) / W′ · 1 s
 *
 * A `null` second (pause or dropout) counts as 0 W, i.e. full recovery rate.
 * The result can go below 0 when the athlete beats the model: a sign that CP
 * or W′ are set too low.
 */
export function wPrimeBalance(
  power: Stream,
  cp: number,
  wPrime: number,
): number[] {
  const balance: number[] = new Array(power.length);
  let bal = wPrime;
  for (let i = 0; i < power.length; i++) {
    const p = power[i] ?? 0;
    if (p > cp) {
      bal -= p - cp;
    } else {
      bal += ((cp - p) * (wPrime - bal)) / wPrime;
    }
    balance[i] = bal;
  }
  return balance;
}
