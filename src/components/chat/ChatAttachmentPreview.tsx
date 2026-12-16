import { useEffect, useState } from 'react';
import { FileText, X } from 'lucide-react';

export function ChatAttachmentPreview({ file, disabled, onRemove }: { file: File; disabled: boolean; onRemove: () => void }) {
  const [preview, setPreview] = useState<{ file: File; url: string }>();
  useEffect(() => {
    if (!/^image\/(avif|gif|jpeg|png|webp)$/.test(file.type) || typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(file);
    setPreview({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const size = file.size >= 1024 * 1024 ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.ceil(file.size / 1024)} KB`;
  return <li className="chat-attachment-preview">
    {preview?.file === file ? <img src={preview.url} alt="" onError={() => setPreview(undefined)} /> : <FileText aria-hidden="true" />}
    <div className="min-w-0"><p className="truncate" title={file.name}>{file.name}</p><p className="chat-meta">{size}</p></div>
    <button type="button" aria-label={`Remove ${file.name}`} disabled={disabled} onClick={onRemove} className="chat-control"><X /></button>
  </li>;
}
