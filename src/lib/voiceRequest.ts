export const voiceInputRequest = 'flown:toggle-voice-input';

export function toggleVoiceInputFor(field: HTMLTextAreaElement) {
  field.focus();
  window.dispatchEvent(new CustomEvent(voiceInputRequest, { detail: field }));
}
