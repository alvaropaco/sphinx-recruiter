# Validation Quickstart — White-label Interview Foundation

## Local prerequisites

Use Node.js 24, PostgreSQL 17, and Chromium. Create two disposable local
databases. One is for the legacy and configurable integration tests, and the
other starts empty for the upgrade rehearsal. The [project README](../../README.md)
covers running the app with Docker Compose and preparing the first administrator.

Set `PROVIDER_MODE=mock`, a loopback `APP_URL`, a test-only `SESSION_SECRET`,
and `APP_DATABASE_PASSWORD` with 32 or more hexadecimal characters. Set
`MIGRATION_DATABASE_URL` and `TEST_DATABASE_URL` to the first database as its
owner. Set `DATABASE_URL` to that database as `sphinx_app`. The legacy suite
also needs a fixture-only `ADMIN_PASSWORD` of at least 16 characters. The
shared-password entry is available exclusively to the loopback legacy suite.
Keep provider keys out of test fixtures.

```sh
npm ci
npm test
npm run typecheck
npm run build
npm run migrate
node scripts/provision-db.mjs
npx playwright install chromium
npm run test:integration
npm run test:white-label
```

Point `MIGRATION_DATABASE_URL` and `DATABASE_URL` at the second empty database
with the same two roles, then run `npm run test:upgrade`. The suite installs
migrations 001–007, seeds legacy interviews, and upgrades them through the
current migration runner.

## Upgrade and tenant isolation

1. Seed a database using only migrations 001–007 with two valid 0xAI invitations
   covering versions 1 and 2, one active browser-bound session and one archived
   result with audio. Record their expected deadlines, record IDs and counts.
2. Apply the new migration with the migrator credential. Run the app with the
   runtime role and configurable starts disabled. Open the avatar-only home,
   reuse the existing links and browser session, play the existing recording in
   the panel, and compare results with the baseline.
3. Using a disposable database with configurable starts enabled, onboard two
   companies and one administrator and recruiter for each. Exercise company
   switch and role enforcement. Take a direct detail, audio and mutation
   reference from company B and use it as company A. Check that it neither
   discloses nor changes protected data. Repeat after membership revocation and
   with a mismatched worker job. Test consecutive requests for two companies on
   the same pool connection and one missing company context.
4. In an isolated rehearsal, verify that the rollout switch keeps existing
   active sessions available and prevents new configurable starts. Test a
   migration failure and restoration before enabling any pilot data.

## Publishing, presentation and candidate sessions

1. Configure two different company themes, voices and avatars. Preview the
   defaults and an override on a vacancy. Confirm that company A can use its
   commissioned asset and company B is denied direct access to that asset.
   Check desktop, mobile, visible notices, reduced motion and unavailable WebGL.
   Exercise the usability target with five first-time company administrators.
2. Publish one vacancy with three 60-second questions and another with six
   120-second questions. Include authored and generated prompts, oral and
   written answers, a logic riddle and a dependent follow-up in the fixtures.
   Verify a dependent question can use a saved answer and has a fallback when
   evidence is missing. Try invalid criteria, dependencies and durations.
3. Start two independent interviews from one no-expiry QR/link. Edit and publish
   the vacancy and brand while one interview is in progress. Resume it and
   confirm its original configuration. Open the same link for a new candidate
   and confirm the new publication. Repeat with expired and closed invites,
   and with a stale notice at claim.
4. Complete a written-only interview with microphone access denied. Run a
   ten-question fixture that includes an oral answer after stage five and a
   300-second oral capture. Use synthetic audio and controllable clocks for
   routine tests, and verify a full-length recording and playback in staging.
   Test disconnect, duplicate delivery, grace expiry and final confirmation.
   Verify one saved outcome per turn and playback in capture order.

## Review and retention

1. Verify persisted questions, timestamps, transcripts and recording statuses.
   Simulate delayed transcription and evaluation. The candidate confirms
   submission after the last answer is saved. The panel shows the evaluation
   status separately, cites saved evidence when available, and records an
   attributed human decision.
2. Purge an expired interview and explicitly delete another while a synthetic
   provider request is in flight. Check that private access closes immediately,
   the queued work cannot write answers back, and local records, recordings
   and pending browser data expire. Rehearse provider deletion retries when
   the selected profile requires them, and restore a backup with the deletion
   records reapplied before opening it to traffic.

## Live staging before onboarding

- In a staging provider workspace, sign in as a recruiter, create a synthetic
  interview for each of two approved voices, and listen to both in the actual
  candidate room. Verify the configured avatar follows the spoken playback.
  Reconnect mid-turn, play back the recorded response in the panel, and confirm
  the provider call budget covers the maximum response plus prompt playback.
- Inspect the approved agents' recording and transcript controls alongside
  STT and OpenAI account retention settings. When the profile requires deletion
  of provider conversations, verify the server-issued ID and retry behavior.
- Record the results by success criterion in the [specification](spec.md).
  Include the sanitized migration rehearsal results and the tenant-aware
  recovery image in the release record.

## Local verification record

- The legacy Chromium suite, including its real 90-second deadline, passed
  with the restricted runtime role.
- The upgrade suite preserved the 0xAI home, interview identifiers, browser
  bindings, deadlines, review access and an original recording. A PostgreSQL 17
  dump and restore of the synthetic upgraded database preserved both
  interviews, both turns, both recordings, and all 13 migration records.
- The white-label suite exercised two companies, two workers, role changes,
  revision pinning, signed media scope, and a ten-question flow. It saved and
  played a 9,600,044-byte WAV for a 300-second synthetic oral submission. It
  also recovered an interrupted browser upload, verified a written-only room
  with microphone use blocked, and confirmed partial answer and purge states. The worker test forced a
  provider deletion retry and released a transcription after its interview
  had been deleted. The recording and interview stayed deleted.
- Compiled build, type checking and the unit suite passed.

## Pilot staging record

GitHub CI passed for the initial pilot build. A separate PostgreSQL 17
container restored the pre-release production backup and
verified counts of 20 interviews, 8 public invites, and 627 recording chunks.

The isolated live app received distinct audio from two version-pinned
ElevenLabs agents using signed sessions. Both agents had provider audio saving
disabled and zero-day transcript retention configured. The live run saved,
played and transcribed a 9,600,044-byte synthetic WAV. Chromium played the
live interviewer, started the response countdown, rendered the 3D presenter,
and saved a separate microphone answer for private playback.

The first live assessment returned a criterion identifier outside the
published revision. The app now supplies the allowed criterion and turn
identifiers in the provider schema and verifies quoted evidence against the
saved response. The staged release `16a1c85` reprocessed the full-length
recording and completed the assessment.

The five-administrator usability trial remains open. The live agent settings
cover the conversational path. The direct transcription and assessment
services use separate account settings.

## Production pilot record

Coolify first deployed `16a1c85` with configurable starts disabled. All 13
migrations applied and the database retained 20 interviews, 8 public invites,
and 627 recording chunks. The one-time migration service inherited a restart
policy on the first deployment. An operator restored the service, and
`ddedc17` explicitly disabled restarts for the migration container.

Coolify deployed `ddedc17` with configurable starts enabled for the 0xAI
workspace. The migration container exited successfully and one healthy web
container remained on the new release. The application used the restricted
database role. The public pages returned HTTP 200, the workspace and vacancy
APIs returned HTTP 401 for anonymous requests, and the legacy password-only
login form was rejected. The database retained the same legacy counts.

The 0xAI pilot has 90-day application retention, two approved live voice
choices and a named administrator activation. External company provisioning
is disabled. The verified recovery point is the pre-release PostgreSQL dump.
For a rollback after the first configurable interview, use the tenant-aware
image from `ddedc17` with new starts disabled or deploy a forward fix. Follow
the deletion replay procedure before reopening traffic after a restore.
