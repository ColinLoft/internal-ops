import { grantView, type Grant } from './grantShared';

export type GrantGap = 'cash' | 'in_kind' | 'next_action' | 'next_date';
export const GAP_LABELS: Record<GrantGap, string> = { cash: 'cash amount', in_kind: 'in-kind', next_action: 'next action', next_date: 'next date' };

const finished = (stage: string) => ['declined', 'closed', 'closed_out'].includes(stage);

/** What a grant is missing for Home and the pipeline to say anything useful about it. */
export const grantGaps = (grant: Grant): GrantGap[] => {
  if (finished(grant.stage)) return [];
  const awarded = grantView(grant.stage) === 'awarded';
  const gaps: GrantGap[] = [];
  if (grant.grant_type !== 'product' && (awarded ? grant.amount_awarded : grant.amount_requested) == null) gaps.push('cash');
  if (grant.grant_type !== 'money' && !(awarded ? grant.in_kind_awarded : grant.in_kind_requested)?.trim()) gaps.push('in_kind');
  if (!grant.next_action?.trim()) gaps.push('next_action');
  if (!grant.next_follow_up_at) gaps.push('next_date');
  return gaps;
};

/** Grants with gaps, most-missing first, then by name. */
export const grantsWithGaps = (grants: Grant[]) => grants
  .map((grant) => ({ grant, gaps: grantGaps(grant) }))
  .filter((row) => row.gaps.length > 0)
  .sort((a, b) => b.gaps.length - a.gaps.length || a.grant.name.localeCompare(b.grant.name));
