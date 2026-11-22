/**
 * Thrown when an event cannot be emitted the way it was asked to be.
 *
 * @group Errors/Event
 *
 * @throws When an event class without a registrar of its own is given to `@EventSource`.
 */
export class EventError extends Error {
  /**
   * The name of the event class.
   */
  readonly eventClassName: string;

  /**
   * @param message The error message.
   * @param eventClassName The event class the failure is about.
   */
  constructor(message: string, eventClassName: string) {
    super(message);

    this.eventClassName = eventClassName;

    Object.setPrototypeOf(this, EventError.prototype);
  }
}
