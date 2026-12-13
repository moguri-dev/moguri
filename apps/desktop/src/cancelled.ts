/**
 * True for the AbortError a request raises when the app itself cancelled it (a panel closed, a newer read replaced it).
 * Such a rejection is not a failure and must not be shown as "The user aborted a request."
 */
export const cancelledByApp = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
