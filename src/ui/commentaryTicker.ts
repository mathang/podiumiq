/**
 * Lightweight Australian broadcast callout ticker positioned cleanly below the top strip.
 */
export class CommentaryTicker {
  private remainingSec = 0;

  constructor(private readonly el: HTMLElement) {}

  public show(line: string, durationSec = 2.8): void {
    this.el.textContent = line;
    this.el.classList.remove('hidden');
    this.remainingSec = durationSec;
  }

  public step(dtSec: number): void {
    if (this.remainingSec <= 0) return;
    this.remainingSec -= dtSec;
    if (this.remainingSec <= 0) {
      this.el.classList.add('hidden');
    }
  }

  public clear(): void {
    this.remainingSec = 0;
    this.el.classList.add('hidden');
  }
}
