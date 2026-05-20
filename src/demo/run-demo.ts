import { confirmPlan } from "../agent/executor.js";
import { getLifecycleStatusByRequestId } from "../agent/lifecycle-service.js";
import { savePlans } from "../agent/plan-store.js";
import { formatExecutionPresentation, formatLifecyclePresentation, formatPlanPresentation } from "../cli/presenters.js";
import { buildDemoScenario, type DemoScenarioName } from "./scenarios.js";

function printDivider(title: string) {
  console.log(`\n=== ${title} ===`);
}

async function runScenario(name: DemoScenarioName) {
  const scenario = buildDemoScenario(name);
  savePlans(scenario.intent, scenario.plans);

  printDivider(`${name} demo · plan`);
  console.log(formatPlanPresentation(scenario.intent, scenario.plans));

  const primaryPlan = scenario.plans[0];
  if (!primaryPlan) {
    throw new Error(`No primary plan available for ${name} demo.`);
  }

  printDivider(`${name} demo · confirm`);
  const summary = await confirmPlan(primaryPlan.planId, scenario.selectedAddOns);
  console.log(formatExecutionPresentation(summary));

  printDivider(`${name} demo · status`);
  const aggregate = getLifecycleStatusByRequestId(scenario.intent.request.requestId);
  console.log(formatLifecyclePresentation(aggregate));
}

const scenarioName = process.argv[2] as DemoScenarioName | undefined;

if (!scenarioName || !["family", "friends"].includes(scenarioName)) {
  console.error("Usage: tsx src/demo/run-demo.ts <family|friends>");
  process.exit(1);
}

await runScenario(scenarioName);
