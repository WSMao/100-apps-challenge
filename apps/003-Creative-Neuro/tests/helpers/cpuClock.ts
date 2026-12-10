/**
 * CPU time of this test process in milliseconds, a drop-in for `performance.now()` in performance
 * budgets (#212). Wall time stretches when the full suite runs many test processes on the same cores
 * (a 500-node test went from 1.1s to 10.7s of wall time under load, with CPU time ~0.6-1.2s), which
 * made wall-clock budgets fail at random; CPU time measures the work itself.
 */
export function cpuNow(): number {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
}
