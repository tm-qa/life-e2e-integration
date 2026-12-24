/**
 * Console lines of the case now running, as "[TC_07] message". Several cases run at the same time (one per worker
 * process, one case at a time in each), so every line must say which case it belongs to.
 */
let currentCase = '';

/** Called when a case starts: later lines of this worker carry its id. */
export function startCase(id: string): void {
  currentCase = id;
}

export function log(message: string): void {
  console.log(currentCase === '' ? message : `[${currentCase}] ${message}`);
}
