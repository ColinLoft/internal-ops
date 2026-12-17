import { Fragment } from 'react';

export const chatFormats = {
  bold: ['**', 'bold text'],
  italic: ['_', 'italic text'],
  code: ['`', 'code'],
} as const;

const messageLink = (part: string, index: number) => {
  const label = part.replace(/[.,!?;:]+$/, '');
  let url: URL;
  try { url = new URL(label); }
  catch { return <Fragment key={index}>{part}</Fragment>; }
  if (!['http:', 'https:'].includes(url.protocol)) return <Fragment key={index}>{part}</Fragment>;
  return <Fragment key={index}>
    <a href={url.href} target="_blank" rel="noopener noreferrer">{label}</a>{part.slice(label.length)}
  </Fragment>;
};

export function ChatMessageText({ text, deleted }: { text: string; deleted?: boolean }) {
  return <div className={`chat-message-text${deleted ? ' chat-deleted' : ''}`}>
    {text.split(/\r?\n(?:[ \t]*\r?\n)+/).map((paragraph, index) => <p key={index}>
      {paragraph.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|(?<![\p{L}\p{N}])_[^_\n]+_(?![\p{L}\p{N}])|https?:\/\/[^\s<>"`]+)/iu).map((part, offset) => {
        if (offset % 2 === 0) return <Fragment key={offset}>{part}</Fragment>;
        if (/^https?:\/\//i.test(part)) return messageLink(part, offset);
        if (part.startsWith('**')) return <strong key={offset}>{part.slice(2, -2)}</strong>;
        if (part.startsWith('_')) return <em key={offset}>{part.slice(1, -1)}</em>;
        return <code key={offset}>{part.slice(1, -1)}</code>;
      })}
    </p>)}
  </div>;
}
