# Research: Local Outing Planning and Execution Agent

## Decision 1: Build a TypeScript CLI-first demo
- **Decision**: Use TypeScript on Node.js with a CLI entrypoint as the first demo surface.
- **Rationale**: The repository is currently spec-only, and the feature explicitly allows a CLI or Web UI demo. A CLI-first implementation minimizes setup while still demonstrating full request -> plan -> confirm -> execute behavior.
- **Alternatives considered**:
  - Next.js Web UI: better presentation but more setup and UI work.
  - Python CLI: viable, but TypeScript offers an easier path to future web reuse.

## Decision 2: Separate planning and execution into two phases
- **Decision**: Use a hard two-phase workflow: generate plan first, execute only after explicit confirmation.
- **Rationale**: The spec requires review by wife/friends before booking and demands safe one-click execution only after confirmation.
- **Alternatives considered**:
  - Monolithic planner-executor: faster to prototype but weaker for explainability, testing, and safety.

## Decision 3: Use staged feasibility checks
- **Decision**: Evaluate candidate options in stages: suitability -> distance/duration fit -> availability/queue -> final ranking.
- **Rationale**: This keeps mock tool usage efficient, improves fallback behavior, and makes failure reasons traceable.
- **Alternatives considered**:
  - End-to-end direct search: simpler on paper but harder to explain and harder to recover from partial failures.

## Decision 4: Use deterministic mock tools with typed contracts
- **Decision**: Implement mock tools with stable inputs/outputs, predictable fixture-backed responses, explicit failure modes, and trace IDs.
- **Rationale**: The demo deliverable requires complete tool code with mock APIs and should be easy to test and demo repeatedly.
- **Alternatives considered**:
  - Ad hoc function stubs: faster initially but less reusable and harder to validate.

## Decision 5: Standardize on a small internal API contract
- **Decision**: Define REST-style contracts for plan generation, plan retrieval, and confirmation/execution.
- **Rationale**: Even with a CLI-first demo, a stable contract keeps planner/executor boundaries clear and makes a later Web UI straightforward.
- **Alternatives considered**:
  - CLI-only function interfaces: lower ceremony, but weaker compatibility for future surfaces.

## Decision 6: Test both golden-path and fallback behavior
- **Decision**: Add unit tests for ranking and validation plus integration tests for family and friend flows, including fallback and partial execution failure.
- **Rationale**: The product promise depends on executable behavior, not just recommendation quality.
- **Alternatives considered**:
  - Golden-path-only testing: insufficient coverage for queue/full-seat/add-on failure scenarios.