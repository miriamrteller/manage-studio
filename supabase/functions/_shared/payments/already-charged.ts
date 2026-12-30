/**
 * This charge was already sent: paid, or its result still unclear. Nothing is charged again, and it
 * is not a failed payment, so nobody is told that it failed.
 */
export class AlreadyChargedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AlreadyChargedError";
  }
}
