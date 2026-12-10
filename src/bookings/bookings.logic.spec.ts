import { BOOKING_TRANSITIONS, parseDay, todayKenya } from './bookings.service';

describe('booking helpers', () => {
  it('parses strict YYYY-MM-DD dates as UTC midnight', () => expect(parseDay('2027-03-05').toISOString()).toBe('2027-03-05T00:00:00.000Z'));
  it('rejects malformed or impossible dates', () => {
    for (const bad of ['2027-3-5', '2027-02-30', 'tomorrow', '2027-13-01', '2027-03-05T10:00:00Z']) expect(() => parseDay(bad)).toThrow();
  });
  it('todayKenya is a UTC-midnight date', () => expect(todayKenya().getUTCHours()).toBe(0));
  it('terminal booking states have no outgoing transitions', () => {
    for (const s of ['declined', 'cancelled', 'completed'] as const) expect(BOOKING_TRANSITIONS[s]).toEqual([]);
  });
  it('a request cannot jump straight to completed', () => expect(BOOKING_TRANSITIONS.requested).not.toContain('completed'));
  it('only accepted bookings can complete', () => expect(BOOKING_TRANSITIONS.accepted).toContain('completed'));
});
