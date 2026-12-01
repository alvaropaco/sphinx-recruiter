---
description: "Implementation tasks for the white-label interview foundation"
---

# Tasks: White-label Interview Foundation

**Input**: [Specification](spec.md), [implementation plan](plan.md), [research](research.md), [data model](data-model.md), [interface contracts](contracts/interfaces.md), and [validation guide](quickstart.md)

**Tests**: The specification's required verification and the constitution govern test coverage. For each story, write its regression and contract tests before implementing the corresponding behavior.

**Organization**: Tasks are ordered by dependency. `[P]` marks tasks that can run together after the listed prerequisites. `[USn]` identifies the corresponding user story. Paths are relative to the repository root.

## Phase 1: Setup

**Purpose** — Establish the baseline and reusable integration fixtures.

- [X] T001 Run the baseline tests, build and disposable PostgreSQL integration suite from `package.json`; use the commands in `specs/001-white-label-foundation/quickstart.md` and record the starting results.
- [X] T002 [P] Add disposable PostgreSQL fixture helpers for applying migrations 001–007, seeding valid legacy links, an active interview and a completed review with audio in `tests/helpers/postgres.mjs` and `tests/fixtures/legacy-data.mjs`.
- [X] T003 [P] Extract reusable test server startup and shutdown, cookie handling, and browser-context helpers from `tests/integration.mjs` into `tests/helpers/application.mjs` and `tests/helpers/white-label.mjs`, keeping the existing integration entry point working.

## Phase 2: Foundational

**Purpose** — Make legacy traffic tenant-aware and define the shared boundary before company onboarding.

- [X] T004 [P] Add the upgrade regression in `tests/legacy-upgrade.mjs` for the avatar-only home, valid version 1 and 2 links, bound session and deadline, historical review and original recording.
- [X] T005 [P] Add direct database role and pool-reuse tests in `tests/company-scope.mjs` for the restricted runtime account, cross-company reads and writes, and missing or cleared company context.
- [X] T006 Add company ownership, retention policy, stable 0xAI backfill, tenant-qualified foreign keys, scoped indexes and table policies in `db/migrations/008_company_scope.sql`. Preserve legacy IDs, hashes and deadlines and backfill the invite locator. Add narrowly granted exact-digest lookup and worker company discovery functions. Apply [data model](data-model.md) constraints for `Company.ID`, `Company.slug`, `Company.display name`, `Company.lifecycle`, `Company.policy revision`, `Data policy revision.Company ID`, `Data policy revision.notice version and text`, `Data policy revision.retention period or explicit legacy rule`, `Data policy revision.provider profile`, `Data policy revision.backup expiry rules`, `Invite.Existing public invite ID`, `Invite.company ID`, `Invite.hash`, `Invite.sealed share token`, `Invite.nullable expiry`, `Invite locator.Exact token hash`, `Invite locator.company ID`, `Invite locator.typed resource ID`, `Interview.Existing ID`, and `Interview.company ID`.
- [X] T007 Separate migrator and non-owner, NOBYPASSRLS runtime credentials in `scripts/migrate.mjs`, `Dockerfile`, `compose.yaml`, and `.env.example`. Preserve checksums and the advisory lock. Default configurable starts and external company provisioning to disabled.
- [X] T008 Add transaction-local company context and least-privilege invite-locator and worker company discovery in `lib/db.ts` using the grants from T006. Verify context resets on rollback and pool reuse.
- [X] T009 Scope legacy candidate and upload paths in `lib/public-invites.ts`, `lib/interviews.ts`, and `app/api/interview/route.ts`; preserve fragment tokens, browser binding, deadlines, scenario/riddle allocation and flow versions 1–2.
- [X] T010 Extract company-scoped legacy lists, details, audio, invite sharing, review writes and retry queries into `lib/admin-interviews.ts`, keeping the existing query shapes available to the panel.
- [X] T011 Apply per-company scope to legacy worker discovery, expiry, processing and retry in `lib/worker.ts`; keep version 3 out of the legacy dispatcher.
- [X] T012 Define reusable presentation and vacancy-facing presenter choice types, with Sphinx and the current 0xAI default values, in `lib/presentation-schema.ts`. Keep provider references server-only and give later stories the same resolved presentation shape.

**Checkpoint** — An upgraded 0xAI database passes ownership and compatibility checks. The current application origin, invite secrets and browser binding carry through the cutover.

## Phase 3: User Story 1 — Private company workspaces (P1)

**Goal** — Onboard companies and give named administrators and recruiters scoped access.

**Independent test** — Onboard two companies. Verify each authorized role can act within its company, and direct cross-company or revoked requests reveal or change zero protected records.

### Tests for User Story 1

- [X] T013 [US1] Add API contract tests for activation replay, activation for existing accounts, session logout, company selection, role checks, revoked access and uniform cross-company errors in `tests/white-label.mjs`.
- [X] T014 [US1] Add a two-company panel and worker test for list, detail, invite, playback, review and retry access in `tests/white-label.mjs`, including a copied identifier and mismatched worker job.

### Implementation for User Story 1

- [X] T015 [US1] Add account, membership, activation and session storage, constrained identity lookups, and membership indexes in `db/migrations/009_recruiting_identity.sql`. Apply [data model](data-model.md) constraints for `Recruiting account.ID`, `Recruiting account.normalized email`, `Recruiting account.versioned salted password digest`, `Recruiting account.status`, `Membership.Company ID`, `Membership.account ID`, `Membership.role`, `Membership.status`, `Membership.updated timestamp`, `Activation and login session.Token digest`, `Activation and login session.expiry`, `Activation and login session.consumed or revoked state`, `Activation and login session.bound account or intended email`, and `Activation and login session.activation company and role`.
- [X] T016 [US1] Implement one-use activation, versioned asynchronous scrypt verification, login rate limits, revocable cookies, and per-request membership checks in `lib/recruiting-auth.ts` and `lib/security.ts`.
- [X] T017 [US1] Add the operator-only company bootstrap and first-administrator activation command in `scripts/organizations.mjs`. Verify the retention and provider profile and enforce the external company provisioning switch.
- [X] T018 [US1] Wire account activation, sign-in, logout, team changes and company selection to `app/api/admin/[action]/route.ts`. Require the appropriate role and route legacy panel queries through `lib/admin-interviews.ts`. Remove the legacy global credential path before enabling other companies.
- [X] T019 [US1] Add named login, company selection and recruiter membership management to `app/admin/page.tsx` and `app/admin/admin.tsx`. Restrict settings controls to administrators and reload membership after a revoked request.
- [X] T020 [US1] Run the migration and two-company suites in `tests/legacy-upgrade.mjs`, `tests/company-scope.mjs`, and `tests/white-label.mjs` with the restricted runtime role, including an explicit attempt to reuse the old global cookie.

## Phase 4: User Story 2 — Configurable interviews by vacancy (P1)

**Goal** — Publish independent role definitions and stable reusable invites that pin each candidate's starting configuration.

**Independent test** — Publish three- and six-question vacancies with different formats and durations. Start multiple independent candidates from one link, then republish and compare existing and new sessions.

### Tests for User Story 2

- [X] T021 [US2] Add publish and preview API tests for valid drafts, stale revisions, invalid criteria, question dependencies, question counts and durations, and the five-question starter in `tests/white-label.mjs`.
- [X] T022 [US2] Add invitation, QR, preflight and claim contract tests in `tests/white-label.mjs`. Cover expiry, no expiry, closing, same-browser concurrent claims, independent browsers, a stale notice, and re-publication while a session is active.

### Implementation for User Story 2

- [X] T023 [US2] Add vacancy and presentation revision storage, ownership links, explicit legacy versus version 3 constraints, and draft and publication pointers in `db/migrations/010_vacancy_and_presentation_revisions.sql`. Seed 0xAI's immutable presentation revision. Apply [data model](data-model.md) constraints for `Company.published presentation revision`, `Vacancy.Company ID`, `Vacancy.ID`, `Vacancy.lifecycle`, `Vacancy.draft version`, `Vacancy.current published revision`, `Vacancy revision.Company ID`, `Vacancy revision.vacancy ID and revision ID`, `Invite.optional vacancy ID`, and `Interview.flow version`. Keep legacy-only prompt, scenario and riddle uniqueness scoped so authored questions can repeat across version 3 sessions.
- [X] T024 [US2] Implement draft validation, ordered question and criterion definitions, follow-up validation and the 0xAI five-question starter with its 90-second limit in `lib/vacancy-schema.ts`. Apply [data model](data-model.md) constraints for `Vacancy revision.title`, `Vacancy revision.job description`, `Vacancy revision.criteria`, `Vacancy revision.ordered questions`, `Vacancy revision.optional avatar and voice overrides`, `Question definition.Question ID`, `Question definition.label`, `Question definition.prompt source`, `Question definition.approved prompt`, `Question definition.response mode`, `Question definition.duration`, `Question definition.criterion IDs`, `Question definition.optional earlier question and fallback`, and `Question definition.optional private riddle solution`.
- [X] T025 [US2] Generate editable professional prompts from the role description and selected criteria in `lib/job-providers.ts`. Use structured output and deterministic mock prompts, and reuse the curated logic riddles without returning the solutions to the room.
- [X] T026 [US2] Implement company-scoped draft reads and writes, effective preview, atomic revision publication and vacancy closure in `lib/vacancies.ts` and `app/api/admin/vacancies/route.ts`. Return field paths or a stale-revision conflict and keep the current published version available.
- [X] T027 [US2] Add the vacancy editor, question ordering/format/timing controls, criterion mapping, prompt generation, and preview/publish/close actions in `app/admin/vacancies.tsx` and `app/admin/admin.tsx`.
- [X] T028 [US2] Issue and retrieve reusable vacancy invite artifacts through `lib/public-invites.ts` and `app/api/admin/vacancies/route.ts`. Verify ownership, persist expiry and locator in the same transaction, and keep the existing fragment format for both link and QR.
- [X] T029 [US2] Add read-only version 3 preflight with public presentation, role summary and notice version in `app/api/interview/route.ts` and `lib/public-invites.ts`. Check an already-bound interview first and keep private criteria and solutions out of the response.
- [X] T030 [US2] Implement the atomic version 3 claim in `lib/configurable-interviews.ts` and `app/api/interview/route.ts`; bind retries to the same interview and pin revisions, effective defaults or overrides, notice and retention at start. Return the pinned flow descriptor for preflight and progression. Apply [data model](data-model.md) constraints for `Interview.invite/browser binding`, `Interview.effective revision references`, `Interview.resolved presentation`, `Interview.contact email`, `Interview.accepted notice`, `Interview.status`, and `Interview.retain-until`.
- [X] T031 [US2] Connect invite sharing to the vacancy panel in `app/admin/vacancies.tsx`, then run `tests/white-label.mjs` with seeded presenter defaults and compare pinned and republished configurations.

## Phase 5: User Story 4 — Finish the interview and review the evidence (P1)

**Goal** — Support the configurable live room, durable answer recovery, evidence-linked review and candidate-data deletion.

**Independent test** — Complete a seeded mixed-format interview with an interrupted oral turn. Verify answer recovery, saved playback, assessment retry, a separate human decision, and safe deletion. Also exercise a written-only interview without microphone access.

### Tests for User Story 4

- [X] T032 [US4] Add version 3 candidate contract tests in `tests/white-label.mjs` for readiness, one deadline, grace expiry, draft and upload replay, manifest conflicts, duration-scale budgets and exact retries after advancement.
- [X] T033 [US4] Add mock live-room browser automation in `tests/white-label.mjs` for a ten-question flow, a 300-second-equivalent oral turn after stage five, timeout, disconnect/reconnect, and a fully written interview with microphone permission denied.
- [X] T034 [US4] Add tests for assessment evidence, evaluator retries, reviewer playback and human decisions in `tests/white-label.mjs`, including a partial recording and fabricated evidence references.
- [X] T035 [US4] Add deletion and provider contract tests in `tests/worker-retention.mjs` and `tests/white-label.mjs` for automatic expiry, explicit deletion, in-flight worker results, verified provider conversation binding, vendor retry, and candidate content exclusion from logs.

### Implementation for User Story 4

- [X] T036 [US4] Add configurable turn, recording metadata, voice session and processing lease storage in `db/migrations/011_configurable_turns.sql`; preserve legacy numeric keys. Apply [data model](data-model.md) constraints for `Turn.Company and interview IDs`, `Turn.UUID`, `Turn.ordinal`, `Recording chunk and transcript.Company`, `Recording chunk and transcript.interview and turn keys`, `Processing and deletion work.Company ID`, `Processing and deletion work.interview ID`, and `Processing and deletion work.job kind`.
- [X] T037 [US4] Implement turn descriptor materialization, exact rendered prompt persistence and DB-clock readiness in `lib/configurable-interviews.ts` and `app/api/interview/route.ts`. Handle the earlier-answer dependency and approved fallback. Apply [data model](data-model.md) constraints for `Turn.opened-at/deadline`, `Turn.definition key`, `Turn.rendered prompt`, `Turn.response mode`, and `Turn.limit`.
- [X] T038 [US4] Implement current-turn written draft revisions, idempotent audio and transcript ingestion, and sample, part and grace-window enforcement in `lib/configurable-interviews.ts` and `app/api/interview/route.ts`. Validate recording inputs against the stored turn descriptor. Apply [data model](data-model.md) constraints for `Recording chunk and transcript.segment`, `Recording chunk and transcript.part or event ID`, `Recording chunk and transcript.capture sequence and sample range when applicable`, and `Recording chunk and transcript.bytes or text`.
- [X] T039 [US4] Reconcile and save written or oral completion in `lib/configurable-interviews.ts` and `app/api/interview/route.ts`. Commit durable answer state, exactly-once advancement and next work together. Apply [data model](data-model.md) constraints for `Turn.answer state` and `Turn.output fields`.
- [X] T040 [US4] Wire fixed-voice agent grants, written-prompt playback and an equivalent mock event transport through `lib/voice-provider.ts`, `app/api/interview/route.ts` and `app/entrevista/voice-transport.ts`. Apply [data model](data-model.md) constraints for `Provider conversation.Company ID`, `Provider conversation.interview and turn keys`, `Provider conversation.server-verified provider conversation ID`, `Provider conversation.provider revision`, and `Provider conversation.issued and deletion status`. Save a verified provider ID before returning a grant when required.
- [X] T041 [US4] Add normalized 16 kHz capture, ordered delivery, manifest and cutoff handling in `public/capture.js`, `lib/live-recorder.ts` and `lib/audio-queue.ts`. Scope retry data to the bound session and turn, clear it on terminal acknowledgment, and purge expired browser entries.
- [X] T042 [US4] Connect version 3 state, candidate notice and contact email, mic gating, room transport, countdown, retry status and final confirmation in `app/entrevista/page.tsx` and `app/entrevista/live-interview.tsx`. Mute live provider input at cutoff and keep the legacy routes and room behavior compatible.
- [X] T043 [US4] Implement tenant-scoped timeout and transcription processing and assessment scheduling in `lib/worker.ts` and `lib/providers.ts`. Use leased work with independent retries, preserve ordered audio, and check the lease and interview before persisting external results. Apply [data model](data-model.md) constraints for `Processing and deletion work.available-at`, `Processing and deletion work.lease`, `Processing and deletion work.attempts`, and `Processing and deletion work.outcome`.
- [X] T044 [US4] Add assessment evidence and attributed review records plus content-free deletion state in `db/migrations/012_reviews_and_retention.sql`. Apply [data model](data-model.md) constraints for `Suggestion and human review.Company/interview keys`, `Suggestion and human review.assessment state`, `Suggestion and human review.criterion ID`, `Suggestion and human review.evidence turn ID and excerpt`, `Suggestion and human review.reviewer ID`, `Suggestion and human review.disposition`, `Suggestion and human review.notes`, `Suggestion and human review.timestamps`, and `Processing and deletion work.minimal tombstone/verified provider IDs on purge`.
- [X] T045 [US4] Generate and validate assessment suggestions against pinned criteria, exact saved turn excerpts and evidence availability in `lib/job-providers.ts` and `lib/worker.ts`. Keep submission independent of evaluation and expose the assessment's retry state.
- [X] T046 [US4] Add the scoped configurable playback and review service in `lib/admin-interviews.ts` and `app/api/admin/[action]/route.ts`. Stream WAV playback in capture order, distinguish partial and missing evidence, and persist the authorized reviewer's separate human disposition.
- [X] T047 [US4] Render pinned criteria, prompts, recordings, evidence, suggestion status, and the human-review form in `app/admin/admin.tsx`. Keep historical results and reviewer notes available.
- [X] T048 [US4] Implement scheduled and administrator-requested deletion in `lib/interview-retention.ts`, `lib/worker.ts`, and `app/api/admin/[action]/route.ts`. Block access first, purge local data, re-evaluate earlier expiry after an approved policy change, and enqueue verified provider deletion. Retain content-free deletion state for restores.
- [X] T049 [US4] Run the configurable room, turn, review and deletion tests from `tests/white-label.mjs`. Verify version 3 end-to-end with seeded 0xAI presentation, two workers, and a retry after an interrupted recording.

## Phase 6: User Story 3 — Company branding and presenter (P2)

**Goal** — Publish a company room theme and choose an approved avatar and live voice, with vacancy overrides.

**Independent test** — Give two companies different themes and presenters. Verify the candidate room uses each published configuration, the selected avatar moves with speech, and the room stays usable with static fallback.

### Tests for User Story 3

- [X] T050 [US3] Add presentation API tests in `tests/white-label.mjs` for rejected cross-company assets, theme accessibility, preview, publish and stale drafts, voice approvals, and inherited and overridden selections.
- [X] T051 [P] [US3] Add asset and motion tests in `tests/presenter-assets.test.mjs` for bounded GLB validation, invalid external references, supported appearance presets and playback-aligned jaw motion.
- [X] T052 [US3] Add a candidate presentation test in `tests/white-label.mjs` for distinct avatars and approved voice mappings, claim-time pinning after edits, reduced motion, WebGL loss, mobile controls and required notice visibility.

### Implementation for User Story 3

- [X] T053 [US3] Add tenant-scoped asset and voice catalogs and complete presentation storage in `db/migrations/013_presenter_catalogs.sql`. Apply [data model](data-model.md) constraints for `Company presentation revision.Company ID`, `Company presentation revision.revision ID`, `Avatar revision and asset.Owner`, `Avatar revision and asset.catalog key`, `Avatar revision and asset.version`, `Voice revision and company approval.Internal voice key and revision`, `Voice revision and company approval.provider voice`, and `Voice revision and company approval.agent and version references`.
- [X] T054 [US3] Implement bounded logo/model/poster intake and commissioned-avatar registration in `scripts/presenter-assets.mjs` and `scripts/organizations.mjs`. Require self-contained assets and serve protected revisions through company or invite/session checks in `app/api/presentation/assets/[id]/route.ts`. Apply [data model](data-model.md) constraints for `Avatar revision and asset.renderer kind`, `Avatar revision and asset.model`, `Avatar revision and asset.poster`, `Avatar revision and asset.bounded settings`, and `Avatar revision and asset.status`.
- [X] T055 [US3] Implement presentation draft, effective preview and atomic publish with field validation in `lib/presentation.ts` and `app/api/admin/presentation/route.ts`. Enforce approved catalog entries, seed company-specific defaults during provisioning in `scripts/organizations.mjs`, and resolve the published company and vacancy presenter choices. Apply [data model](data-model.md) constraints for `Company presentation revision.name`, `Company presentation revision.logo asset`, `Company presentation revision.palette`, `Company presentation revision.copy`, `Company presentation revision.logo and name visibility`, `Company presentation revision.avatar settings`, and `Company presentation revision.default voice`.
- [X] T056 [US3] Wire company voice approval and neutral audio previews to the fixed-voice grant path in `lib/voice-provider.ts` and `app/api/admin/presentation/route.ts`; keep provider identifiers private and test the chosen mapping with the mock transport. Apply [data model](data-model.md) constraints for `Voice revision and company approval.label`, `Voice revision and company approval.preview audio`, and `Voice revision and company approval.retention profile`.
- [X] T057 [US3] Add company brand/presenter settings, theme preview and approved vacancy override selectors in `app/admin/presentation.tsx`, `app/admin/admin.tsx`, and `app/admin/vacancies.tsx`.
- [X] T058 [US3] Implement a lazy, descriptor-driven presenter with the current Sphinx, a distinct bundled 3D character, a validated GLB adapter, and matching static fallbacks in `app/entrevista/presenter.tsx` and `app/entrevista/sphinx-avatar.tsx`. Reuse playback cues and clean up renderer resources on switch and unmount.
- [X] T059 [US3] Apply pinned appearance, logo/name visibility and welcome/closing copy in `app/entrevista/voice-room.tsx` and `app/entrevista/voice-room.css`. Keep timers, controls and notices usable across supported viewports, then run `tests/white-label.mjs`.

## Phase 7: Polish and rollout verification

**Purpose** — Prove the cross-story flow and prepare a recoverable pilot.

- [X] T060 [P] Wire the legacy upgrade, tenant boundary and white-label suites into `.github/workflows/verify.yml`, using disposable PostgreSQL roles, browser fixtures and mocked provider transport.
- [X] T061 [P] Document bootstrap, role separation, default-disabled rollout switches, data retention and the migration and backup-restore procedure in `README.md` and `specs/001-white-label-foundation/quickstart.md`.
- [X] T062 Run `npm test`, `npm run build` and `npm run test:integration` from `package.json`. Rehearse a sanitized upgrade and tenant-aware recovery, verify ownership counts and original deadlines, and measure the recording footprint with the maximum-duration fixture in `tests/legacy-upgrade.mjs` and `tests/white-label.mjs`.
- [ ] T063 Execute staging checks for two audibly distinct approved live voices, lip-sync, a full-length oral response, verified provider retention/deletion and the five-administrator branding usability trial. Record results by success criterion in `specs/001-white-label-foundation/quickstart.md`.
- [ ] T064 Record release evidence and the tested recovery image in `specs/001-white-label-foundation/quickstart.md`. Verify older app and worker instances are drained, the global credential is retired, and the migration and provider checks pass before pilot activation.

## Dependencies & Execution Order

### Phase and story dependencies

```mermaid
flowchart LR
    Setup --> Foundation --> US1["US1 · Company access"] --> US2["US2 · Vacancy publication"]
    US2 --> US4["US4 · Interview and review"]
    US2 --> US3Draft["US3 · Branding and catalog"]
    US4 -->|Live room and voice transport| US3Room["US3 · Branded room"]
    US3Draft --> US3Room
    US4 --> Rollout["Rollout verification"]
    US3Room --> Rollout
```

- **Foundation** follows T001–T003. T004 and T005 can be written together before T006. T008 uses the restricted runtime role after T007. The legacy candidate, panel and worker paths must all be scoped before tenant onboarding.
- **US1** follows Foundation and establishes named access for the later stories. The account and workspace cases share the two-company fixture.
- **US2** follows US1. The seeded presentation contract from T012 lets vacancy and claim behavior run with the 0xAI defaults. T031 can verify invite and revision behavior before the custom room and presenter are integrated.
- **US4** follows US2. The core room and reviewer workflow can be tested against seeded presentation choices. T042 needs the turn state, transport and recording pieces from T037–T041. T045–T048 depend on the review and deletion schema in T044.
- **US3** test and catalog work can begin after US2. T056 follows the fixed-voice transport in T040. T059 follows the live-room wiring in T042. Sequence tasks that touch the same panel, voice or interview files.
- **Rollout** follows all four story checkpoints. Draft CI and docs in parallel, then run full integration, migration rehearsal and live staging before T064.

### Parallel verification

- The upgrade rehearsal in `tests/legacy-upgrade.mjs` and the white-label
  browser suite in `tests/white-label.mjs` can run on separate databases and
  ports. Presenter intake checks are independent unit tests. Auth, vacancy,
  room, and review checks share one two-company fixture in
  `tests/white-label.mjs`.

## Implementation Strategy

1. Deliver and verify US1 first as the internal MVP milestone, with named access
   and isolated company workspaces. Keep 0xAI compatibility verified at this
   checkpoint.
2. Add US2 and US4 to complete a real candidate journey from vacancy publication
   to saved answers and human review. Keep pilot starts disabled during the
   migration and validation work.
3. Integrate US3 for the first customer-facing white-label pilot. Run all release
   checks before opening configurable starts or onboarding external companies.


## Implementation status

Local implementation and verification completed through T062. The
[validation record](quickstart.md#local-verification-record) covers the
restricted database role, legacy upgrade and restore, browser flows,
synthetic five-minute recording, and in-flight deletion and retry cases.
T063 and T064 require the staging provider workspace, administrators for the
usability trial, and the release environment.
