# Implementation Plan: White-label Interview Foundation

**Branch**: `main` (current checkout) | **Date**: 2026-12-01 | **Spec**: [White-label Interview Foundation](spec.md)

**Input**: [Feature specification](spec.md)

## Summary

Turn the current 0xAI application into a shared recruiting platform with isolated
company workspaces. Keep the existing public interview link, 0xAI home, and both
legacy interview engines. New vacancies use published, immutable revisions and a
configurable interview engine. The first candidate claim pins the effective
brand, presenter, voice, question definitions and assessment criteria. Every
candidate answer has a durable outcome before the room advances.

## Technical Context

| Area | Design |
| --- | --- |
| Language and runtime | TypeScript, React 19 and Next.js App Router on Node.js 24. |
| Dependencies | Existing `pg`, Zod, QR generator, Three.js and ElevenLabs client. Use Node crypto for account and session primitives and the current OpenAI Responses integration for generation and evaluation. |
| Storage | PostgreSQL 17. Keep recordings in the existing bounded chunk store, add immutable company assets and scoped work records, and use IndexedDB as transient client delivery storage. |
| Target | Existing Docker Compose deployment on Coolify, one application origin, current public link and panel routes. A disposable PostgreSQL instance and browser transport mock cover CI. |
| Capacity to verify | Two isolated companies, parallel claims and worker retries, 1–10 questions and full-length 300-second oral responses. New PCM16 audio consumes up to 9.6 MB per five-minute answer and up to 96 MB for ten such answers before storage overhead. Measure the database footprint before increasing the pilot size. |
| Compatibility | Preserve the current origin, `SESSION_SECRET`, invite and browser formats, old stage limits in the legacy engines, and all adopted migration checksums. Run the tenant-aware web app and worker with a non-owner database role. |
| External dependencies | Provision approved fixed-voice ElevenLabs agents and confirm their actual voice and privacy settings in staging. Enable onboarding only for provider profiles that meet the recorded retention policy. |

## Constitution Check

| Principle | Phase 0 design gate | Phase 1 recheck |
| --- | --- | --- |
| I. White-label configuration | One implementation with company defaults and vacancy overrides. | Presentation and vacancy revisions are immutable. The first claim pins the effective configuration. |
| II. Company isolation | Membership authorization accompanies every private action. | Composite ownership, non-owner RLS, scoped worker work and exact-token lookups are defined. Two-company tests cover all access paths. |
| III. Privacy and data control | Show notices before microphone access and plan retention across each copy. | Versioned notices, access-restricted recordings, retryable purges and provider activation checks are documented. |
| IV. Human review | Evaluate against the published criteria and preserve a separate human decision. | Validate exact evidence excerpts and pin the source turns. Review remains available when evidence or an AI suggestion is missing. |
| V. Continuity and compatibility | Keep legacy links and data and tie progression to durable outcomes. | Additive migration, original deadlines, bounded recovery, idempotent turn writes and a guarded rollback are specified. |

All design gates pass. Implementation and staging must supply the verification
listed in the [quickstart](quickstart.md) before company onboarding.

## Project Structure

### Documentation (this feature)

```text
specs/001-white-label-foundation/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/interfaces.md
└── quickstart.md
```

### Source Code (repository root)

| Location | Planned change |
| --- | --- |
| `db/migrations/`, `scripts/migrate.mjs`, Docker and Compose | Add ownership, identity, revision and worker records. Backfill 0xAI and separate provisioning, migration and runtime privileges. |
| `app/admin/`, `app/api/admin/`, `lib/security.ts`, `lib/db.ts` | Add company selection and authorization, presentation and vacancy editing, and scoped access to legacy and configurable reviews. Keep account bootstrap in operator commands. |
| `app/api/interview/route.ts`, `lib/public-invites.ts`, `lib/interviews.ts`, `lib/shared.ts` | Dispatch legacy flow versions explicitly. Add read-only preflight and atomic configurable claim, then drive version 3 from pinned turn descriptors. |
| `app/entrevista/`, `lib/live-recorder.ts`, `lib/audio-queue.ts`, `public/capture.js` | Reuse the live room, timer and recorder. Add configurable controls, company theme and a presenter renderer interface. Preserve the Sphinx home. |
| `lib/providers.ts`, `lib/job-providers.ts`, `lib/worker.ts` | Add scoped retries, pinned voice credentials, deferred assessment, and retention processing. Reuse the existing provider and worker entry points. |
| `tests/`, `.github/workflows/verify.yml` | Extend unit and integration coverage for migration, access boundaries, configurable interviews, provider failures and deletion. |

## Implementation Sequence

1. **Tenant boundary and 0xAI compatibility.** Add the additive migration and
   backfill, separate runtime and migration credentials, and scope legacy public,
   admin, recording and worker paths. Bootstrap the 0xAI administrator and test
   existing data before accepting any pilot company traffic.
2. **Publishing and presentation.** Add company and vacancy settings, validated
   draft/preview/publish workflows, approved media and voice catalogs, and
   reusable vacancy invitations. Verify that concurrent editing and claim
   operations give each interview one coherent published configuration.
3. **Configurable live interview.** Add descriptor-driven turns, approved
   provider grants, optional no-microphone written flow, capped recording and
   replay-safe completion. Exercise browser and worker concurrency, timer
   behavior and audio recovery through mock and staging transports.
4. **Review, retention and rollout.** Add criteria-linked suggestions, human
   decisions and company-specific deletion. Validate all success criteria,
   migrate a representative sanitized copy, listen to the two configured live
   voices, and verify the actual provider retention profile before enabling
   pilot starts.

## Migration and Recovery

- Rehearse on a restored, sanitized database that has migrations 001–007 and
  representative legacy records. Back up the production database and verify the
  restore procedure. Add migrations through the existing advisory-locked and
  checksummed runner, with the migrator credential confined to the migration
  step. Start the application and worker using the restricted runtime role.
- Deploy with configurable starts and external company provisioning disabled.
  Confirm legacy links and active deadlines, audit 0xAI ownership counts and
  establish the named administrator. Drain every old app and worker instance
  and retire the global admin password path before enabling tenant data writes.
- If cutover fails before any configurable records or other company data exist,
  pause writes and choose the last compatible image or the rehearsed backup,
  depending on which migration steps committed. If configurable records or
  another company's data exist, disable new configurable starts and use the
  last tenant-aware image or a forward fix. Keep tenant authorization active.
  Preserve data written since the backup and reapply deletion records on restore.

## Design Artifacts

- [Research decisions](research.md)
- [Data model and transactions](data-model.md)
- [Panel, candidate and provider contracts](contracts/interfaces.md)
- [Local and staging validation guide](quickstart.md)
