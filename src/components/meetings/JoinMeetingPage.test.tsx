// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JoinMeetingPage } from './JoinMeetingPage';

const calls = vi.hoisted(() => ({ list: [] as { action: string; body: Record<string, unknown> }[], replies: {} as Record<string, unknown> }));
const media = vi.hoisted(() => ({
  audio: {
    mute: vi.fn(() => Promise.resolve()),
    unmute: vi.fn(() => Promise.resolve()),
    stop: vi.fn(),
    restartTrack: vi.fn(() => Promise.resolve()),
  },
}));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
    functions: {
      invoke: (_name: string, { body }: { body: Record<string, unknown> }) => {
        const { action, ...rest } = body as { action: string };
        calls.list.push({ action, body: rest });
        return Promise.resolve({ data: calls.replies[action] ?? {}, error: null });
      },
    },
  },
}));
vi.mock('./meetingDevices', () => ({
  openMicrophone: () => Promise.resolve(media.audio),
  openCamera: () => Promise.resolve(null),
  supportsSpeakerSelection: () => false,
  setMeetingBackground: () => Promise.resolve(true),
}));
vi.mock('./MeetingRoom', () => ({ MeetingRoom: () => <p>In the room</p> }));

const meeting = {
  id: 'm1', topic: 'Ridge ranch site review', joinCode: 'abc-defg-hjk', hostName: 'Colin Loftus', hostAvatar: '',
  startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString(), durationMinutes: 60,
  timeZone: 'America/Los_Angeles', needsPasscode: true, waitingRoom: true, locked: false, live: true, ended: false,
  chatEnabled: true, hostVideo: true, participantVideo: true,
};

let root: Root;
let container: HTMLDivElement;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const type = (element: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  calls.list = [];
  media.audio.mute.mockClear();
  media.audio.unmute.mockClear();
  media.audio.stop.mockClear();
  calls.replies = { lookup: { meeting, viewer: null }, join: { participantId: 'p1', secret: 's3cret', status: 'waiting' } };
  sessionStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('JoinMeetingPage', () => {
  it('lets a guest ask to join with their name and passcode, then waits for the host', async () => {
    await act(async () => { root.render(<JoinMeetingPage code="abc-defg-hjk" />); });
    await flush();

    expect(container.querySelector('h1')?.textContent).toBe('Ridge ranch site review');
    expect(container.textContent).toContain('Hosted by Colin Loftus');
    expect(container.textContent).toContain('Your camera is off');
    expect(container.querySelector('summary')?.textContent).toContain('Advanced device settings');
    const backgrounds = [...container.querySelectorAll('select')].find((select) => select.querySelector('option[value="blur"]'));
    expect(backgrounds?.disabled).toBe(true);
    const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(submit?.textContent).toBe('Ask to join');

    await act(async () => { submit?.click(); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Enter your name');
    expect(calls.list.some((call) => call.action === 'join')).toBe(false);

    await act(async () => {
      type(container.querySelector<HTMLInputElement>('#join-name')!, 'Ana Ruiz');
      type(container.querySelector<HTMLInputElement>('#join-passcode')!, '123456');
    });
    await act(async () => { container.querySelector<HTMLButtonElement>('button[type="submit"]')?.click(); });
    await flush();

    expect(calls.list.find((call) => call.action === 'join')?.body).toMatchObject({ code: 'abc-defg-hjk', name: 'Ana Ruiz', passcode: '123456' });
    expect(container.textContent).toContain('Waiting for the host to let you in');
    expect(JSON.parse(sessionStorage.getItem('flown-meeting:abc-defg-hjk') || '{}')).toMatchObject({ participantId: 'p1', secret: 's3cret' });
  });

  it('says when a link does not match a meeting', async () => {
    calls.replies.lookup = undefined as unknown as object;
    vi.spyOn(await import('../../lib/supabase').then((module) => module.supabase.functions), 'invoke').mockResolvedValueOnce({
      data: null,
      error: Object.assign(new Error('not found'), { context: new Response(JSON.stringify({ error: 'This meeting does not exist or was cancelled.' }), { status: 404 }) }),
    } as never);
    await act(async () => { root.render(<JoinMeetingPage code="abc-defg-hjk" />); });
    await flush();
    expect(container.querySelector('h1')?.textContent).toBe('We could not find that meeting');
    expect(container.textContent).toContain('This meeting does not exist or was cancelled.');
  });

  it('mutes and unmutes the actual preview microphone track', async () => {
    await act(async () => { root.render(<JoinMeetingPage code="abc-defg-hjk" />); });
    await flush();
    const mute = container.querySelector<HTMLButtonElement>('[aria-label="Mute microphone"]');
    expect(mute?.disabled).toBe(false);

    await act(async () => { mute?.click(); });
    expect(media.audio.mute).toHaveBeenCalledOnce();
    expect(container.querySelector('[aria-label="Unmute microphone"]')).not.toBeNull();

    await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Unmute microphone"]')?.click(); });
    expect(media.audio.unmute).toHaveBeenCalledOnce();
    expect(container.querySelector('[aria-label="Mute microphone"]')).not.toBeNull();
  });
});
