import { supabase } from './supabase';
import { recordTypes, searchRecords, type RecordHit } from './useRecordSearch';

export type SearchPlan = { terms: string[]; types: string[]; summary: string; source: 'ai' | 'keywords' };

const STOPWORDS = new Set(('a about all an and any are as at be by can do does find for from get give have i in is it list me my need of on or our show some that the their them there these this to up us want was we what when where which who with you all every please related recent open').split(' '));

const TYPE_WORDS: Record<string, string> = {
  grant: 'Grant', grants: 'Grant', funding: 'Grant', funder: 'Grant', funders: 'Grant',
  task: 'Task', tasks: 'Task', todo: 'Task', todos: 'Task',
  project: 'Project', projects: 'Project',
  ticket: 'Support ticket', tickets: 'Support ticket', bug: 'Support ticket', bugs: 'Support ticket',
  company: 'Company', companies: 'Company', organization: 'Company', organizations: 'Company', sponsor: 'Company', sponsors: 'Company',
  contact: 'Contact', contacts: 'Contact', person: 'Contact', people: 'Contact',
  part: 'Part', parts: 'Part', inventory: 'Part',
  product: 'Catalog product', products: 'Catalog product',
  prospect: 'Wildfire prospect', prospects: 'Wildfire prospect',
  conversation: 'Conversation', conversations: 'Conversation',
  post: 'Marketing post', posts: 'Marketing post',
  system: 'System', systems: 'System',
};

/** Plain keyword plan, used when the AI planner is unavailable. */
export function keywordPlan(prompt: string): SearchPlan {
  const words = prompt.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean);
  const types = [...new Set(words.map((word) => TYPE_WORDS[word]).filter(Boolean))];
  const terms = [...new Set(words.filter((word) => word.length > 1 && !STOPWORDS.has(word) && !TYPE_WORDS[word]))].slice(0, 4);
  return { terms, types, summary: '', source: 'keywords' };
}

export async function planSearch(prompt: string): Promise<SearchPlan> {
  try {
    const { data, error } = await supabase.functions.invoke('workspace-ai', { body: { mode: 'search', prompt } });
    const search = (data as { search?: { terms?: unknown; types?: unknown; summary?: unknown } } | null)?.search;
    if (error || !search) throw new Error('planner unavailable');
    const terms = Array.isArray(search.terms) ? search.terms.filter((term): term is string => typeof term === 'string' && term.trim().length > 1) : [];
    const types = Array.isArray(search.types) ? search.types.filter((type): type is string => typeof type === 'string' && recordTypes.includes(type)) : [];
    if (!terms.length && !types.length) throw new Error('empty plan');
    return { terms, types, summary: typeof search.summary === 'string' ? search.summary : '', source: 'ai' };
  } catch {
    return keywordPlan(prompt);
  }
}

/** Runs each planned term, merges the hits and ranks records matched by more terms first. */
export async function runSmartSearch(prompt: string): Promise<{ plan: SearchPlan; hits: RecordHit[] }> {
  const plan = await planSearch(prompt);
  const terms = plan.terms.length ? plan.terms : [];
  if (!terms.length) return { plan, hits: [] };
  const batches = await Promise.all(terms.map((term) => searchRecords(term, { types: plan.types, limit: 6 })));
  const scored = new Map<string, { hit: RecordHit; score: number }>();
  batches.flat().forEach((hit) => {
    const existing = scored.get(hit.id);
    scored.set(hit.id, { hit, score: (existing?.score ?? 0) + 1 });
  });
  const hits = [...scored.values()].sort((a, b) => b.score - a.score).map((entry) => entry.hit).slice(0, 20);
  return { plan, hits };
}
