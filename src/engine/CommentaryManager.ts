/**
 * Live Broadcast Commentary Engine (subtitles + optional Web Speech voice announcer).
 */
export class CommentaryManager {
  public currentLine: string | null = null;
  public speechMuted = true; // Clean subtitle ticker active by default; voice toggleable
  private displayTimer = 0;
  private lastSpokenAt = 0;

  public say(line: string, duration = 3.2, priority = false): void {
    this.currentLine = line;
    this.displayTimer = duration;

    if (!this.speechMuted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const now = performance.now();
      if (!priority && now - this.lastSpokenAt < 3500) return;
      try {
        if (priority) window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(line);
        utter.rate = 1.08;
        utter.pitch = 1.0;
        utter.volume = 0.72;
        window.speechSynthesis.speak(utter);
        this.lastSpokenAt = now;
      } catch {
        // Ignore browser speech synthesis blocks
      }
    }
  }

  public update(dt: number): void {
    if (this.displayTimer > 0) {
      this.displayTimer -= dt;
      if (this.displayTimer <= 0) {
        this.displayTimer = 0;
        this.currentLine = null;
      }
    }
  }

  public clear(): void {
    this.currentLine = null;
    this.displayTimer = 0;
  }

  public dispose(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }
}
