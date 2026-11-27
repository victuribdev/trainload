import type { Stream } from "@trainload/core";

// Differential W′ balance (Skiba et al., 2015). Missing seconds count as 0 W.
// Not clamped at 0: a negative balance means CP or W′ is set too low.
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
