# Interface Contracts — White-label Interview Foundation

## Common boundaries

- Keep the existing public `/entrevista#<token>`, panel entry `/admin`, and 0xAI
  avatar-only home at `/`. Treat the invite secret as sensitive and preserve the
  browser's existing binding. The browser posts the fragment token in the body
  or existing upload header. Issued links use the configured origin.
- Use same-origin state changes and private, no-store responses for accounts,
  candidate data, signed voice credentials and protected assets. Keep immutable
  built-in media separately cacheable. Company asset URLs resolve by authenticated
  company membership or narrowly scoped expiring access for one invite/session
  and one asset revision.
- Return structured error codes and field paths for 422 validation errors.
  Use 401 for an unauthenticated panel request and 403 for a disallowed action
  within an authorized company. Use a uniform 404 for rows outside the
  authorized context. Use 409 for stale edits, obsolete turns or conflicts, and
  410 for an expired or closed invitation on a new start.

## Operator and panel

| Surface | Request or actor | Result |
| --- | --- | --- |
| Operator provisioning command | Company slug and name, first admin email, approved provider and retention profile | Creates a company and issues an expiring activation token. Separate operator action registers an approved model and poster for its owner. |
| Account activation and login | One-use activation proof for a new account or verified session for existing account, then email/password sign-in | Issues a revocable same-origin recruiting session. Logout revokes the current session. |
| Company selector and team settings | User chooses a company from their memberships. An administrator grants or revokes recruiter access. | Every request rechecks membership. Company identity from the route is a selector only. |
| Presentation draft, preview and publish | Company administrator sends expected draft revision and editable appearance, media and voice keys | Returns validation errors or resolved configuration. Preview uses a neutral utterance in the approved voice. Publish produces an immutable revision. |
| Vacancy draft, question generation, preview, publish and close | Recruiter or administrator sends versioned job description, criteria, ordered questions and optional presenter choices | Returns the resolved preview or new published revision. AI-generated professional prompts become editable draft content. Closing the vacancy denies new starts. |
| Vacancy invite | Recruiter or administrator requests a nullable expiry for an open vacancy, or retrieves its current invite | Returns link, QR and expiry. Existing links point to the newest published revision for new starts. |
| Review and deletion | Recruiter or administrator asks for a company-scoped interview, authorized audio or review write. Company administrator can request deletion. | Returns pinned questions, criteria, saved answers, recordings, evidence status, suggested assessment and separate human review. Deletion immediately removes product access and schedules cleanup. |

Keep the existing admin action routes scoped when rendering historical data.
Recruiter accounts can work with all vacancies within their authorized company
in this release. Operator provisioning provides no application-side candidate
review privilege.

## Candidate interview

Use the existing endpoint for legacy payloads. A configurable request includes a
version discriminator and its current turn ID when acting on a turn. Derive
company, interview and effective revision from validated access each time.

| Operation | Meaning and result |
| --- | --- |
| State before claim | Returns public company and role presentation, notice and view version, availability and interview format summary. Omits unpublished content, private criteria, solutions and other sessions. |
| Claim | Requires contact email, invite, browser binding and the displayed notice/view version. An obsolete view returns 409 and refreshed public settings. Duplicate claims return the same pinned interview. |
| Ongoing state | Returns server time, current turn ID/ordinal, count, response mode, duration, public prompt, opened deadline, pending or terminal result and allowed actions. A reconnect presents the same question and effective presentation. |
| Voice credential | Requires an active authorized turn and its configured voice mapping. Returns a short-lived signed URL and only the current turn's safe context. A mock transport supplies equivalent room events for tests. Written-only rooms bypass microphone initialization. |
| Begin | Acknowledges readiness once playback ends or the written prompt is ready. Returns the single server deadline under concurrent requests. |
| Save, upload and finish | Draft writes carry a monotonic revision. Audio carries authorized turn, segment, part and sample range, with a capture manifest on finish. Acknowledgments distinguish stored duplicate, pending, saved, partial, unanswered and stale. Duplicate retries return the stored outcome. The UI advances only on durable completion. |
| Submission confirmation | Displays the completed candidate submission once the last response outcome is committed. Evaluation status is available to the authorized review panel separately. |

### Timing and media

The browser stops capture and mutes provider input on the cutoff or manual
finish. The server enforces the original deadline and a bounded 25-second
delivery-only window. Written retries reuse the frozen revision. Audio retries
reuse part keys and the original sample range. An exact retry returns its prior
acknowledgment. The server rejects inconsistent replays, fresh writes to finished
turns and excessive samples. Provider outages before readiness
display a retry state and preserve an unopened timer. A static avatar fallback
keeps the interview controls usable.

## Provider interactions

- Resolve approved voice by server catalog key and sign for its fixed-voice
  ElevenLabs agent and configured version. A fresh grant is used per oral
  turn or reconnect. Preserve voice binding while delivering the current
  saved prompt. Browser credentials carry no API key or unrelated job data.
- Transcribe stored applicant recordings under the selected data policy.
  Validate AI assessment against the pinned criteria and exact saved evidence.
  Pass job and answer content only to the provider operations that need it.
  Exclude candidate contact details, private links and secrets from provider
  requests and application diagnostics.
- When individual conversation deletion is required, accept provider identifiers
  verified through server-side issuance only. A deleted or expired interview
  cannot open new provider sessions or accept worker results.
