import { createContext, useContext } from 'react';
import type { User } from '../../types';
import type { CrmActivity, CrmContract, CrmOpportunity, CrmOrganization, CrmPerson, CrmStakeholder } from './crmModel';
import type { GrantOption } from './CrmForms';

export type SupportItem = { id: string; subject: string; status: string; at: string | null; contact_id: string | null };
export type GrantRecord = GrantOption & { stage: string | null; funder_org_id: string | null };
export type CrmData = {
  orgs: CrmOrganization[]; contacts: CrmPerson[]; opportunities: CrmOpportunity[]; stakeholders: CrmStakeholder[];
  activity: CrmActivity[]; contracts: CrmContract[]; support: SupportItem[] | null; grants: GrantRecord[] | null;
};
export type ActivityLink = { organization_id?: string | null; contact_id?: string | null; opportunity_id?: string | null };
export type DialogState =
  | { kind: 'contact'; record?: CrmPerson; defaults?: Record<string, string> }
  | { kind: 'company'; record?: CrmOrganization }
  | { kind: 'opportunity'; record?: CrmOpportunity; convertFrom?: CrmPerson; defaults?: Record<string, string> }
  | { kind: 'activity'; link: ActivityLink; subject: string }
  | { kind: 'stakeholder'; opportunity: CrmOpportunity }
  | { kind: 'contract'; opportunity: CrmOpportunity };

export type CrmApi = {
  data: CrmData; users: User[]; canEdit: boolean; canManage: boolean; currentUserId: string;
  open: (dialog: DialogState) => void;
  showContact: (id: string | null) => void;
  showCompany: (id: string | null) => void;
  moveStage: (opportunity: CrmOpportunity, stage: string) => Promise<void>;
  toggleFollowUp: (item: CrmActivity) => Promise<void>;
  removeStakeholder: (row: CrmStakeholder) => Promise<void>;
  unlinkContract: (contract: CrmContract) => Promise<void>;
  removeRecord: (kind: 'contact' | 'company' | 'opportunity', row: { id: string; name: string }) => Promise<void>;
  userName: (id: string | null | undefined) => string;
};

export const CrmContext = createContext<CrmApi | null>(null);
export const useCrm = () => {
  const value = useContext(CrmContext);
  if (!value) throw new Error('useCrm must be used inside the CRM workspace.');
  return value;
};
