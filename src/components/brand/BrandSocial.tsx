import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { BrandLink, brandCall, ListState, type List } from './brandData';
import { brandHref, formatTime, PLATFORM, platformHelp, platforms, readable,
  type Account,type Configuration,type Delivery,type Thread } from './brandModel';

export function Accounts({ accounts,configuration,configError,admin,integrations,reload }: {
  accounts:List<Account>; configuration?:Configuration; configError:string; admin:boolean; integrations:boolean; reload:()=>void;
}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
  const connection=new URLSearchParams(location.search).get('connection');
  async function action(payload:Record<string,unknown>) {
    setBusy(true);setError('');setNote('');
    try {
      const result=await brandCall<{ url?:string; disconnected?:boolean; available?:boolean; inboxUnavailable?:boolean }>(payload);
      if (result.url) {
        const url=new URL(result.url);
        if (url.protocol!=='https:' || !['x.com','accounts.google.com','www.linkedin.com','www.instagram.com'].includes(url.hostname))
          throw new Error('Brand returned an unexpected authorization address.');
        window.location.assign(url.href);
      } else {
        reload();setNote(result.disconnected ? 'Disconnected. Queued posts for this account were cancelled.'
          : result.inboxUnavailable ? 'Metrics updated. The provider did not allow comment access.'
          : result.available ? 'Available metrics and comments refreshed.' : 'This account has no configured analytics sync.');
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Account action failed.'); }
    finally { setBusy(false); }
  }
  const [disconnect,setDisconnect]=useState('');
  return <section className="br-panel br-stack">
    {integrations && <p>Only workspace admins can authorize or disconnect an account. Each provider needs a registered developer app and the appropriate permissions.</p>}
    {connection && <p role="status">{connection==='connected' ? 'Account connected.' : connection==='declined' ? 'Authorization was declined.' : 'Connection was not confirmed. Check the provider configuration and try again.'}</p>}
    {configError && <p role="alert" className="br-error">{configError}</p>}
    {error && <p role="alert" className="br-error">{error}</p>}{note && <p role="status">{note}</p>}
    {accounts.error && <p role="alert" className="br-error">{accounts.error}</p>}
    {accounts.loading ? <p role="status">Loading accounts…</p> : platforms.map(platform=>{
      const connected=accounts.rows.filter(account=>account.provider===platform);
      return <section key={platform} className="br-inset br-stack">
        <div className="br-row br-between"><h2>{PLATFORM[platform]}</h2>
          {integrations && admin && <button disabled={busy || !configuration?.providers[platform]}
            onClick={()=>void action({ action:'connect',provider:platform })}>{connected.length ? 'Authorize account' : `Connect ${PLATFORM[platform]}`}</button>}</div>
        <p className="br-muted">{platformHelp[platform]}</p>
        {!connected.length && <p>{configuration?.providers[platform] ? 'No connected account.' : 'Developer app not configured.'}</p>}
        {connected.map(account=><div key={account.id} className="br-account br-stack">
          <div className="br-row br-between"><b>{account.name}{account.handle ? ` · ${account.handle}` : ''}</b><span>{readable(account.status)}</span></div>
          {account.expires_at && <small>Access expires {formatTime(account.expires_at)}</small>}
          <div className="br-row">
            {account.status==='connected' && platform!=='linkedin' && <button disabled={busy} onClick={()=>void action({ action:'sync',account:account.id })}>Refresh account data</button>}
            {integrations && admin && account.status!=='connected' && <button disabled={busy || !configuration?.providers[platform]}
              onClick={()=>void action({ action:'connect',provider:platform })}>Reconnect</button>}
            {integrations && admin && account.status!=='disconnected' && <button disabled={busy} onClick={()=>setDisconnect(account.id)}>Disconnect</button>}
          </div>
          {disconnect===account.id && <div className="br-row"><p>Disconnect and cancel queued deliveries for this account? A request already in flight may finish.</p>
            <button disabled={busy} onClick={()=>{ setDisconnect(''); void action({ action:'disconnect',account:account.id }); }}>Confirm disconnect</button>
            <button onClick={()=>setDisconnect('')}>Keep connected</button></div>}
        </div>)}
      </section>;
    })}
    {!integrations && <BrandLink href={brandHref('integrations')}>Manage integrations</BrandLink>}
  </section>;
}

export function Inbox({ threads,accounts,deliveries,people,user,reload }: {
  threads:List<Thread>; accounts:Account[]; deliveries:Delivery[]; people:{ id:string; name:string }[]; user:string; reload:()=>void;
}) {
  const [filter,setFilter]=useState('All'),[query,setQuery]=useState(''),[open,setOpen]=useState(''),[message,setMessage]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
  async function update(thread:Thread,values:{ status?:Thread['status']; assigned_to?:string|null }) {
    setError('');setBusy(true);
    try {
      const { error }=await supabase.from('brand_threads').update(values).eq('id',thread.id).select('id').single();
      if (error) throw new Error(error.message);
      reload();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The conversation could not be updated.'); }
    finally { setBusy(false); }
  }
  async function send(event:FormEvent,thread:Thread) {
    event.preventDefault();
    setError('');setNote('');setBusy(true);
    try {
      await brandCall({ action:'reply',thread:thread.id,body:message });setMessage('');setNote('Reply sent.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The reply could not be confirmed.'); }
    finally { reload();setBusy(false); }
  }
  return <section className="br-panel br-stack">
    <p>Comments on Brand-published YouTube and Instagram posts are fetched from Accounts. Direct messages and other platform interactions aren’t connected here.</p>
    <div className="br-row"><label>Filter<select value={filter} onChange={event=>setFilter(event.target.value)}>{['All','Unread','Unanswered','Assigned to me','Resolved'].map(option=><option key={option}>{option}</option>)}</select></label>
      <label>Search comments<input value={query} onChange={event=>setQuery(event.target.value)} /></label>
      <BrandLink href={brandHref('accounts')}>Refresh an account</BrandLink></div>
    {error && <p role="alert" className="br-error">{error}</p>}{note && <p role="status">{note}</p>}
    <ListState list={threads} empty="No comments have been synced.">{rows=>{
      const matches=rows.filter(thread=>(filter==='All' || (filter==='Unread' && thread.status==='unread') ||
        (filter==='Unanswered' && !thread.replied_at && thread.status!=='resolved') ||
        (filter==='Assigned to me' && thread.assigned_to===user) || (filter==='Resolved' && thread.status==='resolved'))
        && `${thread.author ?? ''} ${thread.body}`.toLowerCase().includes(query.toLowerCase()));
      return matches.length ? <div className="br-stack">{matches.map(thread=>{
        const account=accounts.find(account=>account.id===thread.account_id);
        const delivery=deliveries.find(delivery=>delivery.id===thread.delivery_id);
        return <article className="br-inset br-stack" key={thread.id}>
          <div className="br-row br-between"><b>{thread.author || 'Unnamed account'}</b><small>{account && PLATFORM[account.provider]} · {readable(thread.status)} · {formatTime(thread.occurred_at)}</small></div>
          <p className="br-preview">{thread.body}</p>
          <div className="br-row">
            {delivery?.external_url && <a href={delivery.external_url} target="_blank" rel="noreferrer">Original post</a>}
            {delivery && <BrandLink href={brandHref('publishing',delivery.post_id)}>Brand post</BrandLink>}
            {thread.status==='unread' && <button disabled={busy} onClick={()=>void update(thread,{ status:'open' })}>Mark read</button>}
            <button disabled={busy} onClick={()=>void update(thread,{ status:thread.status==='resolved' ? 'open' : 'resolved' })}>{thread.status==='resolved' ? 'Reopen' : 'Resolve'}</button>
            <label>Assign to<select disabled={busy} value={thread.assigned_to ?? ''} onChange={event=>void update(thread,{ assigned_to:event.target.value || null })}>
              <option value="">Unassigned</option>{people.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
            {thread.can_reply && account?.status==='connected' && !thread.replied_at && !thread.reply_pending_at &&
              <button onClick={()=>{ setOpen(open===thread.id ? '' : thread.id);setMessage(''); }}>Reply</button>}
          </div>
          {thread.reply_pending_at && <p>Reply status is unconfirmed. Verify it on the original platform before replying again.</p>}
          {thread.replied_at && <small>Replied {formatTime(thread.replied_at)}</small>}
          {open===thread.id && !thread.replied_at && !thread.reply_pending_at && <form className="br-stack" onSubmit={event=>void send(event,thread)}>
            <label>Reply<textarea required rows={3} maxLength={1000} value={message} onChange={event=>setMessage(event.target.value)} /></label>
            <div><button className="br-primary" disabled={busy || !message.trim()}>Send reply</button></div>
          </form>}
        </article>;
      })}</div> : <p>No conversations match this filter.</p>;
    }}</ListState>
  </section>;
}

export function Preferences({ user }: { user:string }) {
  const [value,setValue]=useState<boolean>(),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true;
    void supabase.from('brand_preferences').select('failed_posts').eq('profile_id',user).maybeSingle().then(({ data,error })=>{
      if (!active) return;
      if (error) setError(error.message); else setValue(data?.failed_posts ?? true);
    });
    return ()=>{ active=false; };
  },[user]);
  async function save(event:FormEvent) {
    event.preventDefault();setError('');setNotice('');setBusy(true);
    const { error }=await supabase.from('brand_preferences').upsert({ profile_id:user,failed_posts:value });
    if (error) setError(error.message); else setNotice('Preferences saved.');
    setBusy(false);
  }
  return <section className="br-panel br-stack"><h2>Notifications</h2>
    {value===undefined ? !error && <p role="status">Loading preferences…</p> : <form className="br-stack" onSubmit={event=>void save(event)}>
      <label className="br-check"><input type="checkbox" checked={value} onChange={event=>setValue(event.target.checked)} />Failed or unconfirmed deliveries I authorized</label>
      <div><button className="br-primary" disabled={busy}>Save preferences</button></div></form>}
    <p className="br-muted">Other Brand alerts and weekly summaries are not configured. Scheduled times use your device time zone.</p>
    {error && <p role="alert" className="br-error">{error}</p>}{notice && <p role="status">{notice}</p>}
    <h2>Team access</h2><p>All active staff can edit, publish, and reply. Only workspace admins can manage social connections.</p>
  </section>;
}
