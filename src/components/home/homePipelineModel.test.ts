import { describe, expect, it } from 'vitest';
import { complianceDeadlineWindows, pipelineFollowUps, pipelineHomeStats, upcomingPipelineFollowUps, type CompanyFollowUp, type PipelineGrant } from './homePipelineModel';

const grant = (changes: Partial<PipelineGrant> = {}): PipelineGrant => ({
  id: 'grant-1',
  name: 'Grant application',
  funder_name: 'Foundation',
  stage: 'applied',
  amount_awarded: null,
  grant_type: 'money',
  in_kind_awarded: null,
  in_kind_requested: null,
  next_follow_up_at: null,
  next_action: null,
  ...changes,
});
const company: CompanyFollowUp = {
  id: 'interaction-1',
  organization_id: 'company-1',
  organization_name: 'Supply Co',
  subject: 'Confirm material delivery',
  follow_up_at: '2026-11-26T12:00:00Z',
};

describe('pipeline home model', () => {
  it('separates overdue and next-week compliance deadlines and excludes completed items', () => {
    const windows = complianceDeadlineWindows([
      { id: 'late', title: 'Insurance renewal', deadline_type: 'renewal', due_date: '2026-11-26', status: 'open' },
      { id: 'today', title: 'Sponsor report', deadline_type: 'sponsor_report', due_date: '2026-11-27', status: 'open' },
      { id: 'week', title: 'Event filing', deadline_type: 'event', due_date: '2026-12-04', status: 'open' },
      { id: 'done', title: 'Completed filing', deadline_type: 'event', due_date: '2026-11-26', status: 'completed' },
      { id: 'later', title: 'Later report', deadline_type: 'sponsor_report', due_date: '2026-12-05', status: 'open' },
    ], '2026-11-27', '2026-12-04');

    expect(windows.overdue.map((item) => item.id)).toEqual(['late']);
    expect(windows.upcoming.map((item) => item.id)).toEqual(['today', 'week']);
  });

  it('surfaces overdue grant and company follow-ups while excluding closed records', () => {
    expect(pipelineFollowUps([
      grant({ next_follow_up_at: '2026-11-25', next_action: 'Send the budget' }),
      grant({ id: 'closed', stage: 'declined', next_follow_up_at: '2026-11-25' }),
    ], [company], '2026-11-27')).toEqual([
      { id: 'grant-1', kind: 'grant', title: 'Foundation', action: 'Send the budget', date: '2026-11-25', path: '/company/grants/grant-1' },
      { id: 'interaction-1', kind: 'company', title: 'Supply Co', action: 'Confirm material delivery', date: '2026-11-26', path: '/customers/organizations?company=company-1' },
    ]);
  });

  it('calculates the four pipeline metrics and counts follow-ups due this week', () => {
    expect(pipelineHomeStats([
      grant({ stage: 'awarded', amount_awarded: 12000 }),
      grant({ id: 'in-kind', stage: 'active', grant_type: 'product', in_kind_awarded: 'Airframes', next_follow_up_at: '2026-11-30' }),
      grant({ id: 'product-valued', stage: 'awarded', grant_type: 'product', amount_awarded: 5000 }),
      grant({ id: 'declined', stage: 'declined', next_follow_up_at: '2026-11-28' }),
    ], [{ ...company, follow_up_at: '2026-11-29T12:00:00Z' }], '2026-11-27', '2026-12-04')).toEqual({
      active: 3,
      awardedCash: 12000,
      awardedInKind: 1,
      dueThisWeek: 2,
    });
  });

  it('lists only follow-ups from today through the end of the week as upcoming deadlines', () => {
    expect(upcomingPipelineFollowUps([
      grant({ next_follow_up_at: '2026-11-26' }),
      grant({ id: 'today', next_follow_up_at: '2026-11-27' }),
      grant({ id: 'later', next_follow_up_at: '2026-12-04' }),
      grant({ id: 'closed', stage: 'declined', next_follow_up_at: '2026-11-28' }),
    ], [{ ...company, follow_up_at: '2026-11-28T12:00:00Z' }], '2026-11-27', '2026-12-04').map((item) => item.id)).toEqual([
      'today', 'interaction-1', 'later',
    ]);
  });
});
