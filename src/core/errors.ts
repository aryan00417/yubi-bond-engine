export type ErrorCode =
  | "INVALID_DATE"
  | "INVALID_SPEC"
  | "INVALID_YIELD"
  | "INVALID_CURVE"
  | "INVALID_OBSERVATIONS"
  | "SETTLEMENT_BEFORE_ISSUE"
  | "SETTLEMENT_AT_OR_AFTER_MATURITY"
  | "INVALID_PRICE"
  | "YIELD_NOT_BRACKETED"
  | "NO_CONVERGENCE";

/** Every failure the engine can raise is an EngineError with a stable machine-readable code. */
export class EngineError extends Error {
  constructor(public readonly code: ErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = "EngineError";
  }
}
