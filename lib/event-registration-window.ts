export type EventRegistrationWindow = {
  event_date: string;
  end_date?: string | null;
};

export const EVENT_REGISTRATION_CLOSED_MESSAGE =
  "Registration for this event is closed because the event has already ended.";

export function getEventRegistrationDeadline(event: EventRegistrationWindow): number | null {
  const value = event.end_date || event.event_date;
  const deadline = Date.parse(value);
  return Number.isFinite(deadline) ? deadline : null;
}

/** Close at end_date when provided, otherwise at event_date. Invalid dates fail closed. */
export function isEventRegistrationOpen(event: EventRegistrationWindow, now = Date.now()): boolean {
  const deadline = getEventRegistrationDeadline(event);
  return deadline !== null && deadline > now;
}