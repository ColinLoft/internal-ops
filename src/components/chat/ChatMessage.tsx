import { useState } from 'react';
import { CheckCheck, Copy, Download, FileText, Image, MessageSquare, MoreHorizontal, Pencil, Pin, PinOff, SmilePlus, Trash2 } from 'lucide-react';
import type { Attachment, Message } from '../../types/chat';
import { ChatPopover } from './ChatPopover';
import { ChatMessageText } from './ChatMessageText';
import { canPreviewChatImage, previewChatImage } from './chatAttachments';

const emojiChoices = ['👍', '❤️', '😂', '🎉', '👀', '🙌']; // taste-skill-ignore: These are the reaction values users can send.
export const chatAIName = 'Instinct AI';

export function ChatAvatar({ name, src, online, fallback, ai }: { name: string; src?: string; online?: boolean; fallback?: React.ReactNode; ai?: boolean }) {
  const [failed, setFailed] = useState<string>();
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return <span className={ai ? 'chat-avatar chat-avatar-ai' : 'chat-avatar'}>
    {ai ? <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M10 5h7l-7 14H5l5-9h-3z" fill="currentColor" />
      <path d="M17.5 12.5h2.75l-3.25 6.5h-2.75z" fill="currentColor" opacity=".55" />
    </svg> : src && failed !== src ? <img src={src} alt="" onError={() => setFailed(src)} /> : <span aria-hidden="true">{fallback ?? initials}</span>}
    {online !== undefined && !ai && <span className="chat-presence" data-online={online ? '' : undefined} role="img" aria-label={online ? 'Online' : 'Offline'} />}
  </span>;
}

export const messageDay = (message?: Message) => {
  if (!message?.createdAt) return '';
  const date = new Date(message.createdAt);
  return Number.isNaN(date.getTime()) ? '' : date.toDateString();
};

export function continuesGroup(previous: Message | undefined, message: Message) {
  if (!previous || previous.senderId !== message.senderId || previous.isDeleted || message.isDeleted) return false;
  if (!messageDay(message) || messageDay(previous) !== messageDay(message)) return false;
  const elapsed = Date.parse(message.createdAt!) - Date.parse(previous.createdAt!);
  return elapsed >= 0 && elapsed <= 5 * 60_000;
}

export const isFlownAI = (name: string, role?: string, id?: string) =>
  /^(flown[ -](ai|assistant)|instinct[ -]ai|ai[ -]assistant)$/i.test(name.trim())
  || /^(ai|bot)$/i.test(role ?? '')
  || /^(flown[-_](ai|assistant)|instinct[-_]ai)$/i.test(id ?? '');

function MessageFile({ attachment, onDownload }: { attachment: Attachment; onDownload: () => void }) {
  const [preview, setPreview] = useState<{ url?: string; error?: string; loading?: boolean }>();
  const previewable = canPreviewChatImage(attachment);
  const image = previewable || attachment.type === 'image';
  const togglePreview = async () => {
    if (preview?.url) { setPreview(undefined); return; }
    setPreview({ loading: true });
    try { setPreview({ url: await previewChatImage(attachment) }); }
    catch (error) { setPreview({ error: `Image preview unavailable: ${error instanceof Error ? error.message : 'Unknown error'}` }); }
  };
  return <li>
    <span className="chat-file-controls">
      <button type="button" onClick={onDownload} className="chat-file-button">
        {image ? <Image aria-hidden="true" /> : <FileText aria-hidden="true" />}
        <span className="chat-file-label"><span className="truncate">{attachment.name}</span><small>{[image ? 'Image' : 'Attachment', attachment.size].filter(Boolean).join(' · ')}</small></span>
        <Download aria-hidden="true" />
      </button>
      {previewable && <button type="button" className="chat-text-button" aria-expanded={!!preview?.url} disabled={preview?.loading}
        onClick={() => void togglePreview()}>{preview?.loading ? 'Loading…' : preview?.url ? 'Hide preview' : 'Preview image'}</button>}
    </span>
    {preview?.url && <img className="chat-file-image" alt={attachment.name} src={preview.url}
      onError={() => setPreview({ error: 'Image preview could not be displayed.' })} />}
    {preview?.error && <p role="status" className="chat-meta">{preview.error}</p>}
  </li>;
}

export function ChatMessage({ message, grouped, userId, avatar, replyCount, readerCount = 0, pinned, onPin, onThread, onReact, onCopy, onEdit, onDelete, onDownload }: {
  message: Message; grouped?: boolean; userId: string; avatar?: string; replyCount?: number; readerCount?: number; pinned: boolean; onPin: () => void;
  onThread?: () => void; onReact: (emoji: string) => void; onCopy: () => void; onEdit: (text: string) => Promise<boolean>;
  onDelete: () => void; onDownload: (attachment: Attachment) => void;
}) {
  const [popover, setPopover] = useState<{ kind: 'react' | 'more'; anchor: HTMLButtonElement }>();
  const [edit, setEdit] = useState<string>();
  const [saving, setSaving] = useState(false);
  const own = userId === message.senderId;
  const ai = !own && isFlownAI(message.senderName, message.senderRole, message.senderId);
  const name = own ? 'You' : ai ? chatAIName : message.senderName;
  const time = <time dateTime={message.createdAt} className="chat-time">{message.timestamp}</time>;
  const close = () => setPopover(undefined);
  const react = (emoji: string) => { close(); popover?.anchor.focus(); onReact(emoji); };

  return <article id={`chat-${message.id}`} tabIndex={-1} className={`chat-message${grouped ? ' chat-message-grouped' : ''}`} data-own={own ? '' : undefined} aria-label={`${name}${message.timestamp ? `, ${message.timestamp}` : ''}`}
    onClick={(event) => {
      // Touch screens have no hover: tapping the message focuses it so its action toolbar appears.
      if (!(event.target as HTMLElement).closest('a, button, input, textarea, [role="dialog"]')) event.currentTarget.focus({ preventScroll: true });
    }}>
    {!own && <div className="chat-message-identity">{!grouped && <ChatAvatar name={name} ai={ai} src={avatar || message.senderAvatar} />}</div>}
    <div className="chat-message-content">
      {!grouped && <p className="chat-byline"><span>{name}</span>{time}</p>}
      {pinned && !message.isDeleted && <span className="chat-message-pin"><Pin aria-hidden="true" />Pinned by you</span>}
      {edit !== undefined && !message.isDeleted ? <form className="chat-edit" onSubmit={async (event) => {
        event.preventDefault();
        if (saving || !edit.trim()) return;
        setSaving(true);
        try { if (await onEdit(edit.trim())) setEdit(undefined); }
        finally { setSaving(false); }
      }} onKeyDown={(event) => { if (event.key === 'Escape' && !saving) { event.stopPropagation(); setEdit(undefined); } }}>
        <textarea autoFocus aria-label="Edit message text" maxLength={10000} rows={2} value={edit} onChange={(event) => setEdit(event.target.value)} />
        <div><button type="button" className="chat-text-button" disabled={saving} onClick={() => setEdit(undefined)}>Cancel</button><button type="submit" className="chat-send rounded-md px-3 py-1.5 text-xs font-semibold" disabled={saving || !edit.trim()}>Save</button></div>
      </form> : <div className="chat-bubble" data-deleted={message.isDeleted ? '' : undefined}>
        {message.text && <ChatMessageText text={message.text} deleted={message.isDeleted} />}
        {!message.text && !message.attachments?.length && !message.poll && <p className="chat-message-text">{message.isCallRecord ? `Call${message.callDuration ? ` · ${message.callDuration}` : ''}` : 'Message content unavailable'}</p>}
        {message.poll?.question && <p className="chat-message-text">{message.poll.question}</p>}
      </div>}
      {!!message.attachments?.length && <ul aria-label="Attachments" className="chat-message-files">{message.attachments.map((attachment) =>
        <MessageFile key={attachment.id} attachment={attachment} onDownload={() => onDownload(attachment)} />
      )}</ul>}
      {!message.isDeleted && !!message.reactions.length && <div className="chat-reactions">{message.reactions.map(({ emoji, users }) =>
        <button type="button" key={emoji} aria-label={`${emoji}, ${users.length} ${users.length === 1 ? 'reaction' : 'reactions'}`} aria-pressed={users.includes(userId)} onClick={() => onReact(emoji)}><span>{emoji}</span><span>{users.length}</span></button>
      )}</div>}
      {!!replyCount && onThread && <button type="button" className="chat-thread-link" onClick={onThread}><MessageSquare aria-hidden="true" />{replyCount} {replyCount === 1 ? 'reply' : 'replies'}</button>}
      {own && readerCount > 0 && <span className="chat-receipt"><CheckCheck aria-hidden="true" />{readerCount === 1 ? 'Seen' : `Seen by ${readerCount}`}</span>}
      {!message.isDeleted && edit === undefined && <div className="chat-message-actions" data-open={popover ? '' : undefined} role="group" aria-label="Message actions">
        {onThread && <button type="button" className="chat-control chat-message-quick" aria-label="Reply to message" title="Reply in thread" onClick={onThread}><MessageSquare /></button>}
        <button type="button" className="chat-control chat-message-quick" aria-label="React to message" title="React to message" aria-expanded={popover?.kind === 'react'} onClick={(event) => setPopover(popover?.anchor === event.currentTarget ? undefined : { kind: 'react', anchor: event.currentTarget })}><SmilePlus /></button>
        <button type="button" className="chat-control" aria-label="More message actions" title="More message actions" aria-expanded={popover?.kind === 'more'} onClick={(event) => setPopover(popover?.kind === 'more' ? undefined : { kind: 'more', anchor: event.currentTarget })}><MoreHorizontal /></button>
      </div>}
    </div>
    {popover && <ChatPopover anchor={popover.anchor} label={popover.kind === 'react' ? 'Choose a reaction' : 'More message actions'} onClose={close}>
      {popover.kind === 'react' ? <div className="chat-emoji-picker">{emojiChoices.map((emoji) => <button type="button" key={emoji} className="chat-control" aria-label={`React ${emoji}`} onClick={() => react(emoji)}>{emoji}</button>)}</div> : <>
        {onThread && <button type="button" className="chat-menu-item" onClick={() => { popover.anchor.focus(); close(); onThread(); }}><MessageSquare />Reply in thread</button>}
        <button type="button" className="chat-menu-item" onClick={() => setPopover({ kind: 'react', anchor: popover.anchor })}><SmilePlus />React</button>
        <button type="button" className="chat-menu-item" onClick={() => { popover.anchor.focus(); close(); onPin(); }}>{pinned ? <PinOff /> : <Pin />}{pinned ? 'Unpin message' : 'Pin message'}</button>
        {message.text && <button type="button" className="chat-menu-item" onClick={() => { popover.anchor.focus(); close(); onCopy(); }}><Copy />Copy message</button>}
        {own && <><button type="button" className="chat-menu-item" onClick={() => { close(); setEdit(message.text); }}><Pencil />Edit message</button>
        <button type="button" className="chat-menu-item chat-danger" onClick={() => { popover.anchor.focus(); close(); onDelete(); }}><Trash2 />Delete message</button></>}
      </>}
    </ChatPopover>}
  </article>;
}
