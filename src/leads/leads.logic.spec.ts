import { LEAD_TRANSITIONS } from './leads.service';

describe('lead CRM transitions', () => {
  it('a new enquiry cannot jump to viewing_arranged or outcome', () => {
    expect(LEAD_TRANSITIONS.new_enquiry).not.toContain('viewing_arranged');
    expect(LEAD_TRANSITIONS.new_enquiry).not.toContain('outcome_recorded');
  });
  it('closed leads cannot be reopened', () => expect(LEAD_TRANSITIONS.closed).toEqual([]));
  it('follows the pipeline order', () => {
    expect(LEAD_TRANSITIONS.new_enquiry).toContain('contacted');
    expect(LEAD_TRANSITIONS.contacted).toContain('viewing_arranged');
    expect(LEAD_TRANSITIONS.viewing_arranged).toContain('outcome_recorded');
    expect(LEAD_TRANSITIONS.outcome_recorded).toContain('closed');
  });
});
