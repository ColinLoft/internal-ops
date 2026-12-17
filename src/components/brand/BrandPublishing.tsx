import { useState, type FormEvent } from 'react';
import { navigate } from '../../lib/navigate';
import { supabase } from '../../lib/supabase';
import { BrandLink, brandCall, brandMediaTypes, ListState, mediaUrl, uploadBrandMedia, type List } from './brandData';
import { brandHref, calendarDays, day, formatTime, PLATFORM, platformHelp, platforms, postStatus, readable,
  type Account, type Campaign, type Configuration, type Delivery, type Media, type Post, type Reference, type Variant } from './brandModel';

export function Posts({ posts,deliveries,accounts,content }: { posts:List<Post>; deliveries:Delivery[]; accounts:Account[]; content?:boolean }) {
  const [query,setQuery]=useState('');
  const [status,setStatus]=useState('');
  return <section className="br-panel br-stack">
    <div className="br-row"><label>Search <input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Title, caption or topic" /></label>
      <label>Status <select value={status} onChange={event=>setStatus(event.target.value)}><option value="">All statuses</option>
        {['Idea','Draft','Scheduled','Sending','Published','Partially published','Failed','Needs verification','Archived'].map(value=><option key={value}>{value}</option>)}</select></label>
      <BrandLink href={brandHref('publishing','new')} primary>{content ? 'New idea or draft' : 'Create post'}</BrandLink></div>
    <ListState list={posts} empty="No posts or drafts yet.">{rows=>{
      const matches=rows.filter(post=>(!status || postStatus(post,deliveries)===status) && [post.title,post.caption,post.topic].some(value=>value?.toLowerCase().includes(query.toLowerCase())));
      return matches.length ? <ul className="br-list">{matches.map(post=><li key={post.id}>
        <div><BrandLink href={brandHref('publishing',post.id)}>{post.title}</BrandLink><small>{post.topic || 'No topic'}</small></div>
        <div><span>{postStatus(post,deliveries)}</span><small>{Object.keys(post.targets).map(id=>accounts.find(account=>account.id===id)).filter(account=>account!==undefined).map(account=>PLATFORM[account.provider]).join(', ') || 'No accounts selected'}</small></div>
      </li>)}</ul> : <p>No posts match these filters.</p>;
    }}</ListState>
  </section>;
}

export function MediaPreview({ item }: { item:Media }) {
  const [url,setUrl]=useState('');
  const [error,setError]=useState('');
  async function open(download=false) {
    setError('');
    try {
      const result=await mediaUrl(item.storage_path,download ? item.name : undefined);
      if (download) { const link=document.createElement('a'); link.href=result; link.rel='noreferrer'; link.click(); }
      else setUrl(result);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Media could not be opened.'); }
  }
  return <div className="br-stack">
    <div className="br-row">
      {item.mime!=='application/pdf' && <button type="button" onClick={()=>void open()}>Preview {item.name}</button>}
      <button type="button" onClick={()=>void open(true)}>Download</button>
    </div>
    {url && (item.mime.startsWith('image/') ? <img className="br-upload-preview" src={url} alt={item.description || item.name} /> :
      <video className="br-upload-preview" src={url} controls preload="metadata" aria-label={item.name} />)}
    {error && <p role="alert" className="br-error">{error}</p>}
  </div>;
}

export function Composer({ post,duplicate,initialDate,accounts,campaigns,media,deliveries,configuration,writing,userId,reload }: {
  post?:Post; duplicate?:Post; initialDate:string; accounts:Account[]; campaigns:Campaign[]; media:Media[];
  deliveries:Delivery[]; configuration?:Configuration; writing:Reference[]; userId:string; reload:()=>void;
}) {
  const base=post ?? duplicate;
  const [form,setForm]=useState({ title:base ? `${base.title}${duplicate ? ' (copy)' : ''}`.slice(0,200) : '', caption:base?.caption ?? '',
    topic:base?.topic ?? '',state:duplicate ? 'draft' : base?.state ?? 'draft', campaign_id:base?.campaign_id ?? '',
    media_id:base?.media_id ?? '',planned_date:initialDate || base?.planned_date || '' });
  const [targets,setTargets]=useState<Record<string,Variant>>(()=>Object.fromEntries(Object.entries(base?.targets ?? {}).filter(([id])=>!duplicate || accounts.some(account=>account.id===id && account.status==='connected'))));
  const [when,setWhen]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [uploaded,setUploaded]=useState<Media>();
  const history=deliveries.filter(delivery=>delivery.post_id===post?.id);
  const locked=history.some(delivery=>delivery.status!=='cancelled');
  const selected=accounts.filter(account=>account.id in targets);
  const files=uploaded && !media.some(row=>row.id===uploaded.id) ? [uploaded,...media] : media;
  const item=files.find(row=>row.id===form.media_id);
  const [preview,setPreview]=useState('');
  const set=(name:keyof typeof form,value:string)=>setForm(current=>({ ...current,[name]:value }));
  const updateVariant=(id:string,fields:Variant)=>setTargets(current=>({ ...current,[id]:{ ...current[id],...fields } }));
  const canSend=selected.length>0 && selected.length===Object.keys(targets).length && selected.every(account=>account.status==='connected' && configuration?.providers[account.provider]);
  async function processDue(postId:string,count:number) {
    let processed=0;
    for (let index=0;index<count;index++) {
      const result=await brandCall<{ processed:string|null }>({ action:'deliver',post:postId });
      if (!result.processed) break;
      processed++;
    }
    return processed;
  }
  async function resume() {
    if (!post) return;
    setBusy(true);setError('');setNotice('');
    try {
      const processed=await processDue(post.id,history.filter(row=>row.status==='queued').length);
      setNotice(processed ? 'Delivery attempts recorded below.' : 'No due delivery could be claimed. Check the account and delivery status.');
    } catch { setError('Processing could not be confirmed. Check delivery history before trying again.'); }
    finally { reload();setBusy(false); }
  }
  async function attach(file:File) {
    setError('');setBusy(true);
    try {
      const saved=await uploadBrandMedia(file,userId,{ campaign_id:form.campaign_id || null });
      setUploaded(saved);set('media_id',saved.id);reload();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Media could not be attached.'); }
    finally { setBusy(false); }
  }
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const intent=(event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
    const sending=intent==='publish' || intent==='schedule';
    const rescheduling=intent==='reschedule' || intent==='cancel';
    setError(''); setNotice('');
    if (!rescheduling && !form.title.trim()) { setError('Enter a title.'); return; }
    if ((intent==='schedule' || intent==='reschedule') && (!when || !Number.isFinite(Date.parse(when)) || Date.parse(when)<=Date.now())) {
      setError('Choose a future date and time.'); return;
    }
    if (sending && (!canSend || form.state!=='draft')) { setError('Select connected accounts and save the post as a draft.'); return; }
    setBusy(true);
    let savedId=post?.id;
    let queued=false;
    try {
      if (rescheduling) {
        const { error:failure }=await supabase.rpc('brand_reschedule',{ p_post:savedId,p_when:intent==='cancel' ? null : new Date(when).toISOString() });
        if (failure) throw new Error(failure.message);
        reload(); setNotice(intent==='cancel' ? 'Queued deliveries cancelled.' : 'Queued deliveries rescheduled.'); return;
      }
      const values={ ...form,title:form.title.trim(),topic:form.topic.trim() || null,targets,
        campaign_id:form.campaign_id || null,media_id:form.media_id || null,planned_date:form.planned_date || null };
      const table=supabase.from('brand_posts');
      const { data,error:failure }=await (savedId ? table.update(values).eq('id',savedId) : table.insert(values)).select('id,revision').single();
      if (failure) throw new Error(failure.message);
      savedId=data.id;
      if (sending) {
        const result=await supabase.rpc('brand_enqueue',{ p_post:savedId,p_revision:data.revision,p_when:intent==='schedule' ? new Date(when).toISOString() : null });
        if (result.error) throw new Error(`Draft saved. ${result.error.message}`);
        queued=true;
        if (intent==='publish') await processDue(savedId,selected.length);
      }
      reload();
      if (!post) navigate(brandHref('publishing',savedId));
      else setNotice(intent==='schedule' ? 'Deliveries scheduled.' : intent==='publish' ? 'Delivery attempts recorded below.' : 'Content saved.');
    } catch (failure) {
      if (savedId) reload();
      setError(queued ? 'The post is queued, but processing could not be confirmed. Check its delivery history before trying again.'
        : failure instanceof Error ? failure.message : 'The post could not be saved.');
      if (!post && savedId) navigate(`${brandHref('publishing',savedId)}?notice=${queued ? 'queued' : 'saved-only'}`);
    } finally { setBusy(false); }
  }
  const noticeParam=new URLSearchParams(location.search).get('notice');
  return <div className="br-stack">
    {noticeParam==='saved-only' && <p role="status">Draft saved, but it was not queued. Check the selected accounts and post requirements.</p>}
    {noticeParam==='queued' && <p role="status">Queued. Check delivery history before retrying.</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="br-error">{error}</p>}
    {post && <div className="br-row"><BrandLink href={brandHref('publishing')}>Publishing history</BrandLink>
      <BrandLink href={`${brandHref('publishing','new')}?copy=${post.id}`}>Duplicate post</BrandLink></div>}
    <form className="br-panel br-stack" onSubmit={save}>
      {!locked && <fieldset className="br-stack" disabled={busy}>
        <legend>Post details</legend>
        <div className="br-form-grid">
          <label>Internal title<input required maxLength={200} value={form.title} onChange={event=>set('title',event.target.value)} /></label>
          <label>Topic<input value={form.topic} onChange={event=>set('topic',event.target.value)} /></label>
          <label>Content status<select value={form.state} onChange={event=>set('state',event.target.value)}><option value="idea">Idea</option><option value="draft">Draft</option><option value="archived">Archived</option></select></label>
          <label>Campaign<select value={form.campaign_id} onChange={event=>set('campaign_id',event.target.value)}><option value="">No campaign</option>
            {campaigns.map(campaign=><option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}</select></label>
          <label className="br-wide">Shared caption <textarea rows={5} maxLength={12000} value={form.caption} onChange={event=>set('caption',event.target.value)} /></label>
          {!!writing.length && <label>Insert reusable text<select value="" onChange={event=>{
            const text=writing.find(row=>row.id===event.target.value)?.body?.trim();
            if (!text) return;
            const caption=[form.caption,text].filter(Boolean).join('\n');
            if (caption.length>12000) setError('The reusable text would exceed the caption limit.');
            else { setError('');set('caption',caption); }
          }}><option value="">Choose a caption or hashtags</option>{writing.map(row=><option key={row.id} value={row.id}>{row.title}</option>)}</select></label>}
          <label>Media<select value={form.media_id} onChange={event=>set('media_id',event.target.value)}><option value="">No attachment</option>
            {files.filter(item=>item.mime.startsWith('image/') || item.mime.startsWith('video/')).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Upload media (20 MB max)<input type="file" accept={brandMediaTypes.split(',').filter(type=>type!=='application/pdf').join(',')}
            onChange={event=>{ const file=event.target.files?.[0];event.target.value='';if (file) void attach(file); }} /></label>
          <label>Planning date<input type="date" value={form.planned_date} onChange={event=>set('planned_date',event.target.value)} /></label>
        </div>
        <p>New uploads are saved to the shared media library. Add links and hashtags directly in the caption.</p>
        {item && <MediaPreview key={item.id} item={item} />}
        <h2>Publishing accounts</h2>
        {!accounts.length && <p>No social accounts connected. An admin can set them up in <BrandLink href={brandHref('integrations')}>Integrations</BrandLink>.</p>}
        {accounts.map(account=><div key={account.id} className="br-inset br-stack">
          <label className="br-check"><input type="checkbox" checked={account.id in targets} disabled={!targets[account.id] && account.status!=='connected'}
            onChange={event=>{ const checked=event.target.checked; setTargets(current=>{
              if (checked) return { ...current,[account.id]:{} };
              const next={ ...current }; delete next[account.id]; return next;
            }); }} />{PLATFORM[account.provider]} · {account.name} {account.status!=='connected' && `(${account.status})`}</label>
          {account.id in targets && <>
            <p className="br-muted">{platformHelp[account.provider]}</p>
            <label>{targets[account.id].caption===undefined ? 'Override shared caption' : 'Platform caption'}
              <textarea rows={3} maxLength={12000} placeholder="Uses shared caption until edited" value={targets[account.id].caption ?? ''}
                onChange={event=>updateVariant(account.id,{ caption:event.target.value })} /></label>
            {targets[account.id].caption!==undefined && <div><button type="button" onClick={()=>updateVariant(account.id,{ caption:undefined })}>Use shared caption</button></div>}
            {account.provider==='youtube' && <div className="br-form-grid">
              <label>Video title<input maxLength={100} value={targets[account.id].title ?? ''} placeholder={form.title} onChange={event=>updateVariant(account.id,{ title:event.target.value || undefined })} /></label>
              <label>Privacy<select value={targets[account.id].privacy ?? ''} onChange={event=>updateVariant(account.id,{ privacy:event.target.value })}>
                <option value="">Choose privacy</option><option value="private">Private</option>
                <option value="unlisted" disabled={!configuration?.publicYouTube}>Unlisted</option><option value="public" disabled={!configuration?.publicYouTube}>Public</option>
              </select></label>
              <label>Made for children<select value={targets[account.id].madeForKids===undefined ? '' : String(targets[account.id].madeForKids)}
                onChange={event=>updateVariant(account.id,{ madeForKids:event.target.value==='' ? undefined : event.target.value==='true' })}>
                <option value="">Choose audience</option><option value="false">No</option><option value="true">Yes</option>
              </select></label>
            </div>}
            <div><button type="button" aria-expanded={preview===account.id} onClick={()=>setPreview(preview===account.id ? '' : account.id)}>Toggle preview</button></div>
            {preview===account.id && <div className="br-preview"><small>Content preview · {PLATFORM[account.provider]}</small>
              {account.provider==='youtube' && <strong>{targets[account.id].title || form.title}</strong>}
              <p>{targets[account.id].caption ?? form.caption}</p>
              {item && ['youtube','instagram'].includes(account.provider) && <small>{item.name}</small>}</div>}
          </>}
        </div>)}
      </fieldset>}
      {locked ? <>
        <h2>{post?.title}</h2><p className="br-preview">{post?.caption}</p>
        {history.some(delivery=>delivery.status==='queued') && <div className="br-row">
          <label>New delivery time (local)<input type="datetime-local" value={when} onChange={event=>setWhen(event.target.value)} /></label>
          <button value="reschedule" disabled={busy || !configuration?.scheduling}>Reschedule queued</button>
          <button value="cancel" disabled={busy}>Cancel queued</button>
          {history.some(delivery=>delivery.status==='queued' && Date.parse(delivery.scheduled_at)<=Date.now()) &&
            <button type="button" disabled={busy} onClick={()=>void resume()}>Process due deliveries</button>}
        </div>}
      </> : <div className="br-row">
        <button value="save" disabled={busy}>{busy ? 'Working…' : 'Save content'}</button>
        <button className="br-primary" value="publish" disabled={busy || !canSend || form.state!=='draft'}>Publish Everywhere</button>
        {configuration?.scheduling ? <><label>Scheduled time (local)<input type="datetime-local" value={when} onChange={event=>setWhen(event.target.value)} /></label>
          <button value="schedule" disabled={busy || !canSend || form.state!=='draft'}>Schedule</button></> :
          <small>Scheduling is unavailable until the publishing worker is configured.</small>}
      </div>}
    </form>
    {!!history.length && <section className="br-panel"><h2>Delivery history</h2><ul className="br-list">{history.map(delivery=>{
      const account=accounts.find(account=>account.id===delivery.account_id);
      return <li key={delivery.id}><div>{account ? `${PLATFORM[account.provider]} · ${account.name}` : 'Former account'}
        <small>{formatTime(delivery.completed_at ?? delivery.scheduled_at)}</small>
        {delivery.failure && <p role="status">{delivery.failure}</p>}</div><div>{readable(delivery.status)}
        {delivery.result?.privacy && <small>{readable(delivery.result.privacy)}</small>}
        {delivery.external_url && <a href={delivery.external_url} target="_blank" rel="noreferrer">Open original</a>}</div></li>;
    })}</ul></section>}
  </div>;
}

export function BrandCalendar({ posts,deliveries,accounts }: { posts:Post[]; deliveries:Delivery[]; accounts:Account[] }) {
  const [anchor,setAnchor]=useState(new Date());
  const [mode,setMode]=useState<'month'|'week'|'list'>('month');
  const [platform,setPlatform]=useState('');
  const days=calendarDays(anchor,mode);
  function move(delta:number) {
    const date=new Date(anchor);
    if (mode==='month') { date.setDate(1); date.setMonth(date.getMonth()+delta); }
    else date.setDate(date.getDate()+delta*(mode==='week' ? 7 : 30));
    setAnchor(date);
  }
  const selected=(id:string)=>!platform || accounts.some(account=>account.id===id && account.provider===platform);
  return <section className="br-panel br-stack">
    <div className="br-row"><button onClick={()=>move(-1)}>Previous</button><button onClick={()=>setAnchor(new Date())}>Today</button><button onClick={()=>move(1)}>Next</button>
      <h2>{anchor.toLocaleDateString(undefined,{ month:'long',year:'numeric' })}</h2>
      <label>View<select value={mode} onChange={event=>setMode(event.target.value as typeof mode)}><option value="month">Month</option><option value="week">Week</option><option value="list">List</option></select></label>
      <label>Platform<select value={platform} onChange={event=>setPlatform(event.target.value)}><option value="">All platforms</option>
        {platforms.map(platform=><option key={platform} value={platform}>{PLATFORM[platform]}</option>)}</select></label></div>
    <div className={mode==='list' ? 'br-agenda' : 'br-calendar'}>{days.map(date=>{
      const iso=day(date);
      const rows=posts.filter(post=>{
        const history=deliveries.filter(delivery=>delivery.post_id===post.id && delivery.status!=='cancelled');
        return history.length ? history.some(delivery=>selected(delivery.account_id) &&
          day(new Date(delivery.status==='published' ? delivery.completed_at ?? delivery.scheduled_at : delivery.scheduled_at))===iso)
          : post.state!=='archived' && post.planned_date===iso && (!platform || Object.keys(post.targets).some(selected));
      });
      return <div key={iso} className={iso===day(new Date()) ? 'br-today' : ''}>
        <BrandLink href={`${brandHref('publishing','new')}?date=${iso}`}>{date.toLocaleDateString(undefined,{ weekday:'short',day:'numeric' })}</BrandLink>
        {rows.map(post=><div key={post.id} className="br-event"><BrandLink href={brandHref('publishing',post.id)}>{post.title}</BrandLink>
          <small>{postStatus(post,deliveries)}</small></div>)}
      </div>;
    })}</div>
  </section>;
}
