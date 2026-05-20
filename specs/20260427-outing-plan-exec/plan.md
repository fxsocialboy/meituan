---
description: "Implementation plan for the local outing planning and execution demo"
---

# Implementation Plan: Local Outing Planning and Execution Agent

**Feature**: `20260427-outing-plan-exec` | **Date**: 2026-04-27 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/20260427-outing-plan-exec/spec.md`

## Summary

Build a TypeScript CLI-first demo that accepts one natural-language local outing request, produces a ranked nearby 4-6 hour itinerary, validates feasibility through deterministic mock tools, blocks execution until the user confirms a specific plan, then performs mock reservation and order actions and returns a shareable summary. The implementation will separate intent parsing, planning, feasibility checks, and execution so the same domain layer can later back a Web UI without redesigning the workflow.

## Technical Context

**Language/Version**: TypeScript 5.x on Node.js 20 LTS  
**Primary Dependencies**: zod, commander, tsx, vitest, yaml or lightweight OpenAPI tooling  
**Storage**: Local JSON fixtures for activities, restaurants, availability, queue status, and execution results  
**Testing**: Vitest unit tests plus integration tests covering family and friend end-to-end flows  
**Target Platform**: Local CLI on macOS/Linux  
**Project Type**: Single-project CLI demo with reusable planner and execution layers  
**Performance Goals**: Generate a full plan in under 2 minutes and execution results in under 1 minute for demo inputs  
**Constraints**: No external network dependency, deterministic mock APIs, explicit confirm-before-execute, clear fallback reasons, and support for both family and friend scenarios  
**Scale/Scope**: One local demo with 2 primary scenarios, 8-12 mock tool adapters, and fixture-backed planning data

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Constitution file was not found at `docs/CONSTITUTION.md` or `.ttadk/memory/constitution.md`; no repo-specific constitutional rules are available.
- Gate 1 - Spec alignment: PASS. The plan preserves the required family/friend scenarios, nearby 4-6 hour itinerary, feasibility checks, execution step, and deliverables.
- Gate 2 - Deliverable fit: PASS. A CLI-first demo is the lowest-friction way to satisfy the requested demo scope in an otherwise empty repo.
- Gate 3 - Safe execution boundary: PASS. All booking and order actions remain behind explicit confirmation and use mock APIs only.
- Gate 4 - Testability: PASS. Intent parsing, planning, feasibility, and execution are separated so they can be unit- and integration-tested.
- Post-Phase-1 re-check: PASS. Research, data model, contracts, and quickstart stay consistent with the same gates.

## Project Structure

### Documentation (this feature)

```
specs/20260427-outing-plan-exec/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── outing-agent.openapi.yaml
└── tasks.md
```

### Source Code (repository root)

```
src/
├── cli/
│   └── index.ts
├── agent/
│   ├── planner.ts
│   ├── executor.ts
│   └── share-message.ts
├── domain/
│   ├── intent.ts
│   ├── group-profile.ts
│   ├── itinerary.ts
│   └── execution.ts
├── tools/
│   ├── parse-intent.ts
│   ├── search-activities.ts
│   ├── search-restaurants.ts
│   ├── check-fit.ts
│   ├── check-availability.ts
│   ├── check-queue.ts
│   ├── reserve.ts
│   ├── book-activity.ts
│   └── order-addon.ts
├── fixtures/
│   ├── activities.json
│   ├── restaurants.json
│   └── availability.json
└── lib/
    └── ranking.ts

tests/
├── unit/
├── integration/
└── contract/
```

**Structure Decision**: Use a single TypeScript CLI project. The repo currently has no application code, so this structure minimizes setup while keeping planner, tools, domain models, and tests separate enough to support a future Web UI.

## Complexity Tracking

No constitution violations or special complexity exemptions were identified for this plan.