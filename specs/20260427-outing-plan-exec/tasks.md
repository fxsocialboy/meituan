# Tasks: 20260427-outing-plan-exec

**Input**: Design documents from `/specs/20260427-outing-plan-exec/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/outing-agent.openapi.yaml`
**Tests**: No dedicated automated test tasks are included because the feature spec did not explicitly request TDD or test deliverables.
**Organization**: Tasks are grouped by user story so each story can be implemented and validated independently.

## Format: `[ID] [P?] [Story] Description`
- **[P]**: Can run in parallel if it touches different files and has no blocking dependency
- **[Story]**: `SETUP`, `FOUNDATION`, `US1`, `US2`, `US3`, or `POLISH`

## Path Conventions
- Single-project TypeScript CLI layout at repo root: `src/`, `fixtures/`, `tests/`
- Feature documentation remains under `specs/20260427-outing-plan-exec/`

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Initialize the TypeScript CLI project and baseline developer tooling.

- [x] T001 [SETUP] Initialize `package.json` with Node 20 scripts and dependencies for `commander`, `zod`, `tsx`, `typescript`, and `vitest`.
- [x] T002 [P] [SETUP] Create `tsconfig.json` for a Node 20 TypeScript CLI build.
- [x] T003 [P] [SETUP] Create the planned directory skeleton under `src/`, `fixtures/`, and `tests/` with placeholder `.gitkeep` files where needed.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Build shared models, fixtures, and runtime helpers that all user stories depend on.

**⚠️ CRITICAL**: Complete this phase before starting any user story.

- [x] T004 [FOUNDATION] Define shared domain schemas in `src/domain/intent.ts`, `src/domain/group-profile.ts`, `src/domain/itinerary.ts`, and `src/domain/execution.ts` from `data-model.md`.
- [x] T005 [P] [FOUNDATION] Create deterministic mock datasets in `fixtures/activities.json`, `fixtures/restaurants.json`, and `fixtures/availability.json` covering both family and friend scenarios.
- [x] T006 [P] [FOUNDATION] Implement fixture loading and ranking helpers in `src/lib/fixtures.ts` and `src/lib/ranking.ts`.
- [x] T007 [FOUNDATION] Implement plan persistence for the two-step CLI flow in `src/agent/plan-store.ts` so generated plans can be confirmed later by `planId`.

**Checkpoint**: Foundation ready. User story work can begin.

---

## Phase 3: User Story 1 - Generate a personalized nearby outing plan (Priority: P1) 🎯 MVP

**Goal**: Accept one natural-language outing request and return a nearby 4-6 hour itinerary with activity, meal, optional extra activity, and a shareable summary.

**Independent Test**: Run the `plan` command with one family request and one friend request, then verify each output contains a complete itinerary, time sequence, and share message.

- [x] T008 [P] [US1] Implement the intent parsing tool in `src/tools/parse-intent.ts` to normalize scenario type, party makeup, duration, distance, and special preferences.
- [x] T009 [P] [US1] Implement candidate search tools in `src/tools/search-activities.ts` and `src/tools/search-restaurants.ts` using fixture-backed lookups.
- [x] T010 [US1] Implement itinerary composition and ranking in `src/agent/planner.ts` using parsed intent, candidate search results, and duration/distance constraints.
- [x] T011 [P] [US1] Implement reviewer-facing summary formatting in `src/agent/share-message.ts` for the final “leave at 2 PM, first go to ...” style output.
- [x] T012 [US1] Wire the `plan` command in `src/cli/index.ts` so the CLI returns ranked primary and fallback plans for both supported scenarios.

**Checkpoint**: User Story 1 is independently demoable as the MVP.

---

## Phase 4: User Story 2 - Validate feasibility and produce executable options (Priority: P2)

**Goal**: Add suitability checks, seat availability, queue status, and fallback behavior so the plan is actionable rather than aspirational.

**Independent Test**: Run the `plan` command with fixture cases where a restaurant is available and where the first restaurant is full, then verify seat/queue details and fallback logic appear in the output.

- [x] T013 [P] [US2] Implement suitability and constraint evaluation in `src/tools/check-fit.ts` for child-friendly, dieting-friendly, and friend-group matching.
- [x] T014 [P] [US2] Implement real-time-like feasibility tools in `src/tools/check-availability.ts` and `src/tools/check-queue.ts` backed by deterministic fixture responses.
- [x] T015 [US2] Extend `src/agent/planner.ts` to apply staged feasibility checks, attach reservation/queue notes, and produce at least one fallback plan with failure reasons.
- [x] T016 [US2] Update `src/cli/index.ts` to display restaurant fit, seat status, queue requirements, and fallback explanations in the plan output.

**Checkpoint**: User Story 2 makes planning output operationally credible on its own.

---

## Phase 5: User Story 3 - Confirm the plan and execute key bookings/orders (Priority: P3)

**Goal**: Require explicit confirmation before running mock reservation, booking, and add-on ordering actions, then return a final confirmed itinerary and execution summary.

**Independent Test**: Generate a plan, confirm it by `planId`, and verify the CLI returns per-action execution results, reference ids, and a final shareable message even when one mock action fails.

- [x] T017 [P] [US3] Implement mock execution tools in `src/tools/reserve.ts`, `src/tools/book-activity.ts`, and `src/tools/order-addon.ts` with traceable success and failure results.
- [x] T018 [US3] Implement the confirmation gate and execution orchestrator in `src/agent/executor.ts` so no action runs before explicit confirmation.
- [x] T019 [US3] Extend `src/agent/plan-store.ts` to persist confirmation state and execution summaries for selected plans.
- [x] T020 [US3] Add the `confirm` command to `src/cli/index.ts` to execute bookings/orders for a selected `planId` and print the final summary.

**Checkpoint**: All three user stories are independently functional and can be demonstrated end to end.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Finish deliverables and verify the demo workflow.

- [x] T021 [POLISH] Align CLI request/response shapes with `specs/20260427-outing-plan-exec/contracts/outing-agent.openapi.yaml` and update any mismatched fields in `src/domain/` and `src/cli/index.ts`.
- [x] T022 [P] [POLISH] Write the final concise design document at `specs/20260427-outing-plan-exec/design.md` covering planning strategy, tool call chain, and exception handling in no more than two pages.
- [x] T023 [POLISH] Run the quickstart flow from `specs/20260427-outing-plan-exec/quickstart.md` and update that file if the actual commands or outputs differ.

---

## Dependencies & Execution Order

### Phase Dependencies
- Phase 1 → Phase 2 → Phase 3/4/5 → Phase 6
- No user story should begin before T004-T007 complete.
- Phase 6 depends on whichever user stories are included in the chosen delivery scope.

### User Story Dependencies
- **US1 (P1)**: Starts after Foundation. No dependency on other user stories.
- **US2 (P2)**: Starts after Foundation and builds on `src/agent/planner.ts` from US1.
- **US3 (P3)**: Starts after Foundation and depends on generated plans from US1; it can incorporate US2 feasibility details when present.

### Parallel Opportunities
- Setup: T002 and T003 can run in parallel after T001.
- Foundation: T005 and T006 can run in parallel after T004 planning is clear.
- US1: T008, T009, and T011 can run in parallel before T010/T012.
- US2: T013 and T014 can run in parallel before T015.
- US3: T017 can run in parallel with T019 once the store interface is defined.
- Polish: T022 can run in parallel with final contract alignment work if the behavior is stable.

---

## Parallel Example: User Story 1

```bash
Task: "Implement the intent parsing tool in src/tools/parse-intent.ts"
Task: "Implement candidate search tools in src/tools/search-activities.ts and src/tools/search-restaurants.ts"
Task: "Implement reviewer-facing summary formatting in src/agent/share-message.ts"
```

## Parallel Example: User Story 2

```bash
Task: "Implement suitability and constraint evaluation in src/tools/check-fit.ts"
Task: "Implement feasibility tools in src/tools/check-availability.ts and src/tools/check-queue.ts"
```

## Parallel Example: User Story 3

```bash
Task: "Implement mock execution tools in src/tools/reserve.ts, src/tools/book-activity.ts, and src/tools/order-addon.ts"
Task: "Extend src/agent/plan-store.ts to persist confirmation state and execution summaries"
```

---

## Implementation Strategy

### MVP First
1. Complete Phase 1 and Phase 2.
2. Complete Phase 3 (US1) only.
3. Validate the `plan` command for one family request and one friend request.
4. Demo the planning-only MVP before adding execution.

### Incremental Delivery
1. Add US1 for itinerary generation.
2. Add US2 for feasibility and fallback behavior.
3. Add US3 for confirm-then-execute behavior.
4. Finish with Phase 6 deliverables and quickstart validation.

## Notes
- Suggested MVP scope: **User Story 1 only**.
- Total tasks: **23**.
- Task counts by story: **US1=5, US2=4, US3=4**.
- Shared infrastructure tasks: **Setup=3, Foundation=4, Polish=3**.
- Each task includes exact file paths so it can be executed directly by an implementation agent.