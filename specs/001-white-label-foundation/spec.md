# Feature Specification: White-label Interview Foundation

**Feature Branch**: Unassigned

**Created**: 2026-12-01

**Status**: Draft

**Input**: Companies use the platform to interview and vet candidates for multiple roles. They can customize the interview UI, 3D interviewer, voice, question count, question types, and time limits.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Set up a private company workspace (Priority: P1)

A platform operator onboards a company and assigns its first administrator. The
administrator can give recruiters access to the company's vacancies and candidate
records. Each company operates independently on the shared platform.

**Why this priority** — Companies need a private workspace before bringing their recruiting teams and candidates onto the platform.

**Independent Test** — Onboard two companies, assign an administrator and recruiter to each, and verify what each person can see and do.

**Acceptance Scenarios**

1. **Given** two onboarded companies, **when** their administrators sign in, **then** each sees its own team, vacancies, invites, and candidate records.
2. **Given** a company recruiter, **when** they open their panel, **then** they can manage vacancies and review interviews in their company. Company branding and team settings require company administrator access.
3. **Given** a recruiter from company A with a direct link or identifier from company B, **when** they try to view, download, change, or delete a record, **then** the request is denied and reveals no details about the record.
4. **Given** an administrator removes a recruiter's access, **when** that recruiter uses a previously opened panel, **then** company data and actions are denied on subsequent requests.

### User Story 2 - Publish a different interview for each role (Priority: P1)

A recruiter creates vacancies with descriptions and assessment criteria. For each
vacancy, they choose and order the questions, set the response format and time per
question, and publish a reusable link and QR code.

**Why this priority** — A company can use one workspace for roles that require different competencies and interview formats.

**Independent Test** — Publish a three-question interview and a six-question interview for two vacancies in the same company. Confirm each candidate gets the correct flow and time limits.

**Acceptance Scenarios**

1. **Given** two draft vacancies, **when** a recruiter publishes one with three questions at 60 seconds and another with six questions at 120 seconds, **then** each link opens the published sequence, response formats, and time limits for its own vacancy.
2. **Given** a recruiter configures a voice question, a written question, and an optional logic riddle, **when** they preview and publish the interview, **then** each question appears in order and candidates get the appropriate response controls.
3. **Given** two people open the same public invite in separate browser sessions, **when** they enter their contact emails and start, **then** both can complete independent interviews. An invite with no expiry can be reused while the vacancy remains open.
4. **Given** a candidate has started an interview, **when** a recruiter publishes a revised sequence or updates the assessment criteria, **then** the candidate and reviewer keep the original version for that interview. New candidates who use the same valid link receive the updated version.
5. **Given** a draft has missing criteria, an unsupported duration, or a follow-up without a compatible earlier question, **when** a recruiter tries to publish, **then** the panel identifies the affected fields and the current published version stays available.

### User Story 3 - Make the interviewer and room feel like the company's product (Priority: P2)

A company administrator previews and publishes its brand and interviewer
defaults. A recruiter can choose an approved avatar or voice for a specific role.
Candidates see the resulting presentation on desktop and mobile.

**Why this priority** — A company can present its own identity and interviewer without commissioning a separate version of the product.

**Independent Test** — Give two companies different styles, characters, and voices. Preview both and open a live candidate interview for each.

**Acceptance Scenarios**

1. **Given** a company administrator sets the name, logo, colors, welcome and closing copy, and hides the logo in the interview room, **when** they preview and publish, **then** new candidate sessions show those settings with readable controls. Required recording and data-use notices remain visible.
2. **Given** two distinct available characters, **when** an administrator replaces the Sphinx and changes the selected character's appearance, **then** new candidate sessions render the selected character with the published appearance, and its mouth moves while it speaks.
3. **Given** a vacancy uses a different approved avatar or voice from the company defaults, **when** a candidate joins from that vacancy's link, **then** the room uses the vacancy's selection. Vacancies that inherit defaults use the company's published settings at the start of the interview.
4. **Given** a candidate opens the interview on a device that cannot render 3D, **when** the avatar is displayed, **then** the candidate sees the configured fallback representation and can still listen and respond.
5. **Given** the operator makes a commissioned character available to one company, **when** administrators from two companies open their avatar selectors, **then** only administrators of the owning company can preview and select that character.

### User Story 4 - Finish an interview and review the evidence (Priority: P1)

A candidate completes the branded voice interview and receives confirmation their
answers were submitted. An authorized recruiter can review the original answers,
listen to recorded audio, and record a human decision based on the evidence.

**Why this priority** — A completed interview needs a durable record the hiring team can review.

**Independent Test** — Complete a mixed-format interview with a connection interruption, return to the panel, and confirm that the submitted written and oral answers can be reviewed.

**Acceptance Scenarios**

1. **Given** a candidate opens a valid invite, **when** they enter their contact email and proceed through the recording and data-use notice, **then** the room requests microphone access, starts the voice interview in real time, and shows the remaining time per question.
2. **Given** a candidate completes an oral or written answer, **when** the room advances or confirms submission, **then** the previous answer or its recorded completion state is saved. If confirmation is delayed, the candidate sees the pending state and can retry without duplicating the answer.
3. **Given** the candidate reconnects during a timed question, **when** they resume the session, **then** they see the same question and deadline. Incomplete audio remains recoverable during the supported retry window.
4. **Given** an interview is submitted, **when** an authorized recruiter opens it, **then** they can see the original questions and criteria, read answers and transcripts, play available recordings, and review the evidence behind the AI's suggestions. The recruiter can record a separate human decision.
5. **Given** a valid 0xAI link, an in-progress session, and a completed historical interview from before the change, **when** the white-label foundation is enabled, **then** the link still works with its original flow, the open session resumes with its original deadline, and the historical result remains available to its authorized reviewers.

### Edge Cases

- An invalid or expired invite, or an invite for a closed vacancy, displays an explanation and denies new starts. A candidate with an active session can resume through their existing access.
- If the candidate denies microphone access, the room explains how to retry. A timed oral question waits until the required access and audio are ready. A written-only interview can be completed without granting microphone access.
- When time expires, the interview saves the received answer or records it as unanswered. If audio delivery is still pending, the room shows that status and preserves the original deadline while retrying delivery. The panel distinguishes a complete recording from a partial or missing one.
- If the chosen voice is temporarily unavailable, the room offers a retry using the configured voice. The room waits to start a question's response timer until the question is ready.
- Unsupported branding assets and inaccessible color combinations receive actionable validation feedback. The last published experience remains available while valid changes are prepared.
- If an interview or asset identifier is copied across companies, direct access and background processing apply the same company boundaries as the panel.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** — The platform MUST let its operator onboard separate companies and assign a first company administrator. An administrator MUST be able to grant and remove access for company recruiters. A recruiter MUST be able to manage and review the company's vacancies and interviews within their permission scope.
- **FR-002** — The platform MUST verify company membership and permissions for each private operation. Vacancies, invitations, interviews, candidate contact details, recordings, configuration, and background processing MUST be scoped to the owning company. Public invite access MUST be limited to joining its vacancy and operating the candidate's own session.
- **FR-003** — Company administrators MUST be able to preview and publish a brand name, logo, accessible color palette, welcome and closing text, and whether the logo and company name appear inside the room. The candidate experience MUST retain visible controls, microphone and timer status, and platform-required notices across supported screen sizes.
- **FR-004** — Company administrators MUST be able to select a default 3D avatar and customize its supported visual settings, starting with accent colors and appearance presets. At least the existing Sphinx and one distinct replacement MUST be available. The operator MUST be able to make a commissioned character selectable by its owning company. The selected character MUST animate its mouth during speech and offer an equivalent static representation when 3D is unavailable or reduced motion is enabled.
- **FR-005** — Company administrators MUST be able to set a default interviewer voice from the options available to that company and preview it. A vacancy MUST be able to inherit these avatar and voice defaults or override them with options approved for that company. The live session MUST actually speak with the selected voice.
- **FR-006** — Recruiters MUST be able to draft and publish multiple independent vacancies within a company, each with a title, job description, assessment criteria, and an ordered interview. They MUST be able to add, remove, and reorder questions, choose the supported question type for each, and set a per-question response duration.
- **FR-007** — Supported question types MUST include spoken questions, written prompts, and optional logic riddles with a spoken or written response. The recruiter MUST be able to use authored or AI-generated professional questions, including situations relevant to the role. AI-generated questions and evaluations MUST use the job description and relevant criteria. A dependent follow-up MUST reference a compatible earlier answer. Logic riddles MUST map to a defined criterion.
- **FR-008** — The panel MUST validate that a publishable interview has a job description, at least one assessment criterion, between 1 and 10 questions, and a response limit of 30 to 300 seconds per question. It MUST show the effective configuration in preview before publishing and identify invalid fields on a rejected change.
- **FR-009** — A published vacancy MUST provide a public reusable link and QR code with either a chosen expiry or no expiry. A valid invite MUST allow different candidates to create independent sessions without recruiter accounts. Starting a session MUST require a contact email for follow-up.
- **FR-010** — The platform MUST associate a durable version of the published vacancy, questions, criteria, timings, and effective brand, avatar, and voice with each interview when it starts. Later edits MUST apply to new starts and leave open and historical interviews reviewable with their original configuration and delivered prompts.
- **FR-011** — The candidate room MUST deliver spoken interview prompts in real time, display each question's response format and remaining time, and start the timer when the spoken prompt ends or the written prompt is ready. An interview with only written responses MUST allow candidates to proceed without microphone access. The room MUST stop accepting additional response material after the question deadline while allowing retry of material captured within it. Resuming a session MUST preserve the deadline and question position.
- **FR-012** — The platform MUST persist written answers, recorded oral responses and available transcripts, and the final status of each question under the correct interview. It MUST confirm the saved answer or completion status before advancing. Retries MUST avoid duplicate answers and visibly distinguish pending, submitted, partial, and unanswered outcomes where applicable.
- **FR-013** — Before microphone access, the candidate MUST see why audio is captured and saved, how AI processes it, and why their contact email is collected. Authorized company users MUST be able to review submitted answers under the company's retention and deletion policy. The platform MUST restrict access to candidate data, keep personal data and interview content out of diagnostic logs, and apply retention to stored material and relevant provider processing.
- **FR-014** — AI assessments MUST evaluate the submitted responses against the published job criteria. The review panel MUST identify those assessments as suggestions, cite evidence tied to the criteria, and flag missing or insufficient evidence. An authorized reviewer MUST be able to record a human decision. Candidate disposition MUST depend on that human decision.
- **FR-015** — The rollout MUST preserve the 0xAI identity, its avatar-only home, valid URLs, existing interviews, and historical results. The starter template for new vacancies MUST offer the established five-question flow with a logic riddle and 90 seconds per question. Existing sessions MUST retain the flow and timing they started with.

### Key Entities *(include if feature involves data)*

- **Company and membership** — Company identity, approved presenter options, retention policy, and the people authorized to work within it.
- **Candidate experience** — Published brand assets, copy, optional UI elements, avatar and appearance, and default voice.
- **Vacancy and interview revision** — Role description, assessment criteria, ordered question definitions, response formats, durations, and vacancy-level presenter choices.
- **Public invite** — Reusable vacancy entry point with a link, QR code, and an optional expiry.
- **Candidate interview** — A candidate contact, the effective published configuration at the start, delivered prompts, progress, deadlines, answers, and recordings.
- **Assessment and review** — AI-proposed findings and evidence, data-quality status, and the authorized human decision.

### Required Verification

- Use two companies, each with an administrator, recruiter, and distinct brand. Verify positive permissions, revoked access, and attempts at cross-company reads, writes, recording access, and background processing.
- Publish two differently configured vacancies in one company. Exercise the public link, QR, expiry, no expiry, repeated use, review access, and invalid publication inputs.
- Verify question count, order, formats, timers, optional riddles, and actual interviewer voice in candidate sessions. Verify a written-only interview without microphone access, the branded mobile and desktop room, avatar replacement, mouth movement, and the static fallback.
- Exercise interrupted audio upload and retry during an oral answer, a normal written answer, a timeout, and a final submission. Verify the persisted outcomes and recordings in the panel.
- Verify candidate notices and permissions, retention and deletion with test data, and human review with incomplete evidence. Include 0xAI checks for its avatar-only home, a valid existing link, a legacy three-step flow, a five-step flow, an in-progress session, and a completed result.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001** — In a two-company acceptance test, every authorized admin or recruiter action succeeds within its company and zero tested cross-company or revoked-access operations return or change protected data.
- **SC-002** — At least four of five first-time company administrators using an onboarded test workspace can preview and publish a branded interview room, with a replacement avatar and their chosen voice, within 15 minutes without operator help.
- **SC-003** — Candidates starting the three-question and six-question test vacancies receive exactly their vacancy's published question count, order, response formats, and deadlines. A candidate who started before an edit retains the original published experience.
- **SC-004** — Every completed interview in the acceptance scenarios shows each expected answer or its explicit completion status to its authorized reviewer. The forced reconnect scenario preserves the deadline, saves the delivered recording, and produces one reviewable answer for the affected question.
- **SC-005** — All existing 0xAI compatibility fixtures pass. Every AI assessment in the acceptance scenarios identifies its evidence or flags missing evidence, and the recorded selection outcome corresponds to an authorized human decision.

## Assumptions

- The initial customers are onboarded by the platform operator. This release covers operator-led onboarding, company workspaces, and interview configuration.
- Company branding applies to the candidate experience. Question order, criteria, response timing, and optional avatar and voice overrides belong to each vacancy. Branding configuration is limited to the supported controls in this specification.
- The first release pairs operator-assisted onboarding of commissioned 3D characters with self-service selection and supported appearance controls. Companies choose from the voices available in their workspace.
- The initial range of 1–10 questions and 30–300 seconds per question is a proposed product default. The established 0xAI starter configuration is five questions and 90 seconds per question.
- Reviewers access candidate interviews through their authorized company recruiter or administrator membership.
