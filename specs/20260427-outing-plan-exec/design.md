# Design Document: Local Outing Planning and Execution Agent

## Planning Strategy
The demo uses a two-phase agent workflow: first parse one natural-language outing goal into a structured request and group profile, then generate ranked itinerary candidates by combining nearby activities and restaurants from deterministic mock fixtures. Candidate plans are filtered in stages: scenario fit, distance constraints, activity availability, restaurant availability, and queue readiness. The highest-scoring plan becomes the primary plan and the next viable option becomes the fallback.

## Tool Call Chain
`plan` flow: `parseIntent` -> `searchActivities` / `searchRestaurants` -> `checkActivityFit` / `checkRestaurantFit` -> `checkActivityAvailability` / `checkRestaurantAvailability` / `checkQueue` -> `generatePlans` -> `savePlans`.

`confirm` flow: `getStoredPlan` -> `reserveRestaurant` -> `bookActivity` -> optional `orderAddon` calls -> `saveExecution`.

The CLI remains a thin shell over the agent layer, and the mock execution tools all emit structured `ExecutionAction` records so the final confirmation response can show per-action success, failure reason, and reference ID.

## Exception Handling
If no activities or restaurants match the scenario and distance constraints, the planner returns an explicit planning error instead of an empty recommendation. If fit and availability checks remove all candidate pairs, the planner returns a feasibility error that signals no viable nearby plan exists. During execution, each mock tool returns a structured action result; partial failures are preserved in the execution summary rather than aborting the whole response. This keeps the demo aligned with the requirement to show clear fallback and post-confirmation action status.