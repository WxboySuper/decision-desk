/** Run a generator across macrotasks so long deterministic builds never block a frame. */
export type SliceSchedule = (resume: () => void) => void;

export const defaultSliceSchedule: SliceSchedule = resume => { setTimeout(resume, 0); };

export interface RunInSlicesOptions {
  /** Wall milliseconds of work allowed in one task before yielding. */
  budgetMs?: number;
  now?: () => number;
  schedule?: SliceSchedule;
  cancelled?: () => boolean;
}

/** Drive `steps` until it returns, yielding to the scheduler after each time budget.
 *  Returns undefined when `cancelled` becomes true. */
export async function runInSlices<T>(steps: Iterator<void, T, unknown>, options: RunInSlicesOptions = {}): Promise<T | undefined> {
  const budgetMs = options.budgetMs ?? 8;
  const now = options.now ?? (() => performance.now());
  const schedule = options.schedule ?? defaultSliceSchedule;
  const cancelled = options.cancelled ?? (() => false);
  for (;;) {
    if (cancelled()) return undefined;
    const started = now();
    let next = steps.next();
    while (!next.done && now() - started < budgetMs) next = steps.next();
    if (next.done) return next.value;
    if (cancelled()) return undefined;
    await new Promise<void>(resolve => { schedule(resolve); });
  }
}
