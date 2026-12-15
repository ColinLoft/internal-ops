import React from 'react';
import { Mail } from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';
import './email.css';

export const EmailPage: React.FC = () => (
  <main className="flown-email min-w-0 flex-1 overflow-y-auto">
    <div className="flown-email-frame">
      <h1>Email</h1>
      <section className="flown-email-empty" aria-labelledby="email-soon-title">
        <span className="flown-email-icon"><Mail aria-hidden="true" strokeWidth={1.75} /></span>
        <h2 id="email-soon-title">Team email is coming to Flown</h2>
        <p>Read and send team email here, linked to the grants, contacts and sites it is about. Until then, shared customer email stays in Support.</p>
        <a href="/customers/support" onClick={(event) => followWorkspaceLink(event, '/customers/support')}>Open customer support</a>
      </section>
    </div>
  </main>
);
