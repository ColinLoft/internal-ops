export const BRAND_GROUPS = [
  ['Overview', [['', 'Dashboard']]],
  ['Publishing', [['accounts','Accounts'],['publishing','Publishing'],['calendar','Calendar'],['inbox','Inbox']]],
  ['Marketing', [['campaigns','Campaigns'],['content','Content Manager'],['media','Media Library'],['identity','Brand Center']]],
  ['Audience', [['analytics','Analytics'],['reports','Reports'],['contacts','Contacts & Audience']]],
  ['Settings', [['integrations','Integrations'],['preferences','Preferences']]],
] as const;
export const BRAND_PAGES = BRAND_GROUPS.flatMap(([,pages]) => [...pages]);
export const brandHref = (section = '',id = '') => `/brand${section ? `/${section}` : ''}${id ? `/${encodeURIComponent(id)}` : ''}`;
export const PLATFORM = { x:'X',youtube:'YouTube',linkedin:'LinkedIn',instagram:'Instagram' } as const;
export type Platform = keyof typeof PLATFORM;
export const platforms = Object.keys(PLATFORM) as Platform[];
export type Account = { id:string; provider:Platform; name:string; handle:string|null; status:'connected'|'expired'|'disconnected'; expires_at:string|null; updated_at?:string };
export type Variant = { caption?:string; title?:string; privacy?:string; madeForKids?:boolean };
export type Post = { id:string; title:string; caption:string; topic:string|null; state:'idea'|'draft'|'archived';
  campaign_id:string|null; media_id:string|null; targets:Record<string,Variant>; planned_date:string|null; created_at:string };
export type Delivery = { id:string; post_id:string; account_id:string; scheduled_at:string; approved_at?:string; completed_at:string|null; title?:string; media_id?:string|null;
  status:'queued'|'sending'|'published'|'failed'|'uncertain'|'cancelled'; external_url:string|null; failure:string|null; result:{ privacy?:string|null }|null };
export type Campaign = { id:string; name:string; objective:string|null; description:string|null; starts_on:string|null; ends_on:string|null; notes:string|null; status:string; created_at?:string };
export type Media = { id:string; name:string; folder:string|null; tags:string|null; description:string|null; mime:string; bytes:number; storage_path:string; campaign_id:string|null };
export type Thread = { id:string; account_id:string; delivery_id:string|null; author:string|null; body:string; occurred_at:string;
  status:'unread'|'open'|'resolved'; assigned_to:string|null; replied_at:string|null; reply_pending_at:string|null; can_reply:boolean };
export type Metric = { id:number; account_id:string; delivery_id:string|null; observed_at:string; values:Record<string,number> };
export type Reference = { id:string; kind:string; title:string; body:string|null; media_id:string|null };
export type Configuration = { providers:Record<Platform,boolean>; scheduling:boolean; publicYouTube:boolean };
export const platformHelp = {
  x:'Text and links. Attachments are not sent to X from Brand.',
  youtube:'One MP4 video, title, description, privacy, and an audience setting.',
  linkedin:'Company-page text and links. Attachments are not sent to LinkedIn from Brand.',
  instagram:'One JPEG feed image and caption. Use hashtags in the caption.',
} as const;
export function day(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
export const formatTime = (value:string) => new Date(value).toLocaleString(undefined,{ dateStyle:'medium',timeStyle:'short' });
export const readable = (status:string) => status.replace(/_/g,' ').replace(/^\w/,character=>character.toUpperCase());
export function postStatus(post: Post,deliveries: Delivery[]) {
  const states=deliveries.filter(delivery=>delivery.post_id===post.id && delivery.status!=='cancelled').map(delivery=>delivery.status);
  if (!states.length) return readable(post.state);
  if (states.includes('uncertain')) return 'Needs verification';
  if (states.includes('sending')) return 'Sending';
  if (states.includes('queued')) return 'Scheduled';
  if (states.every(state=>state==='published')) return 'Published';
  if (states.includes('published')) return 'Partially published';
  return 'Failed';
}
export function calendarDays(anchor: Date,mode:'month'|'week'|'list') {
  const first=new Date(anchor.getFullYear(),anchor.getMonth(),mode==='month' ? 1 : anchor.getDate(),12);
  if (mode!=='list') first.setDate(first.getDate()-((first.getDay()+6)%7));
  return Array.from({ length:mode==='month' ? 42 : mode==='week' ? 7 : 30 },(_,index)=>{
    const date=new Date(first); date.setDate(first.getDate()+index); return date;
  });
}
export function latestMetrics(metrics:Metric[],delivery:boolean) {
  const result=new Map<string,Metric>();
  for (const row of metrics) {
    const id=delivery ? row.delivery_id : row.delivery_id===null ? row.account_id : null;
    if (id && (!result.has(id) || result.get(id)!.observed_at<row.observed_at)) result.set(id,row);
  }
  return result;
}
export function csv(rows:(string|number|null)[][]) {
  return rows.map(row=>row.map(cell=>{
    const raw=cell===null ? '' : String(cell);
    return `"${(typeof cell==='string' && /^[\s]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw).replace(/"/g,'""')}"`;
  }).join(',')).join('\r\n');
}
