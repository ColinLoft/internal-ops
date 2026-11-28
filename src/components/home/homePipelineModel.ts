export type PipelineGrant = {
  id: string;
  name: string;
  funder_name: string | null;
  stage: string;
  amount_awarded: number | null;
  grant_type: string;
  in_kind_awarded: string | null;
  in_kind_requested: string | null;
  next_follow_up_at: string | null;
  next_action: string | null;
};

export type CompanyFollowUp = {
  id: string;
  organization_id: string;
  organization_name: string;
  subject: string;
  follow_up_at: string;
};

export type PipelineFollowUp = {
  id: string;
  kind: 'grant' | 'company';
  title: string;
  action: string;
  date: string;
  path: string;
};

export type ComplianceDeadline = {
  id: string;
  title: string;
  deadline_type: string;
  due_date: string;
  status: 'open' | 'completed';
};

export const complianceDeadlineWindows = (deadlines: ComplianceDeadline[], today: string, weekEnd: string) => ({
  overdue: deadlines.filter((deadline) => deadline.status === 'open' && deadline.due_date < today),
  upcoming: deadlines.filter((deadline) => deadline.status === 'open' && deadline.due_date >= today && deadline.due_date <= weekEnd),
});

const AWARDED_STAGES = new Set(['awarded', 'active', 'reporting']);
const CLOSED_STAGES = new Set(['declined', 'closed']);
const dateOnly = (value: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value.slice(0, 10)
    : `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
};

const followUpsBetween = (
  grants: PipelineGrant[],
  companies: CompanyFollowUp[],
  start: string,
  end: string,
): PipelineFollowUp[] => [
  ...grants
    .filter((grant) => grant.next_follow_up_at && dateOnly(grant.next_follow_up_at) >= start && dateOnly(grant.next_follow_up_at) <= end && !CLOSED_STAGES.has(grant.stage))
    .map((grant) => ({
      id: grant.id,
      kind: 'grant' as const,
      title: grant.funder_name || grant.name,
      action: grant.next_action || 'Follow up on this pipeline record',
      date: dateOnly(grant.next_follow_up_at!),
      path: `/company/grants/${grant.id}`,
    })),
  ...companies
    .filter((company) => dateOnly(company.follow_up_at) >= start && dateOnly(company.follow_up_at) <= end)
    .map((company) => ({
      id: company.id,
      kind: 'company' as const,
      title: company.organization_name,
      action: company.subject,
      date: dateOnly(company.follow_up_at),
      path: `/customers/organizations?company=${encodeURIComponent(company.organization_id)}`,
    })),
].sort((a, b) => a.date.localeCompare(b.date));

export const pipelineFollowUps = (grants: PipelineGrant[], companies: CompanyFollowUp[], today: string) =>
  followUpsBetween(grants, companies, '0000-01-01', today).filter((followUp) => followUp.date < today);

export const upcomingPipelineFollowUps = (grants: PipelineGrant[], companies: CompanyFollowUp[], today: string, weekEnd: string) =>
  followUpsBetween(grants, companies, today, weekEnd);

export const pipelineHomeStats = (
  grants: PipelineGrant[],
  companies: CompanyFollowUp[],
  today: string,
  weekEnd: string,
) => {
  const awarded = grants.filter((grant) => AWARDED_STAGES.has(grant.stage));
  const followUps = [
    ...grants.filter((grant) => grant.next_follow_up_at && !CLOSED_STAGES.has(grant.stage)).map((grant) => dateOnly(grant.next_follow_up_at!)),
    ...companies.map((company) => dateOnly(company.follow_up_at)),
  ];
  return {
    active: grants.filter((grant) => !CLOSED_STAGES.has(grant.stage)).length,
    awardedCash: awarded.filter((grant) => grant.grant_type !== 'product').reduce((total, grant) => total + Number(grant.amount_awarded || 0), 0),
    awardedInKind: awarded.filter((grant) => grant.grant_type !== 'money' && Boolean(grant.in_kind_awarded || grant.in_kind_requested)).length,
    dueThisWeek: followUps.filter((date) => date >= today && date <= weekEnd).length,
  };
};
