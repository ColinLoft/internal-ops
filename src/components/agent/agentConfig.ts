import {
  Box, Building2, ClipboardList, Factory, FileText, FolderKanban, Image as ImageIcon, Landmark, Layers, Map, PenTool, Scale,
  Telescope, Users, type LucideIcon,
} from 'lucide-react';
import type { AgentMessage, AgentMode, AgentScope, Capabilities } from './agentTypes';

export type ScopeInfo = { id: AgentScope; label: string; detail: string; icon: LucideIcon; gate?: string };

/** What Agent can read for each "Working with" choice. Gated scopes mirror the app's own access checks. */
export const SCOPES: ScopeInfo[] = [
  { id: 'organization', label: 'Entire organization', detail: 'Your tasks, deadlines, approvals and events', icon: Building2 },
  { id: 'projects', label: 'Projects', detail: 'Engineering and program projects with their tasks', icon: FolderKanban },
  { id: 'engineering', label: 'Engineering', detail: 'Projects, engineering tasks, reviews and prototypes', icon: PenTool },
  { id: 'manufacturing', label: 'Manufacturing', detail: 'Production, work orders, inspections and purchasing', icon: Factory },
  { id: 'finance', label: 'Finance', detail: 'Finance records, reimbursements and documents', icon: Landmark, gate: 'finance' },
  { id: 'grants', label: 'Grants', detail: 'Open grants, reports and grant tasks', icon: ClipboardList },
  { id: 'crm', label: 'CRM', detail: 'Opportunities, companies and contacts', icon: Users, gate: 'customers' },
  { id: 'legal', label: 'Legal', detail: 'Deadlines, compliance, matters and documents', icon: Scale },
  { id: 'field', label: 'Field Operations', detail: 'Station deployments, alerts and field work', icon: Map, gate: 'wildfire' },
  { id: 'documents', label: 'Documents', detail: 'Engineering, legal, program and your own files', icon: FileText },
];

export const scopeInfo = (id: AgentScope) => SCOPES.find((scope) => scope.id === id) ?? SCOPES[0];

/** Scopes this person may choose; gated ones appear only once their access is known and granted. */
export const visibleScopes = (access: Record<string, number> | null) =>
  SCOPES.filter((scope) => !scope.gate || (access?.[scope.gate] ?? 0) >= 1);

export type ModeInfo = { id: AgentMode; label: string; icon: LucideIcon; placeholder: string; tip: string; needs?: keyof Capabilities };

export const MODES: ModeInfo[] = [
  { id: 'research', label: 'Deep research', icon: Telescope, needs: 'research', placeholder: 'What should Agent research on the web?', tip: 'Searches the public web, then writes a cited research brief' },
  { id: 'image', label: 'Image', icon: ImageIcon, needs: 'image', placeholder: 'Describe the image you want…', tip: 'Make an image from a description' },
  { id: 'model3d', label: '3D model', icon: Box, placeholder: 'Describe the part, with sizes if you know them…', tip: 'Build a 3D part you can rotate and download as STL' },
  { id: 'document', label: 'Document', icon: FileText, placeholder: 'Describe the document, sheet or deck…', tip: 'Write a document, spreadsheet or deck you can edit and export' },
];

/** A capability is offered only when the function reports it; an unknown answer is treated as unavailable. */
export const isAvailable = (needs: keyof Capabilities | undefined, capabilities: Capabilities | null) =>
  !needs || capabilities?.[needs] === true;

export type Suggestion = { area: string; title: string; detail: string; prompt: string; mode: AgentMode; scope: AgentScope; icon: LucideIcon; needs?: keyof Capabilities };

export const SUGGESTIONS: Suggestion[] = [
  { area: 'Organization', icon: Building2, title: 'What needs my attention?', detail: 'Overdue tasks, approaching deadlines, pending approvals and important updates.', scope: 'organization', mode: 'ask',
    prompt: 'What needs my attention? Cover overdue tasks, approaching deadlines, pending approvals and important updates, most urgent first.' },
  { area: 'Engineering', icon: PenTool, title: 'Review active engineering projects', detail: 'Progress, open tasks and pending design reviews from your records.', scope: 'engineering', mode: 'ask',
    prompt: 'Review our active engineering projects. For each one give the stage, progress, open tasks and any pending design reviews.' },
  { area: 'Documents', icon: FileText, title: 'Draft a new document', detail: 'Proposals, reports, policies and other organizational documents.', scope: 'organization', mode: 'document',
    prompt: 'Draft a progress report for our team based on recent activity.' },
  { area: 'Research', icon: Telescope, title: 'Research a technical problem', detail: 'Wildfire detection, sensors, robotics and other engineering topics.', scope: 'organization', mode: 'research', needs: 'research',
    prompt: 'Research the current state of early wildfire detection. Compare camera, gas sensor and satellite approaches for remote ridge-line stations.' },
];

export type CapabilityItem = { label: string; prompt: string; mode?: AgentMode; scope?: AgentScope; needs?: keyof Capabilities; attach?: true };
export type CapabilityGroup = { label: string; icon: LucideIcon; items: CapabilityItem[] };

export const CAPABILITIES: CapabilityGroup[] = [
  { label: 'Organization intelligence', icon: Building2, items: [
    { label: 'Summarize organizational activity', scope: 'organization', prompt: 'Summarize what is happening across the organization: open work, upcoming deadlines and anything waiting on approval.' },
    { label: 'Identify outstanding work', scope: 'organization', prompt: 'What work is outstanding for me, and what is overdue?' },
    { label: 'Find upcoming deadlines', scope: 'organization', prompt: 'List every deadline in the next 30 days, soonest first.' },
    { label: 'Analyze organizational records', scope: 'organization', prompt: 'Look through the records you can see and point out anything that looks at risk or stuck.' },
  ] },
  { label: 'Engineering', icon: PenTool, items: [
    { label: 'Review engineering projects', scope: 'engineering', prompt: 'Review our active engineering projects: stage, progress, open tasks and pending design reviews.' },
    { label: 'Analyze technical documentation', attach: true, prompt: 'Analyze the attached technical document. Summarize it, then list risks and open questions.' },
    { label: 'Research components and technologies', mode: 'research', needs: 'research', prompt: 'Research and compare components for ' },
    { label: 'Assist with product development', scope: 'engineering', prompt: 'Help me plan the next development steps for ' },
  ] },
  { label: 'Documents', icon: FileText, items: [
    { label: 'Draft reports', mode: 'document', scope: 'organization', prompt: 'Draft a progress report based on our recent activity.' },
    { label: 'Create proposals', mode: 'document', prompt: 'Draft a proposal for ' },
    { label: 'Generate professional documents', mode: 'document', prompt: 'Create a ' },
    { label: 'Summarize uploaded files', attach: true, prompt: 'Summarize the attached file and pull out the key decisions and numbers.' },
  ] },
  { label: 'Research', icon: Telescope, items: [
    { label: 'Conduct research', mode: 'research', needs: 'research', prompt: 'Research ' },
    { label: 'Compare technologies', mode: 'research', needs: 'research', prompt: 'Compare these technologies for our use: ' },
    { label: 'Analyze information', mode: 'research', needs: 'research', prompt: 'Find and analyze current information on ' },
    { label: 'Produce a structured research brief', mode: 'research', needs: 'research', prompt: 'Write a structured research brief on ' },
  ] },
  { label: 'Creative tools', icon: Layers, items: [
    { label: 'Generate images', mode: 'image', needs: 'image', prompt: 'An image of ' },
    { label: 'Create visual concepts', mode: 'image', needs: 'image', prompt: 'A visual concept for ' },
    { label: 'Generate 3D models', mode: 'model3d', prompt: 'A 3D model of ' },
    { label: 'Assist with technical illustrations', mode: 'image', needs: 'image', prompt: 'A clean technical illustration of ' },
  ] },
];

/** Only what this deployment can actually do. Empty groups are dropped. */
export const availableCapabilities = (capabilities: Capabilities | null) => CAPABILITIES
  .map((group) => ({ ...group, items: group.items.filter((item) => isAvailable(item.needs, capabilities)) }))
  .filter((group) => group.items.length);

/** The scope of the latest message the person sent in a conversation, if it recorded one. */
export const lastScope = (messages: AgentMessage[]): AgentScope | null => {
  for (let index = messages.length - 1; index >= 0; index--) {
    const block = messages[index].role === 'user' ? messages[index].blocks.find((item) => item.type === 'context') : undefined;
    if (block?.type === 'context') return block.scope;
  }
  return null;
};

export type ReadSummary = { label: string; denied: boolean; records: number; sections: { label: string; count: number | null }[]; web: number };

/** A factual line about what an answer was based on. */
export const readStatus = (read: ReadSummary | null | undefined) => {
  if (!read) return null;
  const parts: string[] = [];
  if (read.denied) parts.push(`No access to ${read.label}`);
  else parts.push(`${read.records} ${read.label === 'Entire organization' ? 'organization' : read.label} record${read.records === 1 ? '' : 's'} reviewed`);
  const failed = read.sections.filter((section) => section.count === null).length;
  if (failed) parts.push(`${failed} source${failed === 1 ? '' : 's'} unavailable`);
  if (read.web) parts.push(`${read.web} web source${read.web === 1 ? '' : 's'} read`);
  return parts.join(' · ');
};

