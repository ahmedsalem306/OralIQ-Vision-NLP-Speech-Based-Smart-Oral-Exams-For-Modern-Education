/** Only report a continuous gaze once its direction has been held long enough. */
export class GazeHold {
    private direction = "";
    private since = 0;
    private last = 0;
    private qualified = false;

    reset() { this.direction = ""; this.since = 0; this.last = 0; this.qualified = false; }

    update(direction: string, now: number, dt: number): number {
        if (!direction) { this.reset(); return 0; }
        if (this.direction && (now < this.last || now - this.last > 1000)) this.reset();
        if (direction !== this.direction) {
            this.direction = direction; this.since = now; this.qualified = false;
        }
        this.last = now;
        const threshold = direction === "gaze_up" || direction === "gaze_down" ? 2500 : 3000;
        if (now - this.since < threshold) return 0;
        if (!this.qualified) {
            this.qualified = true;
            return (now - this.since) / 1000;
        }
        return dt;
    }
}
