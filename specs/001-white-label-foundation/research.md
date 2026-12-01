# Research — White-label Interview Foundation

## 1. Tenant boundary and recruiting accounts

**Decision** — Keep the existing PostgreSQL database and add a company scope to
owned data. Use permission checks in server services, composite tenant foreign
keys, and row-level security (RLS) on tenant tables. Run requests and company
worker work in transactions with a local company context and a non-owner
`NOBYPASSRLS` runtime role. Use a separate migrator credential. Grant only narrow,
parameterized lookups to resolve an account session, an exact invite hash, or
non-sensitive company IDs for worker discovery.

Use operator-issued, expiring activation links for initial administrators and
administrator-issued links for recruiters. Reuse token, cookie, origin and rate
limit primitives. Store salted, versioned asynchronous scrypt password hashes
and hashes of opaque revocable session tokens. Check active membership and its
role on every request. Keep the operator's provisioning command outside the
company panel.

**Rationale** — The existing admin cookie identifies no person and current admin
queries span the full database. The Compose Postgres account also owns the
application tables. Enabling RLS alone with that credential leaves the boundary
unenforced. A transaction-local context keeps pooled connections from carrying
authority into a different request. Named accounts support attribution and
membership revocation without a separate identity vendor. [PostgreSQL row security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) · [PostgreSQL configuration functions](https://www.postgresql.org/docs/17/functions-admin.html) · [Node.js crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback)

**Alternatives considered** — A schema or database per company complicates
migration and operations. Application-only filtering leaves each query as the
sole access boundary. Hosted sign-in adds an external dependency for the
operator-led pilot.

## 2. Published configuration and existing links

**Decision** — Persist immutable brand and vacancy revisions, and bind their
effective values at a candidate's first claim. Resolve new public invitations
read-only until claim, which atomically selects the published vacancy and brand,
verifies the notice version shown, and binds the browser to one interview.
Resolve an existing session before evaluating restrictions on new starts.

Backfill all existing records into a stable 0xAI company. Preserve the fragment
URL, invitation hashes and encrypted secrets, `SESSION_SECRET`, browser cookie,
existing deadlines, and both legacy flow versions. New configurable interviews
use flow version 3. Move shared data paths behind tenant checks before creating
any other company. Restrict the legacy prompt, scenario and riddle uniqueness and
availability queries to legacy records, and allow repeated published prompts in
configurable flows.

**Rationale** — Existing public-invite lookup creates pending interviews on state
requests. The current database also constrains stage numbers and globally
deduplicates prompt text. Those behaviors conflict with versioned publication
and the same prompt being asked of several candidates. Backfilling ownership
without regenerating invitations and deadlines preserves existing entry points.

**Alternatives considered** — Copying the legacy flow once per tenant duplicates
rules. Upgrading in-flight interviews to a new sequence changes their questions
and deadlines. Separate tenant-specific URLs are unnecessary for the initial
shared-link experience.

## 3. Timed turns and recovery

**Decision** — Give each new turn a stable ID, ordinal, response mode, duration
and criterion references. Resolve and save the exact prompt before delivery.
Generate reusable professional questions from the job description and criteria
in the draft workflow and save approved text. Materialize dependent follow-ups
from the earlier saved response, with a published standalone fallback.

Reuse database-owned deadlines and the existing 25-second delivery grace. For
new oral turns, use mono PCM16 at 16 kHz with two-second chunks, a monotonic
sample range per capture segment, and an idempotent upload and finish manifest.
Drive both local capture and the live microphone track from the same cutoff.
Persist the result or a durable partial or unanswered outcome before advancing.
Run evaluation after candidate submission with its own retry state.

**Rationale** — The existing 0.8-second chunk size and 180-part cap cover about
144 seconds per segment. Five minutes at 48 kHz consumes 28.8 MB and exceeds
the current 22 MB per-turn limit. Canonical audio takes 9.6 MB for a full
five-minute turn before small storage overhead. The server can enforce the
deadline, grace window and sample budget, while the browser enforces the
capture cutoff. Offline retries cannot provide independent proof of a browser's
capture time. Current browser integration runs the simulated legacy room, so
new configurable flows need a deterministic test transport for the live room.

**Alternatives considered** — Raising the existing caps keeps high sample-rate
storage costs and the fixed stage assumptions. Replacing the recorder with an
entirely new service adds infrastructure to the current persistent upload path.

## 4. Real-time voice selection and provider data

**Decision** — Each approved voice maps to a server-managed, authenticated,
fixed-voice ElevenLabs agent configuration, pinned to a provider version when
supported. Derive the mapping from the interview snapshot. Request a short-lived
signed URL on the server. Keep browser voice overrides disabled and pass only
bounded content for the current turn. Use the selected voice for a fixed sample
in the admin preview. A written-only interview can play an optional prompt
through server-side TTS and runs without opening the microphone SDK session.

Disable provider-side call audio saving and configure transcript retention under
the company's approved provider profile. Apply per-agent Zero Retention Mode
where available. When a profile permits retained provider conversations and
requires individual deletion, bind the provider's server-issued conversation ID
to the local session before disclosing the single-use URL. Verify how the
provider conveys that ID in staging. If the ID cannot be verified, use a
verified non-retaining profile or block activation for that profile. Use STT
zero-logging where the account supports it and keep Responses requests
`store:false`. Check the actual provider entitlements and retention for each
processing path before activation. [ElevenLabs signed URLs](https://elevenlabs.io/docs/api-reference/conversations/get-signed-url) · [Agent overrides](https://elevenlabs.io/docs/eleven-agents/customization/personalization/overrides) · [Audio saving](https://elevenlabs.io/docs/eleven-agents/customization/privacy/audio-saving) · [Agent retention](https://elevenlabs.io/docs/eleven-agents/customization/privacy/retention) · [Agent Zero Retention Mode](https://elevenlabs.io/docs/eleven-agents/customization/privacy/zrm) · [Speech-to-text controls](https://elevenlabs.io/docs/api-reference/speech-to-text/convert) · [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)

**Rationale** — The installed SDK supports a browser-supplied voice override
when the agent allows it. A fixed-voice signed agent keeps the approved voice
selection with the server and avoids global voice changes. Provider-side audio
saving, transcripts, speech-to-text logs and OpenAI abuse-monitoring retention
are independent lifecycle controls. Interview recordings for reviewers come
from the app's own capture and storage.

**Alternatives considered** — Browser TTS overrides trust the browser's chosen
voice. Updating a shared agent per candidate introduces races. Processing
entirely through a custom voice gateway adds latency and infrastructure.

## 5. Branding assets and 3D presenter

**Decision** — Use a typed presentation descriptor and CSS variables for the
room theme, with fixed accessible control tokens and required notice copy.
Keep the procedural Sphinx and supply a distinct bundled model. Use the existing
Three.js package to load operator-approved, self-contained GLB assets with a
`jawOpen` morph target and a fallback image. Reuse playback-aligned mouth cues
and the existing output-level smoothing. Store bounded, immutable assets in
PostgreSQL for this release, and serve company media through scoped access
checks. Reject external resource references in approved models. [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html) · [Three.js Mesh](https://threejs.org/docs/pages/Mesh.html)

**Rationale** — The Sphinx renderer already uses synced audio and reduced-motion
handling. A narrow descriptor supports a second renderer and tenant-owned
assets without publishing arbitrary CSS, scripts or external asset requests.
Immutable media keeps a started session's published appearance available.

**Alternatives considered** — A general-purpose theme or 3D editor expands this
release substantially. A new object store can follow measured asset and
recording growth after the bounded pilot.

## 6. Evaluation and deletion

**Decision** — Validate structured AI suggestions against pinned criterion IDs,
turn IDs, and saved excerpts. Track unavailable or insufficient evidence
separately from assessment. Store the reviewer and decision separately from
suggestions and any historical scores. Limit job and user input to the company's
authorized work and use no provider-side tools for the evaluation.

Require a retention profile during onboarding. Mark data inaccessible before
an explicit or scheduled purge, remove local records and media through a
company-scoped retryable job, and retain only operational audit codes and the
minimal IDs needed to complete verified provider deletion. Include expiry of the
browser retry queue and backups, and reapply deletion records before a restore
is served.

**Rationale** — Current evaluation criteria and turn indices are fixed. Stable
evidence references support different vacancies and preserve human review after
edits. In-flight worker writes must recheck the interview before persisting so
deleted data stays inaccessible.

**Alternatives considered** — Reusing the legacy fixed scorecard would constrain
new roles. Keeping candidate content in deletion or monitoring logs would make
the retention policy incomplete.
