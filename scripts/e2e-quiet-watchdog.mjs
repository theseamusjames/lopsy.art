/**
 * A Playwright reporter that says when a run has gone quiet, and stops it
 * when it stays quiet: a quiet run is a hung run.
 *
 * Quiet means no test step has ended anywhere in the run (an action, an
 * expect, a hook, a test) for E2E_QUIET_S seconds (default 120). It then
 * prints each running test and the step it is in, once a minute. After
 * E2E_QUIET_STOP_S seconds (default 600) it stops the run as Ctrl-C does:
 * the running tests end as interrupted, the reports are written, and the
 * run exits with an error, naming the test and step it stopped in.
 *
 * scripts/e2e-gate.mjs adds it to every gate run. To add it to another:
 *   pnpm exec playwright test --reporter=list,../../scripts/e2e-quiet-watchdog.mjs …
 *
 * Plain Node, no dependencies.
 */
export default class QuietWatchdog {
  constructor() {
    this.quietMs = Number(process.env.E2E_QUIET_S ?? 120) * 1000;
    this.stopMs = Number(process.env.E2E_QUIET_STOP_S ?? 600) * 1000;
    this.last = Date.now();
    this.lastWarning = 0;
    /** Each running test's title and its open steps, innermost last. */
    this.running = new Map();
  }

  onBegin() {
    this.last = Date.now();
    this.timer = setInterval(() => this.check(), 5000);
    this.timer.unref();
  }

  onTestBegin(test) {
    this.running.set(test.id, { title: test.titlePath().filter(Boolean).join(' › '), steps: [] });
    this.heard();
  }

  onStepBegin(test, _result, step) {
    this.running.get(test.id)?.steps.push(step);
  }

  onStepEnd(test, _result, step) {
    const steps = this.running.get(test.id)?.steps;
    const at = steps?.lastIndexOf(step) ?? -1;
    if (at >= 0) steps.splice(at, 1);
    this.heard();
  }

  onTestEnd(test) {
    this.running.delete(test.id);
    this.heard();
  }

  onEnd() {
    clearInterval(this.timer);
  }

  printsToStdio() {
    // It prints only when a run goes quiet; the run's own reporter prints the rest.
    return false;
  }

  heard() {
    this.last = Date.now();
    this.lastWarning = 0;
  }

  where() {
    return [...this.running.values()].map(({ title, steps }) => `${title}${steps.length > 0 ? ` at "${steps.at(-1).title}"` : ''}`);
  }

  check() {
    const quiet = Date.now() - this.last;
    if (quiet < this.quietMs) return;
    const seconds = Math.round(quiet / 1000);
    if (quiet >= this.stopMs) {
      clearInterval(this.timer);
      process.stdout.write(`\n[watchdog] nothing has finished for ${seconds} s (E2E_QUIET_STOP_S=${this.stopMs / 1000}): stopping the run\n`);
      for (const line of this.where()) process.stdout.write(`[watchdog]   stopped in ${line}\n`);
      process.kill(process.pid, 'SIGINT');
      return;
    }
    if (Date.now() - this.lastWarning < 60_000) return;
    this.lastWarning = Date.now();
    process.stdout.write(`\n[watchdog] quiet for ${seconds} s; the run stops at ${this.stopMs / 1000} s. Running:\n`);
    for (const line of this.where()) process.stdout.write(`[watchdog]   ${line}\n`);
  }
}
