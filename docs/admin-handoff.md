# Flown Ops admin handoff

This page is for whoever looks after ops.flown.org when Colin is away. Production runs on the Supabase project
`rquiihdtxelqkgnzisek` (Season Report Internal Ops). The frontend is the Vite app in this repository, served as a
single-page app (`vercel.json`).

## People

- **Invite:** go to Settings, then Administration, then Add staff member. The person gets an email, sets a password
  and lands on Home. Only admins see Administration, Test data and Slack reminders.
- **Check the invite worked:** with the new person signed in, open Home, Grants and Tasks, then create and finish
  one task. They should not see Administration.
- **Remove:** go to Settings, then Administration, and use Suspend (reversible) or Remove (permanent). The app will
  not let you suspend yourself or the last active admin.
- **Slack mentions:** add the person's Slack member ID under Settings, then Slack reminders.

## Voice input

In Chat, open **Message tools → Dictate message** to toggle the recorder. Set the in-app shortcut, hold-to-talk or toggle mode, and microphone under Preferences → General → Voice input. Escape cancels. Recording stops after one minute. Flown inserts at the original selection when the field is still editable and unchanged, and copies the result when clipboard access is allowed. It never submits the field.

English transcription uses the local Whisper Tiny model in a web worker. `npm run dev` and `npm run build` fetch checksum-verified model files into the ignored `public/models` directory (about 42 MB), using Hugging Face and ModelScope as mirrors. Microphone audio and transcripts stay in the browser. An HTTPS origin, microphone permission, and a browser that supports MediaRecorder and WebAssembly are required. The web shortcut only works while Flown is focused; OS-wide shortcuts and insertion into other apps require a future desktop companion.

## Jobs that run on their own (pg_cron)

| Job | When | What it does |
| --- | --- | --- |
| `flown-daily-housekeeping` | daily | Empties trash older than 30 days and expires lapsed gates |
| `flown-nightly-check` | nightly | Writes record counts to Backup status |
| `flown-slack-reminders` | 15:00 UTC (7:00 Pacific) | Posts overdue grant follow-ups and due tasks to Slack |
| `legal-deadline-reminders` | 15:00 UTC (7:00 Pacific) | Sends in-app notices for legal deadlines at each record's reminder days, and when overdue |

If Slack goes quiet, open Settings, then Slack reminders. It shows whether a webhook is set and what Slack answered
last time. "Send today’s reminders now" proves delivery on demand.

## Rules the database enforces

- A buy request or purchase over $250, or one with no amount, needs approval from someone other than the requester.
  The amount is set in `flown_purchase_approval_threshold()`.
- Test data is flagged `is_test` and hidden from everyone. Archive it from Settings, then Test data. Archiving never
  deletes anything.

## Backups and restore

- **Today:** in Library, Export everything downloads a ZIP of the records and files. Files over the cap are listed
  but not included. Library, then Backup status, logs each export and each nightly count.
- **Gap:** the Supabase organization is on the free plan, which keeps no restorable daily backups. Until the plan is
  upgraded (Pro adds daily backups), the ZIP is the only copy. Take one every week and store it in the team drive.
- **Restore drill:** after upgrading, restore the latest backup from the Supabase dashboard (Database, then
  Backups). Then sign in and check the grant and task counts against Backup status. Last successful drill:
  _not yet done_.

## Meetings

- Video runs on LiveKit Cloud. The `meeting-room` Edge Function (deployed with `--no-verify-jwt`; it checks staff sessions itself) issues 15-minute room tokens and handles the waiting room, admit and deny, mute, remove, lock, end and recording.
- Every meeting has a `join_code`. Anyone with `https://ops.flown.org/join/<code>` can open the join page without an account. Guests enter a name, then wait until the host admits them (unless the waiting room is turned off). Up to 25 people per room.
- Attendance is in `meeting_participants`, notes in `meeting_notes`, recordings in `meeting_recordings` and the private `meeting-recordings` storage bucket.
- Recording is off until you set the Edge Function secrets `RECORDING_S3_ACCESS_KEY` and `RECORDING_S3_SECRET_KEY` (Supabase Storage S3 access keys). `RECORDING_S3_REGION` and `RECORDING_S3_ENDPOINT` are optional.
- Before joining, open **Advanced device settings** to test speaker output or choose a camera background. Output selection requires browser support; the speaker test uses system output by default. Camera effects run locally through the LiveKit background processor and require a compatible browser. The room's connection indicator reflects LiveKit's local connection rating, not a guarantee of other attendees' connections. Live captions are not configured.

## Legal

- Legal lives at `/legal` and uses migration `20261217020000_flown_legal.sql` (applied). Every active staff member is a Legal member; guest accounts are refused by `legal_member()` (migration `20261217021000_legal_exclude_guests.sql`, applied). Restricted documents are visible only to their owner, people they grant, and admins; this is enforced by row-level security and storage policies, not by the screen.
- Files go in the private `legal-documents` bucket (50 MB per file). "Link from Files" points at an existing Files item instead of storing a second copy.
- Contracts moved from the CRM. `customer_contracts` is still the table, `/crm/contracts` redirects to `/legal/contracts`, and the in-house e-signature suite does the signing. `create-contract-signature-link` and `sign-contract-public` check access with `legal_contract_access()`. No outside e-signature service or credentials are needed.
- Compliance is never marked compliant automatically. Only `legal_review_requirement()` can set it, and it records who verified it and when. IP disclosure steps, held records (which cannot be deleted while a hold is active) and hold release reasons are enforced by triggers.
- The audit log is append-only and hash-chained. Activity & Audit Log, then "Verify integrity", checks the chain. Audit labels can show the title of a restricted document to other Legal members.
- Legal deadlines appear in the main Calendar as their own layer, and in Insights.
- The Legal Assistant is the `legal-assistant` Edge Function (deployed with `--no-verify-jwt`; it checks Legal membership itself). It uses the existing `AZURE_OPENAI_*` secrets, reads only what the caller can read, sends restricted documents only when the person attaches them and confirms, and logs that access. Its answers are labelled Verified, From internal records or AI suggestion. It cannot approve, sign, certify or file anything, and the general Agent cannot read Legal records.
- No contract template text ships with Legal. Add templates in Contracts, then Templates, once a lawyer has approved the wording.
- Content search covers text from PDF and text uploads. Scanned images are not read (no OCR).

### Make

- Make lives at `/make`. It uses the existing engineering project, review, task and inventory records; their older entry points redirect to Make. Apply `20261217140000_flown_make.sql` before deploying the frontend. The migration is not applied yet.
- Active staff can read Make by default; guests cannot. Assign write roles in **Make → Manage Make Access**. Make roles do not restrict access to individual projects. A separate authorized reviewer must approve submitted design/BOM revisions and purchase requests. Production jobs pin an approved BOM revision; production completion requires a passed inspection.
- Upload files from a Make file record. Uploads are limited to 50 MB and live in the private `make-files` bucket. Registered versions are readable by active staff and cannot be replaced from the app. Existing Flown Files links keep their original permissions. STL preview supports files up to 12 MB; PDF and selected images can also be previewed, while other formats download only. An upload that succeeds before its version registration fails may leave an unlinked object; reconcile those in storage before removing anything.
- Work orders track work and sign-off; Make never sends machine or aircraft commands. Calendar links to the original Make job, work order, test or maintenance record. BOM and record exports support CSV and the browser's print-to-PDF workflow. Engineering Assistant currently offers record search, not AI.

## Pending database updates (need approval)

These migrations are in the repo but not applied to production (checked against the live schema, Dec 17 2026). Each is independent; apply one at a time after review. Until then the app shows Members a plain preview screen and labels the launcher tile **Preview**. Admins see the file name on that screen.

| App | Migration | Missing in production | What Members see now |
|---|---|---|---|
| CRM | `20261217090000_crm_pipelines.sql` | `crm_opportunities`, `crm_opportunity_contacts`, `crm_contacts.lifecycle`, `customer_contracts.opportunity_id` | “CRM is in preview” with links to Organizations and contacts, Support and Grants |
| Make | `20261217140000_flown_make.sql` | `make_roles`, `make_access()` and the Make record tables | “Make is in preview” with links to the field operations pages (Stations, Station designs, Builds, Machines, Monitoring, Field tests, Aircraft, Compliance) |
| Chat | `20261216010000_chat_activity.sql` | `chat_unread_counts()`, `chat_thread_counts()`, `chat_mark_read()`, `chat_report_typing()` | “Unread counts unavailable” with a retry; mark-as-read and typing indicators fail. The migration also adds a typing policy on `realtime.messages`; check it is not already there first. |

Production migration history uses different version numbers from the repo files, so verify objects (`to_regclass`, `to_regprocedure`) rather than `migration list`. There is no staging project; test writes have only been run against local fixtures.

## Deploying

1. Run `npm run check`. Types, lint, tests and the build must all pass.
2. Database changes go in `supabase/migrations/`. Apply them before deploying the frontend that needs them.
   - **Agent:** migrations `20261216231616_agent_workspace.sql` and `20261217005357_agent_conversation_archive.sql` (adds `agent_conversations.archived_at` for the chat Archive action) are applied. Deploy `supabase/functions/agent` with `_shared/agent.ts` and `_shared/cors.ts`. The function authenticates the signed-in user and checks their own workspace records. Chat uses `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY` and `AZURE_OPENAI_DEPLOYMENT` (or the optional `AZURE_OPENAI_AGENT_DEPLOYMENT`). Image generation additionally needs an Azure image deployment and `AZURE_OPENAI_IMAGE_DEPLOYMENT`; live voice needs a `gpt-realtime` deployment and `AZURE_OPENAI_REALTIME_DEPLOYMENT`. Without those optional deployments, the UI reports that the feature is not configured. Generated images are stored in the private `agent-files` bucket.
3. After every deploy, spend two minutes checking on a phone and a laptop:
   - **Agent:** open `/agent`, start a chat, refresh and check that its history remains. Verify chat responses with the configured Azure deployment. Image generation and live voice require their respective Azure deployments above; confirm unavailable capabilities are identified instead of appearing to succeed.
   - **Navigation:** The Flown logo opens Home. The app selector lists Chat, Meetings, and Calendar separately, but not Home. Help and bug reporting are in the top-bar profile menu.
   - **Finance:** Finance in the app selector opens `/finance` for users with Finance access. The new accounts, cards, ledger, invoices, bills, reports, and tax prep are UI demos; balances are samples and drafts never submit anything or persist after leaving Finance. The Grants, Budget records, and Donations links open their existing workspace modules when visible. No Stripe, bank, or filing service is connected.
   - **CRM:** CRM in the app selector opens `/crm` for users with Customers access. It needs migration `20261217090000_crm_pipelines.sql`; until it is applied the CRM shows a database-update notice. It keeps using the existing companies, contacts and activity, and adds opportunities in four pipelines (customers and pilot sites, sponsors and in-kind, grant funders, partners), each with its own stages, a stage stepper, pipeline-specific details and stakeholders. Stage changes are logged to activity automatically. Converting a lead makes it an active contact and the primary contact on a new opportunity. Grant opportunities can link to a grant record; contracts can link to the opportunity they close. Support opens inside the CRM; Contracts moved to Legal. Edit needs Customers edit; deleting companies needs manage. The old `/customers/organizations` and `/wildfire/opportunities` pages still work by URL.
   - **Home:** The Operations banner opens station deployments. Needs attention puts overdue items first and shows the owner and next step. The grant count opens Grants; the overdue follow-up count opens its filtered list.
   - **Grants** opens on All, with every grant counted. Open one grant and check that it shows its next action.
   - **Tasks** loads, and the discipline filter narrows the list. Open one task.
   - **Chat** puts direct messages before channels and keeps pinned chats in an avatar strip. Use the conversation or message menu to pin and unpin. Message pins are accessible from the pin button in the conversation header. Pins, channel favorites, and channel order are personal and saved per account in the current browser. On a phone, open a channel and a direct message, and use the back button to return to the list. With two accounts, check unread counts, typing, a formatted threaded reply, and a reaction. Search for the reply in its conversation and open it from the results. Send a message with a small attachment and open the file as another member. Attachments are private and limited to 20 MB per file.
4. If any check fails, redeploy the previous build and write down what broke.

## What lives outside the app

- **Slack:** conversation and reminders
- **Hack Club:** money
- **Google Drive or Dropbox:** CAD, imagery, footage and any large file
- **GitHub:** code
- **Onshape:** CAD
- **One shared password manager:** team logins
## Brand setup

Brand opens at `/brand`. Active members and admins can work on drafts, approve a publish or schedule action, and reply. Only active admins can authorize or disconnect providers. The app does not create test accounts or publish on connection.

1. Apply `20261217150000_flown_brand.sql` and deploy the `brand` Edge Function using the repository configuration. Its public OAuth callback is `https://<project-ref>.supabase.co/functions/v1/brand` unless `BRAND_REDIRECT_URI` is supplied. The function validates authenticated callers itself and validates one-time callback state for OAuth.
2. Register each provider's developer app and add the exact callback URI. Set `BRAND_TOKEN_KEY` to a base64-encoded random 32-byte key and each provider's `BRAND_<PROVIDER>_CLIENT_ID` and `BRAND_<PROVIDER>_CLIENT_SECRET` in Edge Function secrets, not in source or browser configuration. Keep a secure backup of the encryption key; replacing it without migrating ciphertext requires reconnecting accounts. Set `SITE_URL` to the intended Flown deployment.
3. Configure X OAuth 2.0 user authorization with read/write and `offline.access`; enable the YouTube Data API and authorize a channel owner; configure LinkedIn Community Management and set `BRAND_LINKEDIN_ORGANIZATION_ID` and `BRAND_LINKEDIN_API_VERSION`; configure Instagram Login for a professional account and set `BRAND_INSTAGRAM_API_VERSION`. Confirm the actual scopes and access tier in each provider console before connecting. Keep `BRAND_YOUTUBE_PUBLIC_UPLOADS` off until the Google project is approved for the intended visibility.
4. To enable scheduled publishing, configure a recurring HTTPS `POST` to the function with JSON `{"action":"worker"}` and the `x-brand-worker-secret` header. Store the secret in the scheduler credential store and as `BRAND_WORKER_SECRET` on the function, and set `BRAND_SCHEDULING_ENABLED=true`. Each invocation claims at most one due delivery. Run at least once per minute and monitor backlog and failures. Future schedules require a worker heartbeat within three minutes. A timed-out send is marked uncertain rather than retried; verify the original platform before making a replacement post.

Current scope: X and LinkedIn text/links, Instagram JPEG feed posts, and YouTube MP4 uploads subject to privacy settings. The private Brand media bucket accepts JPEG, PNG, WebP, MP4, and PDF up to 20 MiB; only the formats above are sent to providers. Manual account refresh covers available X, YouTube, and Instagram snapshots and comments on up to five recent Brand-published YouTube or Instagram posts (up to 50 comments each). No pre-Brand history, DMs, likes/moderation, X/LinkedIn inbox, LinkedIn analytics, AI writing, or weekly digests are included. Delivery alerts are limited to failures detected during a publishing attempt; check delivery history for worker timeouts. Contacts use existing CRM permissions. Provider setup and real sends must be validated before rollout.
