# Data Model — White-label Interview Foundation

## Company, identity, and presentation

| Entity | Fields | Ownership and invariants |
| --- | --- | --- |
| Company | ID, slug, display name, lifecycle, published presentation revision, policy revision | Unique slug. Stable ID for 0xAI. Opening a workspace requires an approved provider and retention profile. |
| Recruiting account | ID, normalized email, versioned salted password digest, status | Unique account email. Authentication records are accessible through the identity boundary. Candidate email is separate. |
| Membership | Company ID, account ID, role, status, updated timestamp | One active membership per company and account. Roles are administrator and recruiter. Revocation takes effect on the next authorization check. |
| Activation and login session | Token digest, expiry, consumed or revoked state, bound account or intended email, activation company and role | Single-use activation bound to the intended recipient. An existing account must authenticate before accepting a new membership. Sessions are independently revocable. |
| Company presentation revision | Company ID, revision ID, name, logo asset, palette, copy, logo and name visibility, avatar settings, default voice | Validated draft becomes an immutable published revision. Retain revisions referenced by interviews. Stable defaults seed the 0xAI presentation. |
| Avatar revision and asset | Owner, catalog key, version, renderer kind, model, poster, bounded settings, status | Shared built-ins are readable through the approved catalog. Commissioned assets have one company owner. Store validated immutable media bytes and digests. New selections require an active entry. |
| Voice revision and company approval | Internal voice key and revision, label, provider voice, agent and version references, preview audio, retention profile | Only approved active revisions can be selected. Provider references stay server-side. Withdrawn entries remain identifiable in history. |
| Data policy revision | Company ID, notice version and text, retention period or explicit legacy rule, provider profile, backup expiry rules | Store the approved revision with each new interview and record the notice version accepted. A company-wide deletion policy change can shorten existing retention, with an explicit re-evaluation job. |

## Vacancy, invitation, and interview

| Entity | Fields | Ownership and invariants |
| --- | --- | --- |
| Vacancy | Company ID, ID, lifecycle, draft version, current published revision | Lifecycle is draft, open, or closed. Editing a draft leaves the published revision available. Persist publication and pointer change atomically. |
| Vacancy revision | Company ID, vacancy ID and revision ID, title, job description, criteria, ordered questions, optional avatar and voice overrides | Immutable after publication. Validate 1–10 questions, at least one criterion, and 30–300 seconds per question. A question ID and a criterion ID are stable within the definition. |
| Question definition | Question ID, label, prompt source, approved prompt, response mode, duration, criterion IDs, optional earlier question and fallback, optional private riddle solution | The dependency targets an earlier compatible question in the same revision. Validate references when adding, reordering or publishing. Keep answer keys and rubric internals outside candidate responses. |
| Invite | Existing public invite ID, company ID, optional vacancy ID, hash, sealed share token, nullable expiry | New invites point to a vacancy, so an existing link follows new publication. A null vacancy denotes a legacy invitation. Preserve existing hashes and ciphertext. |
| Invite locator | Exact token hash, company ID, typed resource ID | Bootstrap-only lookup returns the minimum routing context. Keep entries consistent with invites and legacy standalone records in the write transaction. |
| Interview | Existing ID, company ID, invite/browser binding, flow version, effective revision references, resolved presentation, contact email, accepted notice, status, retain-until | At most one configurable interview per invite/browser. First claim pins the vacancy, policy and effective presentation versions and snapshots the resolved room settings. Claim and publication use consistent locking so the interview gets one coherent set of revisions. |
| Turn | Company and interview IDs, UUID, ordinal, definition key, rendered prompt, response mode, limit, opened-at/deadline, answer state, output fields | One turn per ordinal. Save the exact delivered wording before starting. Open once using database time. Mark submitted, partial, or unanswered before advancing. Pending delivery is a transient state. |
| Recording chunk and transcript | Company, interview and turn keys, segment, part or event ID, capture sequence and sample range when applicable, bytes or text | Idempotent segment/part or event keys. Deduplicate before storage. Preserve recording capture order across reconnects. Review reads require the parent interview's company. |
| Provider conversation | Company ID, interview and turn keys, server-verified provider conversation ID, provider revision, issued and deletion status | Created before returning the signed URL when retained vendor data requires deletion. Keys and URLs are never logged. |
| Suggestion and human review | Company/interview keys, assessment state, criterion ID, evidence turn ID and excerpt, reviewer ID, disposition, notes, timestamps | Only stored evidence for the pinned revision can score a criterion. Human disposition has its own attributed history. Legacy results and reviewer notes remain readable in their existing format. |
| Processing and deletion work | Company ID, interview ID, job kind, available-at, lease, attempts, outcome; minimal tombstone/verified provider IDs on purge | Unique work key per operation and interview or turn. Recheck active lease and interview after external work. Purged records remain inaccessible during provider cleanup and after a restore. |

Use the existing SQL tables for interview and capture data. Add explicit company
keys to dependent tables and reference tenant-qualified parents using composite
foreign keys. Keep the legacy stage key for existing clients and use a stable
turn UUID for configurable requests. Broaden numeric storage to ten stages
while validating each new request against its own descriptor. Scope the existing
uniqueness and similarity checks to legacy data so authored prompts can repeat
across sessions. Bound each new audio turn to 4.8 million 16 kHz mono samples
(9.6 MB), 12 capture segments, and 162 parts of at most two seconds. Enforce
the budget across segments and reduce the sample budget for shorter turns.

Draft definitions and immutable revisions can live as validated JSONB records
with relational company and parent references. Keep access, ownership, current
revision pointers, lookup and expiry fields relational. Use indexes starting
with company ID for lists, memberships, turns, expiry and worker scans. Index
invite digest and session digest for their narrow bootstrap lookups.

## States and transaction boundaries

| Operation | Required transition |
| --- | --- |
| Publish vacancy or brand | Validate references and expected draft version. In one transaction create an immutable revision and update the published pointer. |
| Open invite and claim | Read-only preflight returns public presentation and a notice/view version. Claim locks invite and vacancy, validates the latest notice/view version and current eligibility, then creates one bound interview. Retries return that interview. |
| Start question | Materialize prompt once, then set opened-at and deadline once when the prompt is ready. Enforce the server deadline under the turn lock. A retry returns the original values. |
| Save and advance | Accept writes from the bound session and current turn only. Reconcile audio parts or written revision, commit answer state, advance exactly once, and enqueue follow-up or assessment work in the same transaction. |
| Complete assessment | Commit validated findings and review availability separately from the candidate's submission. Provider retries retain the already-saved answers. |
| Delete interview | Disable access and worker claims first. Purge contact, answers, recordings, transcripts and assessment data. Keep a content-free deletion state and verified provider IDs only as needed for retries. |

## Legacy migration rules

1. Seed 0xAI, then backfill public invites, interviews and dependent rows to its
   stable company ID. Verify ownership, counts, valid token resolution and
   active deadlines before validating constraints.
2. Preserve existing flow versions 1 and 2, IDs, timestamps, review data,
   invitation cryptography, browser binding and audio segment keys.
   Legacy invitations keep their original flow on new claims.
3. Introduce version 3 behind a configurable-start switch. Default it to off
   until the tenant-aware app, worker, panel and runtime DB role are active.
   Any remaining migration, bootstrap or compatibility access uses narrowly
   granted credentials and explicit tenant behavior.
