export function isTransientGhError(text: unknown): boolean;
export function withGhRetry<T>(label: string, call: () => Promise<T>): Promise<T>;
export function gh(...args: string[]): Promise<string>;
