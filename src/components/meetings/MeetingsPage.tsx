import React from 'react';
import { Video } from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';
import './meetings.css';

export const MeetingsPage: React.FC = () => (
  <main className="flown-meetings min-w-0 flex-1 overflow-y-auto">
    <div className="flown-meetings-frame">
      <h1>Meetings</h1>
      <section className="flown-meetings-empty" aria-labelledby="meetings-soon-title">
        <span className="flown-meetings-icon"><Video aria-hidden="true" strokeWidth={1.75} /></span>
        <h2 id="meetings-soon-title">Meetings are coming to Flown</h2>
        <p>Start and join team meetings here, with notes linked to the grants, sites and tasks they cover. Until then, scheduled meetings stay on the calendar.</p>
        <a href="/calendar" onClick={(event) => followWorkspaceLink(event, '/calendar')}>Open calendar</a>
      </section>
    </div>
  </main>
);
