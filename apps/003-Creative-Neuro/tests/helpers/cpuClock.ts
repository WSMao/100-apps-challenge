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

/**
 * Runs `work` up to `runs` times and returns the SMALLEST CPU time with that run's result. A performance budget
 * asks "can this be done within N ms", not "was this one run unlucky": a single sample also counts cold JIT
 * compilation, garbage collection and the cache misses of a busy machine (CPU time is not immune to contention),
 * which made 20-30 ms budgets fail at random when the whole suite ran. A real regression is slower on every run.
 * Stops early once a run is within `budget`.
 */
export async function bestCpuTime<T>(runs: number, budget: number, work: () => T | Promise<T>): Promise<{ duration: number; result: T }> {
  let best: { duration: number; result: T } | null = null;
  for (let i = 0; i < runs; i++) {
    const start = cpuNow();
    const result = await work();
    const duration = cpuNow() - start;
    if (!best || duration < best.duration) best = { duration, result };
    if (best.duration < budget) break;
  }
  return best!;
}
