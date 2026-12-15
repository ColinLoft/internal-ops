type VoiceTarget = (text: string) => boolean;

export function captureVoiceTarget(element: Element | null): VoiceTarget | undefined {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    if (element.readOnly || element.matches(':disabled') || (element instanceof HTMLInputElement && !['text', 'search', 'url', 'tel', 'email'].includes(element.type))) return;
    const { value, selectionStart, selectionEnd } = element;
    const start = selectionStart ?? value.length;
    const end = selectionEnd ?? start;
    return (text) => {
      if (!element.isConnected || element.readOnly || element.matches(':disabled') || element.value !== value) return false;
      const next = value.slice(0, start) + text + value.slice(end);
      if (element.maxLength >= 0 && next.length > element.maxLength) return false;
      const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, next);
      if (element.selectionStart !== null) element.setSelectionRange(start + text.length, start + text.length);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    };
  }
  if (!(element instanceof HTMLElement) || !element.isContentEditable) return;
  const selection = document.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0).cloneRange();
  if (!element.contains(range.commonAncestorContainer)) return;
  const original = element.innerHTML;
  return (text) => {
    if (!element.isConnected || !element.isContentEditable || element.innerHTML !== original || document.activeElement !== element) return false;
    selection.removeAllRanges();
    selection.addRange(range);
    return document.execCommand('insertText', false, text);
  };
}

export function reserveVoiceClipboard(text: Promise<string>): Promise<boolean> | undefined {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return;
  try {
    const content = text.then((value) => new Blob([value], { type: 'text/plain' }));
    // Keep cancellation handled even if the browser rejects before consuming the item.
    void content.catch(() => {});
    return navigator.clipboard.write([new ClipboardItem({ 'text/plain': content })]).then(() => true, () => false);
  } catch (error) {
    console.warn('Async clipboard write unavailable:', error);
    return;
  }
}

export async function copyVoiceText(text: string) {
  if (!navigator.clipboard?.writeText) return false;
  try { await navigator.clipboard.writeText(text); return true; }
  catch { return false; }
}
