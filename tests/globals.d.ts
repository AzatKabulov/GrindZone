declare global {
  /** What's saved on the phone. */
  var disk: Map<string, string>;
  /** Storage keys whose next reads fail. */
  var failReads: Set<string>;
  /** Scheduled notifications. */
  var alerts: Map<string, { at: number }>;
}
export {};
