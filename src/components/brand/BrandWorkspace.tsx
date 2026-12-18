import { useEffect, useState } from 'react';
import {
  AtSign, CalendarDays, ChartColumn, Contact, FileChartColumn, FileText, Images, Inbox as InboxIcon, LayoutDashboard, Megaphone, Palette, Plug, Plus,
  RefreshCw, Send, SlidersHorizontal, Sparkles, type LucideIcon,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { Accounts, Inbox, Preferences } from './BrandSocial';
import { BrandContacts, Campaigns, Library, ReferenceLibrary } from './BrandLibrary';
import { BrandCalendar, Composer, Posts } from './BrandPublishing';
import { BrandLink, brandCall, useBrandList } from './brandData';
import { BRAND_GROUPS, BRAND_PAGES, brandHref,
  type Account, type Campaign, type Configuration, type Delivery, type Media, type Metric, type Post, type Reference, type Thread } from './brandModel';

const NAV_ICON: Record<string, LucideIcon> = {
  '':LayoutDashboard, accounts:AtSign, publishing:Send, calendar:CalendarDays, inbox:InboxIcon, campaigns:Megaphone, content:FileText, media:Images,
  identity:Palette, analytics:ChartColumn, reports:FileChartColumn, contacts:Contact, integrations:Plug, preferences:SlidersHorizontal,
};
import { BrandInsights } from './BrandInsights';
import { BrandDashboard } from './BrandDashboard';
import './brand.css';

export default function BrandWorkspace({ routePath }: { routePath:string }) {
  const [access,setAccess]=useState<boolean>();
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    void supabase.rpc('brand_staff').then(({ data,error })=>{
      if (!active) return;
      if (error) setError(`Brand access could not be verified: ${error.message}`);
      else setAccess(data===true);
    });
    return ()=>{ active=false; };
  },[]);
  if (access) return <Workspace routePath={routePath} />;
  return <main className="brand-workspace"><div className="br-main"><h1>Brand</h1>
    {error ? <p className="br-error" role="alert">{error}</p> : access===false
      ? <p>Brand is available to active Flown staff.</p> : <p role="status">Checking Brand access…</p>}
  </div></main>;
}

function Workspace({ routePath }: { routePath:string }) {
  const { currentUser,users }=useWorkspace();
  const [, ,section='',id='',extra]=routePath.replace(/\/+$/,'').split('/');
  const [revision,setRevision]=useState(0);
  const reload=()=>setRevision(value=>value+1);
  const [configuration,setConfiguration]=useState<Configuration>();
  const [configError,setConfigError]=useState('');
  const [query,setQuery]=useState(location.search);
  useEffect(()=>{
    const refresh=()=>setQuery(location.search);
    refresh();
    window.addEventListener('popstate',refresh);
    return ()=>window.removeEventListener('popstate',refresh);
  },[routePath]);
  useEffect(()=>{
    let active=true;
    void brandCall<Configuration>({ action:'status' }).then(data=>{
      if (active) { setConfiguration(data);setConfigError(''); }
    },failure=>{
      if (active) { setConfiguration(undefined);setConfigError(failure instanceof Error ? failure.message : 'Integration status is unavailable.'); }
    });
    return ()=>{ active=false; };
  },[revision]);
  const params=new URLSearchParams(query);
  const accounts=useBrandList<Account>('brand_accounts','updated_at',revision);
  const campaigns=useBrandList<Campaign>('brand_campaigns','created_at',revision);
  const posts=useBrandList<Post>('brand_posts','created_at',revision);
  const deliveries=useBrandList<Delivery>('brand_deliveries','scheduled_at',revision,'*',1000);
  const media=useBrandList<Media>('brand_media','created_at',revision);
  const metrics=useBrandList<Metric>('brand_metrics','observed_at',revision,'*',1000);
  const inbox=useBrandList<Thread>('brand_threads','occurred_at',revision);
  const references=useBrandList<Reference>('brand_reference','created_at',revision);
  const people=users.filter(person=>person.accountStatus==='active' && person.systemRole!=='guest');
  const page=BRAND_PAGES.find(([key])=>key===section);
  const title=page?.[1] ?? 'Page not found';
  const post=posts.rows.find(row=>row.id===id);
  const duplicate=posts.rows.find(row=>row.id===params.get('copy'));
  // Analytics and Reports stay reachable by address but leave the menu until a platform has synced metrics.
  const noMetrics=!metrics.loading && !metrics.error && !metrics.rows.length;
  const hidden=(key:string)=>noMetrics && (key==='analytics' || key==='reports') && key!==section;
  const unread=inbox.rows.filter(row=>row.status==='unread').length;
  const nav=<>{BRAND_GROUPS.map(([group,pages])=><div key={group} className="br-nav-group"><span>{group}</span>
    {pages.filter(([key])=>!hidden(key)).map(([key,label])=>{
      const Icon=NAV_ICON[key];
      return <div key={key} className={key===section ? 'br-selected' : undefined}><BrandLink href={brandHref(key)}>
        <Icon aria-hidden /><span>{label}</span>{key==='inbox' && unread>0 && <b className="br-nav-count" aria-label={`${unread} unread`}>{unread}</b>}
      </BrandLink></div>;
    })}
  </div>)}</>;
  function content() {
    if (!page || extra || (id && section!=='publishing')) return <p>No Brand page exists at this address.</p>;
    if (!section) return <BrandDashboard accounts={accounts} campaigns={campaigns} posts={posts} deliveries={deliveries} media={media} metrics={metrics}
      configuration={configuration} configError={configError} admin={currentUser.systemRole==='admin'} />;
    if (section==='accounts' || section==='integrations') return <Accounts accounts={accounts} configuration={configuration}
      configError={configError} admin={currentUser.systemRole==='admin'} integrations={section==='integrations'} reload={reload} />;
    if (section==='preferences') return <Preferences user={currentUser.id} />;
    if (section==='calendar') return <BrandCalendar posts={posts.rows} deliveries={deliveries.rows} accounts={accounts.rows} />;
    if (section==='inbox') return <Inbox threads={inbox} accounts={accounts.rows} deliveries={deliveries.rows} people={people} user={currentUser.id} reload={reload} />;
    if (section==='campaigns') return <Campaigns campaigns={campaigns} posts={posts.rows} media={media.rows} deliveries={deliveries.rows} reload={reload} />;
    if (section==='media') return <Library media={media} campaigns={campaigns.rows} userId={currentUser.id} reload={reload} />;
    if (section==='identity') return <ReferenceLibrary records={references} media={media.rows} reload={reload} />;
    if (section==='contacts') return <Contacts revision={revision} />;
    if (section==='analytics' || section==='reports') return <BrandInsights key={`${section}:${query}`} accounts={accounts.rows}
      campaigns={campaigns.rows} metrics={metrics} deliveries={deliveries.rows} posts={posts.rows} initialCampaign={params.get('campaign') ?? ''} report={section==='reports'} />;
    if (section==='publishing' && id) {
      if ([posts,accounts,campaigns,media,deliveries].some(list=>list.loading)) return <p role="status">Loading composer…</p>;
      if ([posts,accounts,campaigns,media,deliveries].some(list=>list.error)) return <p>Composer data is unavailable.</p>;
      if ((id!=='new' && !post) || (params.has('copy') && !duplicate)) return <p>That post was not found in the loaded history.</p>;
      return <Composer key={`${id}:${query}`} post={post} duplicate={duplicate} initialDate={params.get('date') ?? ''}
        accounts={accounts.rows} campaigns={campaigns.rows} media={media.rows} deliveries={deliveries.rows} configuration={configuration}
        writing={references.rows.filter(row=>['caption','hashtag'].includes(row.kind) && row.body?.trim())} userId={currentUser.id} reload={reload} />;
    }
    return <><Posts posts={posts} deliveries={deliveries.rows} accounts={accounts.rows} content={section==='content'} />
      {section==='content' && <ReferenceLibrary records={references} media={media.rows} content reload={reload} />}</>;
  }
  const dataErrors=[...new Set([accounts,campaigns,posts,deliveries,media,metrics,inbox,references].flatMap(list=>list.error ? [list.error] : []))];
  return <div className="brand-workspace">
    <aside className="br-sidebar"><nav aria-label="Brand navigation"><BrandLink className="br-brand" href={brandHref()}><Sparkles aria-hidden /><span>Flown Brand</span></BrandLink>{nav}</nav></aside>
    <main className="br-main">
      <details className="br-mobile-nav" key={section}><summary>{section ? title : 'Dashboard'}<small>Brand navigation</small></summary><nav aria-label="Brand navigation">{nav}</nav></details>
      {section && <header className="br-heading"><div><h1>{section==='publishing' && id==='new' ? duplicate ? 'Duplicate post' : 'Create post' : title}</h1></div>
        {!(section==='publishing' && id==='new') && <BrandLink primary href={brandHref('publishing','new')}><Plus aria-hidden />Create post</BrandLink>}</header>}
      {dataErrors.length>0 && <div className="br-error-bar" role="alert"><p>Some Brand data could not be loaded: {dataErrors[0]}</p>
        <button type="button" onClick={reload}><RefreshCw aria-hidden />Try again</button></div>}
      {content()}
    </main>
  </div>;
}

function Contacts({ revision }: { revision:number }) {
  const contacts=useBrandList<Parameters<typeof BrandContacts>[0]['contacts']['rows'][number]>('crm_contacts','created_at',revision,
    'id,name,role_title,email,phone,crm_organizations(name,category,website)');
  return <BrandContacts contacts={contacts} />;
}
