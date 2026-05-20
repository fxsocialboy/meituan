# Quickstart: Local Outing Planning and Execution Agent

## Goal
Validate the feature with two demo flows:
1. Family outing with a 5-year-old child and a dieting-focused spouse
2. Friend outing for 4 adults (2 men, 2 women)

## Runtime
- Node.js 20+
- TypeScript CLI demo
- Fixture-backed mock tools only

## Commands
```bash
npm install
node --import tsx src/cli/index.ts plan --request "今天下午是空的，想和老婆孩子出去玩几个小时，别离家太远，帮我安排一下。"
node --import tsx src/cli/index.ts confirm --plan-id <planId> --addon cake flowers
npm run build
npm test
```

## Demo Verification Checklist
- Run the family request and verify the output includes a primary and fallback plan.
- Confirm the plan output shows queue guidance, reservation need, and step-level notes.
- Run the confirm command and verify per-action results include success, failure, reference IDs, and the final share message.
- Repeat the planning request with the friend scenario and verify the selected activity and explanations change.

## Expected Outputs
- Ranked plan candidates with one primary plan and one fallback plan
- A share message such as "搞定了，下午 14:00 出发，先去..."
- Execution summary with per-action success/failure states and reference ids

## Artifact Checklist
- `src/` code for planner, executor, mock tools, and CLI entrypoint
- `fixtures/` for deterministic mock data
- `tests/` directory scaffold for future automated coverage
- `specs/20260427-outing-plan-exec/contracts/outing-agent.openapi.yaml` for interface agreement
