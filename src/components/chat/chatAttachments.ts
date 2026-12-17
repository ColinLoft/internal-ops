import { supabase } from '../../lib/supabase';
import type { Attachment } from '../../types/chat';

export const CHAT_FILE_LIMIT = 20 * 1024 * 1024;
export const canPreviewChatImage = (attachment: Attachment) =>
  Boolean(attachment.storagePath && /\.(avif|gif|jpe?g|png|webp)$/i.test(attachment.name));
export const CHAT_ATTACHMENT_BUCKET = 'message-attachments';

export async function uploadChatAttachment(file: File, ownerId: string, targetId: string, messageId: string): Promise<Attachment> {
  const id = crypto.randomUUID();
  const name = file.name;
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-180);
  const storagePath = `${ownerId}/${targetId}/${messageId}/${id}-${safeName}`;
  const { error } = await supabase.storage.from(CHAT_ATTACHMENT_BUCKET).upload(storagePath, file, {
    contentType: file.type || 'application/octet-stream',
  });
  if (error) throw new Error(`Could not attach "${name}": ${error.message}`);
  return { id, name, type: 'file', size: `${Math.max(1, Math.ceil(file.size / 1024))} KB`, url: '', storagePath, storageBucket: CHAT_ATTACHMENT_BUCKET };
}

async function signedAttachmentUrl(attachment: Attachment, download: boolean) {
  if (!attachment.storagePath) throw new Error('This attachment has no stored file.');
  const bucket = attachment.storageBucket || CHAT_ATTACHMENT_BUCKET;
  if (bucket !== CHAT_ATTACHMENT_BUCKET && bucket !== 'channel-attachments') throw new Error('This attachment has an unsupported storage location.');
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(attachment.storagePath, 60, download ? { download: attachment.name } : undefined);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}

export const previewChatImage = (attachment: Attachment) => signedAttachmentUrl(attachment, false);

export async function downloadChatAttachment(attachment: Attachment) {
  let href: string;
  if (attachment.storagePath) href = await signedAttachmentUrl(attachment, true);
  else {
    try { href = new URL(attachment.url).href; }
    catch { throw new Error('This attachment has no valid download link.'); }
    if (!href.startsWith('https:')) throw new Error('This attachment has no secure download link.');
  }
  const link = document.createElement('a');
  link.href = href;
  link.download = attachment.name;
  if (!attachment.storagePath) link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();
}
