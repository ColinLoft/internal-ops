import { Fragment } from 'react';

export const chatFormats = {
  bold: ['**', 'bold text'],
  italic: ['_', 'italic text'],
  code: ['`', 'code'],
} as const;

export function ChatMessageText({ text, deleted }: { text: string; deleted?: boolean }) {
  return <div className={`chat-message-text${deleted ? ' chat-deleted' : ''}`}>
    {text.split(/\r?\n(?:[ \t]*\r?\n)+/).map((paragraph, index) => <p key={index}>
      {paragraph.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|(?<![\p{L}\p{N}])_[^_\n]+_(?![\p{L}\p{N}]))/u).map((part, offset) => {
        if (offset % 2 === 0) return <Fragment key={offset}>{part}</Fragment>;
        if (part.startsWith('**')) return <strong key={offset}>{part.slice(2, -2)}</strong>;
        if (part.startsWith('_')) return <em key={offset}>{part.slice(1, -1)}</em>;
        return <code key={offset}>{part.slice(1, -1)}</code>;
      })}
    </p>)}
  </div>;
}
