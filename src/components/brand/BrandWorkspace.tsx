import { useEffect, useState } from 'react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { Accounts, Inbox, Preferences } from './BrandSocial';
import { BrandContacts, Campaigns, Library, ReferenceLibrary } from './BrandLibrary';
import { BrandCalendar, Composer, Posts } from './BrandPublishing';
import { BrandLink, brandCall, ListState, useBrandList } from './brandData';
import { BRAND_GROUPS, BRAND_PAGES, PLATFORM, brandHref, formatTime, latestMetrics, platforms, readable,
  type Account, type Campaign, type Configuration, type Delivery, type Media, type Metric, type Post, type Reference, type Thread } from './brandModel';
import { BrandInsights } from './BrandInsights';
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
  const noAccounts=!accounts.loading && !accounts.error && !accounts.rows.some(row=>row.status==='connected');
  // Analytics and Reports stay reachable by address but leave the menu until a platform has synced metrics.
  const noMetrics=!metrics.loading && !metrics.error && !metrics.rows.length;
  const hidden=(key:string)=>noMetrics && (key==='analytics' || key==='reports') && key!==section;
  const nav=<>{BRAND_GROUPS.map(([group,pages])=><div key={group} className="br-nav-group"><span>{group}</span>
    {pages.filter(([key])=>!hidden(key)).map(([key,label])=><div key={key} className={key===section ? 'br-selected' : undefined}><BrandLink href={brandHref(key)}>{label}</BrandLink></div>)}
  </div>)}</>;
  function content() {
    if (!page || extra || (id && section!=='publishing')) return <p>No Brand page exists at this address.</p>;
    if (!section) {
      const snapshots=latestMetrics(metrics.rows,false), postMetrics=latestMetrics(metrics.rows,true);
      return <div className="br-dashboard">
        {noAccounts && <section className="br-panel br-stack br-setup" aria-labelledby="br-setup-title">
          <h2 id="br-setup-title">Connect a social account to start publishing</h2>
          <p>X, YouTube, LinkedIn and Instagram aren’t connected yet, so there are no posts, comments or analytics to show. Nothing here is sample data.</p>
          <div className="br-row"><BrandLink href={brandHref('accounts')} primary>Set up accounts</BrandLink>
            <BrandLink href={brandHref('content')}>Write in Content Manager</BrandLink><BrandLink href={brandHref('media')}>Open Media Library</BrandLink></div>
        </section>}
        {!noAccounts && <section className="br-panel br-stack br-queue"><div className="br-row br-between"><h2>Publishing queue</h2><BrandLink href={brandHref('calendar')}>Open calendar</BrandLink></div>
          <div className="br-lanes">{platforms.map(platform=><div key={platform}><b>{PLATFORM[platform]}</b>
            <small>{accounts.loading ? 'Checking connection…' : accounts.error ? 'Connection unavailable' :
              accounts.rows.some(row=>row.provider===platform && row.status==='connected') ? 'Connected' : 'Not connected'}</small></div>)}</div>
          <ListState list={{ ...deliveries,rows:deliveries.rows.filter(row=>['queued','sending','failed','uncertain'].includes(row.status))
            .sort((a,b)=>a.scheduled_at.localeCompare(b.scheduled_at)).slice(0,8),truncated:false }} empty="No posts need publishing or review.">{rows=>
            <ul className="br-list">{rows.map(row=><li key={row.id}><div><BrandLink href={brandHref('publishing',row.post_id)}>{posts.rows.find(post=>post.id===row.post_id)?.title ?? 'Open post'}</BrandLink>
              <small>{formatTime(row.scheduled_at)}</small></div><b>{readable(row.status)}</b></li>)}</ul>}</ListState>
        </section>}
        {!noAccounts && <><section className="br-panel br-stack"><div className="br-row br-between"><h2>Needs a reply</h2><BrandLink href={brandHref('inbox')}>Open inbox</BrandLink></div>
          <ListState list={{ ...inbox,rows:inbox.rows.filter(row=>row.status!=='resolved' && !row.replied_at).slice(0,4),truncated:false }}
            empty="No unanswered comments in the synced inbox.">{rows=><ul className="br-list">{rows.map(row=><li key={row.id}><div>
              <b>{row.author || 'Unnamed account'}</b><small className="br-clamp">{row.body}</small></div></li>)}</ul>}</ListState></section>
        <section className="br-panel br-stack"><div className="br-row br-between"><h2>Recent posts</h2>{!noMetrics && <BrandLink href={brandHref('analytics')}>View analytics</BrandLink>}</div>
          <ListState list={{ ...deliveries,rows:deliveries.rows.filter(row=>row.status==='published').slice(0,4),truncated:false }} empty="No posts published through Brand yet.">{rows=>
            <ul className="br-list">{rows.map(row=><li key={row.id}><div><BrandLink href={brandHref('publishing',row.post_id)}>{posts.rows.find(post=>post.id===row.post_id)?.title ?? 'Open post'}</BrandLink>
              <small>{Object.entries(postMetrics.get(row.id)?.values ?? {}).map(([key,value])=>`${value.toLocaleString()} ${key}`).join(' · ') || 'No metrics synced'}</small></div></li>)}</ul>}</ListState></section>
        <section className="br-panel br-stack"><h2>Audience</h2>
          <ListState list={{ ...accounts,rows:accounts.rows.filter(row=>row.status==='connected') }} empty="Connect a social account to see its available audience data.">{rows=>
            <ul className="br-list">{rows.map(row=>{
              const value=snapshots.get(row.id)?.values, count=value?.followers ?? value?.subscribers;
              return <li key={row.id}><span>{row.name}</span><span>{count===undefined ? 'Not available' : `${count.toLocaleString()} ${value?.followers===undefined ? 'subscribers' : 'followers'}`}</span></li>;
            })}</ul>}</ListState></section></>}
        <section className="br-panel br-stack"><div className="br-row br-between"><h2>Active campaigns</h2><BrandLink href={brandHref('campaigns')}>View campaigns</BrandLink></div>
          <ListState list={{ ...campaigns,rows:campaigns.rows.filter(row=>row.status==='active') }} empty="No active campaigns.">{rows=>
            <ul className="br-list">{rows.map(row=><li key={row.id}><span>{row.name}</span><small>{row.ends_on ?? 'No end date'}</small></li>)}</ul>}</ListState></section>
      </div>;
    }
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
    <aside className="br-sidebar"><nav aria-label="Brand navigation"><BrandLink href={brandHref()}>Flown Brand</BrandLink>{nav}</nav></aside>
    <main className="br-main">
      <details className="br-mobile-nav" key={section}><summary>Brand navigation</summary><nav aria-label="Brand navigation">{nav}</nav></details>
      <header className="br-heading"><div><h1>{section==='publishing' && id==='new' ? duplicate ? 'Duplicate post' : 'Create post' : title}</h1>
        {!section && <p>Plan what Flown publishes and keep up with the people who respond.</p>}</div>
        {!(section==='publishing' && id==='new') && <BrandLink primary href={brandHref('publishing','new')}>Create post</BrandLink>}</header>
      {dataErrors.length>0 && <p className="br-error" role="alert">Some Brand data could not be loaded: {dataErrors[0]}</p>}
      {content()}
    </main>
  </div>;
}

function Contacts({ revision }: { revision:number }) {
  const contacts=useBrandList<Parameters<typeof BrandContacts>[0]['contacts']['rows'][number]>('crm_contacts','created_at',revision,
    'id,name,role_title,email,phone,crm_organizations(name,category,website)');
  return <BrandContacts contacts={contacts} />;
}
