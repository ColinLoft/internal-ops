export type Cell = string | number;

export type TextBlock = { type: 'text'; markdown: string };
export type CalloutBlock = { type: 'callout'; tone: 'info' | 'warning' | 'success'; title?: string; markdown: string };
export type TableBlock = { type: 'table'; title?: string; columns: string[]; rows: Cell[][] };
export type ChartBlock = { type: 'chart'; kind: 'bar' | 'line'; title?: string; unit?: string; labels: string[]; series: { name: string; values: (number | null)[] }[] };
export type Question = { id: string; label: string; options: string[]; multi: boolean; allowOther: boolean };
export type QuestionsBlock = { type: 'questions'; intro?: string; questions: Question[]; answered?: Record<string, string[]> };
export type PlanBlock = { type: 'plan'; title?: string; steps: { title: string; detail?: string }[] };
export type DocBlock = { type: 'document'; format: 'doc'; title: string; summary?: string; markdown: string };
export type SheetBlock = { type: 'document'; format: 'sheet'; title: string; summary?: string; columns: string[]; rows: Cell[][] };
export type DeckBlock = { type: 'document'; format: 'deck'; title: string; summary?: string; slides: { title: string; bullets: string[]; notes?: string }[] };
export type DocumentBlock = DocBlock | SheetBlock | DeckBlock;
export type ModelPart = { name?: string; shape: 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus'; size: number[]; position: number[]; rotation: number[]; color?: string };
export type ModelBlock = { type: 'model3d'; title: string; units: 'mm' | 'in'; summary?: string; parts: ModelPart[] };
export type ImageRequestBlock = { type: 'image_request'; prompt: string; size: string; caption?: string };
export type ImageBlock = { type: 'image'; path: string; prompt: string; caption?: string; size?: string };
export type ImageErrorBlock = { type: 'image_error'; prompt: string; error: string; size?: string };
export type DraftBlock = { type: 'draft'; kind: 'email' | 'task' | 'message' | 'note'; title?: string; to?: string; body: string; created?: { id: string; at: string } };
export type AgentSource = { ref: string; type: 'record' | 'web'; kind: string; title: string; href: string | null };
/** Records and web pages the answer cited; shown under the reply and linked from inline [R1] / [W1] markers. */
export type SourcesBlock = { type: 'sources'; items: AgentSource[] };
/** Stored on the person's own message: what Agent was working with when it was sent. */
export type ContextBlock = { type: 'context'; scope: AgentScope; mode?: AgentMode };

export type AgentBlock = TextBlock | CalloutBlock | TableBlock | ChartBlock | QuestionsBlock | PlanBlock | DocumentBlock
  | ModelBlock | ImageRequestBlock | ImageBlock | ImageErrorBlock | DraftBlock | SourcesBlock | ContextBlock;

export type AgentAttachment = { name: string; kind: 'image' | 'text'; size: number; dataUrl?: string; text?: string };

export type AgentMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  blocks: AgentBlock[];
  followups: string[];
  attachments: AgentAttachment[];
  status?: string | null;
  source: 'text' | 'voice';
  created_at: string;
  pending?: boolean;
};

export type AgentConversation = { id: string; title: string; pinned: boolean; archived_at?: string | null; created_at: string; updated_at: string };

export type AgentMode = 'ask' | 'research' | 'image' | 'model3d' | 'document';

export type AgentScope = 'organization' | 'projects' | 'engineering' | 'manufacturing' | 'finance' | 'grants' | 'crm' | 'legal' | 'field' | 'documents';

export type Artifact =
  | { kind: 'document'; block: DocumentBlock; key: string }
  | { kind: 'model3d'; block: ModelBlock; key: string }
  | { kind: 'image'; block: ImageBlock; url: string; key: string };

/** research and contexts are reported by the current agent function; an older deployment omits them. */
export type Capabilities = { chat: boolean; image: boolean; voice: boolean; research?: boolean; contexts?: boolean };

/** Plain text of a reply, for copying, the model's memory and search. */
export function blocksToText(blocks: AgentBlock[]): string {
  return blocks.map((block) => {
    switch (block.type) {
      case 'text': return block.markdown;
      case 'callout': return [block.title, block.markdown].filter(Boolean).join('\n');
      case 'table': return [block.title, block.columns.join(' | '), ...block.rows.map((row) => row.join(' | '))].filter(Boolean).join('\n');
      case 'chart': return `${block.title || 'Chart'}: ${block.series.map((s) => `${s.name} ${s.values.join(', ')}`).join('; ')}`;
      case 'questions': return [block.intro, ...block.questions.map((q) => `- ${q.label} (${q.options.join(' / ')})`)].filter(Boolean).join('\n');
      case 'plan': return [block.title, ...block.steps.map((step, index) => `${index + 1}. ${step.title}${step.detail ? ` - ${step.detail}` : ''}`)].filter(Boolean).join('\n');
      case 'document':
        if (block.format === 'doc') return `[Document: ${block.title}]\n${block.markdown}`;
        if (block.format === 'sheet') return `[Spreadsheet: ${block.title}] ${block.columns.join(', ')} (${block.rows.length} rows)`;
        return `[Presentation: ${block.title}] ${block.slides.map((slide) => slide.title).join('; ')}`;
      case 'model3d': return `[3D model: ${block.title}, ${block.parts.length} parts in ${block.units}]`;
      case 'image': return `[Image: ${block.caption || block.prompt}]`;
      case 'image_request': return `[Image: ${block.caption || block.prompt}]`;
      case 'image_error': return `[Image could not be made: ${block.prompt}]`;
      case 'draft': return `[Draft ${block.kind}${block.title ? `: ${block.title}` : ''}]\n${block.body}`;
      case 'sources': return '';
      case 'context': return '';
      default: return '';
    }
  }).filter(Boolean).join('\n\n');
}
