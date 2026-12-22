export class RefreshQueue {
  constructor(run, onError = () => {}) { this.run = run; this.onError = onError; this.commands = []; this.batches = []; this.prefetch = false; this.running = false; this.active = 0; this.stopped = false; }
  get feedback() { return this.batches.length > 0; }
  retry(delay, ready) { this.cancelRetry(); this.retryTimer = setTimeout(() => { this.retryTimer = null; if (this.stopped) return; if (ready()) this.fill(); else this.retry(delay, ready); }, delay); }
  cancelRetry() { clearTimeout(this.retryTimer); this.retryTimer = null; }
  command(text, id = null) { if (text) this.commands.push({ text, id }); this.pump(); }
  changed(feedbackBefore) { if (typeof feedbackBefore === 'string') { if (!this.batches.some(batch => batch.feedbackBefore === feedbackBefore)) this.batches.push({ feedbackBefore, armed: true }); } else if (!this.batches.some(batch => batch.armed && !batch.feedbackBefore)) this.batches.push({ feedbackBefore: null, armed: true }); this.pump(); }
  sealFeedback(feedbackBefore) { this.batches = this.batches.filter(batch => batch.feedbackBefore); if (!this.batches.some(batch => batch.feedbackBefore === feedbackBefore)) this.batches.unshift({ feedbackBefore, armed: false }); }
  armFeedback(feedbackBefore) { const batch = this.batches.find(batch => batch.feedbackBefore === feedbackBefore); if (!batch) return; batch.armed = true; this.pump(); }
  fill() { this.prefetch = true; this.pump(); }
  stop() { this.cancelRetry(); this.stopped = true; this.commands.length = 0; this.batches.length = 0; this.prefetch = false; }
  async pump() {
    if (this.stopped || this.running) return;
    let task;
    if (this.commands.length) { const next = this.commands.shift(); task = { reason: 'command', command: next.text, ...(next.id ? { commandId: next.id } : {}) }; this.batches.length = 0; this.prefetch = false; }
    else if (this.batches[0]?.armed) { const batch = this.batches.shift(); task = { reason: 'feedback', command: '', ...(batch.feedbackBefore ? { feedbackBefore: batch.feedbackBefore } : {}) }; this.prefetch = false; }
    else if (this.prefetch && !this.batches.length) { task = { reason: 'prefetch', command: '' }; this.prefetch = false; }
    else return;
    this.active++; this.running = true;
    try { await this.run(task); } catch (error) { this.onError(error); }
    finally { this.active--; this.running = this.active > 0; if (!this.stopped) this.pump(); }
  }
}
