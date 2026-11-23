/** The camera may pause an answer; only an explicit resume command can unlock it. */
export class AnswerGate {
  blocked = false;
  epoch = 0;
  private requested = false;
  start() { this.blocked = false; this.requested = false; this.epoch++; }
  hold() { this.blocked = true; this.requested = false; this.epoch++; }
  requestResume() { if (this.blocked) this.requested = true; }
  resume(centered: boolean, speaking: boolean) {
    if (!this.blocked || !this.requested || !centered || speaking) return false;
    this.blocked = false;
    this.requested = false;
    return true;
  }
}
