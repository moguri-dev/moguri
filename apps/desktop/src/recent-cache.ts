/**
 * Bounded, in-memory, least-recently-used cache for panel reads, so a reopened panel shows its last result at once while it
 * rereads in the background. Nothing is persisted; a renderer reload starts empty.
 */
export class RecentCache<T> {
  private readonly entries = new Map<string, T>();
  constructor(private readonly limit: number) {
    if (!Number.isInteger(limit) || limit < 1) throw new RangeError("RecentCache needs a positive integer limit.");
  }
  get(key: string): T | undefined {
    const value = this.entries.get(key);
    if (value === undefined) return undefined;
    this.entries.delete(key); this.entries.set(key, value);
    return value;
  }
  set(key: string, value: T): void {
    this.entries.delete(key); this.entries.set(key, value);
    while (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
  }
  delete(key: string): void { this.entries.delete(key); }
  get size(): number { return this.entries.size; }
}
