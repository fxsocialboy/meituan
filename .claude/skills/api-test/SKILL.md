---
name: api-test
description: Automatically convert text test cases into executable test cases, execute them using `api-mind` tool, and generate test reports. Supports Generate-Only, Execute-Only, or Full-Pipeline modes.
---

## User Input

```text
$ARGUMENTS
```
You **MUST** consider the user input before proceeding (if not empty).

If the given `$ARGUMENTS` contains a link, you need to read the content of the link (use lark-docs mcp if it's a lark doc) and replace the link with content.

## Context
**Read context before Executing**:
1. Language Setting
   - Read `preferred_language` from `.ttadk/config.json` (default: 'en' if missing). **IMPORTANT** **Use the configured language for ALL outputs: 'en' → English, 'zh' → 中文. This applies to: generated documents (specs, plans, tasks), interactive prompts, confirmations, status messages, and error descriptions.** 

## Phase 1: Preparation & Routing (DO THIS FIRST)

1. **Task Classification (Routing)**: Analyze the User Input to strictly classify the task into ONE of the following modes:
    - **Mode A: Generate Only** (User wants to generate test cases/data, without executing them).
    - **Mode B: Execute Only** (User wants to run existing test cases and generate reports, without generating cases).
    - **Mode C: Full Pipeline** (User wants to generate test cases AND execute them).

2. **Mode B Prerequisite Validation**: If **Mode B** is selected, you MUST first verify that all tasks from Mode A have been successfully completed. You can verify this by checking if the existing `api_test_checklist.md` has all Mode A items marked as `[x]`, and checking if `FEATURE_DIR/test/{PSM}/api_test_case.yaml` is fully populated with valid test data. If these prerequisites are NOT met, you MUST halt execution immediately, skip creating/appending the checklist, and prompt the user to generate test cases first.

3. **Figure out PSM**: Analyse User Input to figure out the PSM for current task. If the PSM is not provided, Ask user to provide it. If it involves multiple PSMs, **create independent parallel sub-tasks**, and for each PSM **separately and concurrently** execute Phase 2 and/or Phase 3, ensuring that the context and results of different PSMs do not interfere with each other.

4. **Prepare skill**: Prepare the skill for the task.
  - `user_jwt`: The skill used to get X-Jwt-Token.

5. **Knowledge Base Inquiry (For Mode A & C)**: Check if the user has already provided knowledge base information in the input. If the task involves generation and no knowledge base info is provided, you MUST plan a step to explicitly ask the user for it (skill name, local path, or skip) before generating data.

## Phase 2: Create Workflow Checklist

Based on the Mode identified in Phase 1, manage the checklist file at `FEATURE_DIR/test/{PSM}/api_test_checklist.md`. 
**CRITICAL**: You MUST use **append mode** for the checklist. 
- If the file does NOT exist, create it and add the relevant items.
- If the file ALREADY exists (e.g., you previously completed Mode A and are now entering Mode B), you MUST **append** the new Mode-specific items to the end of the existing file. Do NOT overwrite or delete the existing checklist contents (including previously completed `[x]` items).
- You MUST only include or append the checklist items for the selected Mode. Do NOT mix generation and execution if the user only requested one of them.

### Checklist Template (Select the appropriate sections based on Mode)

```markdown
# API Test Workflow Checklist: [FEATURE_NAME]
**Mode**: [Generate Only / Execute Only / Full Pipeline]
**Created**: [DATE]

<!-- Include this section ONLY if Mode is A or C -->
## Part 1: Test Case Generation
- [ ] Setup: Install/Reinstall `api-mind` tool and read `scripts/api-mind.md` for command parameters.
- [ ] Setup: Verify `spec.md`, `task.md`, `case.md` exist.
- [ ] Setup: Generate `.env` based on `task.md`.
- [ ] Setup: Generate skeleton `api_test_case.yaml` based on `case.md`.
- [ ] Setup: Inquire user for Knowledge Base (skill name, local path, or skip) and wait for response.
- [ ] Generation: Get X-Jwt-Token via `user_jwt` skill.
- [ ] Generation: Establish Data Correlation & Knowledge Constraints (analyze IDL and search knowledge base), then update `api_test_case.yaml`.
- [ ] Generation: Use `api-mind generate-param` to generate test data, apply constraints/overrides, then update `api_test_case.yaml`.
- [ ] Generation: Read `.env` for authorization info and update `api_test_case.yaml`.

<!-- Include this section ONLY if Mode is B or C -->
## Part 2: Test Case Execution & Reporting
- [ ] Preparation: Install/Reinstall `api-mind` tool if not already done.
- [ ] Preparation: Verify `api_test_case.yaml` exists. (Get X-Jwt-Token via `user_jwt` skill if not done yet).
- [ ] Assess Risk: Check environment safety (boe/localhost vs ppe/prod) and test accounts.
- [ ] Assess Risk: Check for write operations (POST/PUT/DELETE) in test cases.
- [ ] Assess Risk: Obtain user confirmation to continue if the environment is unsafe and contains write operations.
- [ ] Execution: Use `api-mind test-exec` to execute cases and save logs.
- [ ] Reporting: Read `resources/test_report_guide.md` and generate `test_report.md`.
```
*Note: Update the checklist file whenever an item is completed.*

2. **Setup**: Verify the required files exist and initialize `.env` and `api_test_case.yaml`.
    a. **Check required files**: Verify `FEATURE_DIR/spec.md`, `FEATURE_DIR/test/task.md`, and `FEATURE_DIR/test/case.md` exist. If any of them is missing, finish the skill execution and report to user that the file is missing.
    b. **Generate `.env`**: Based on `FEATURE_DIR/test/task.md`, generate `FEATURE_DIR/test/{PSM}/.env` following the template in `resources/env_template.md`.
    c. **Generate `api_test_case.yaml`**: Based on `FEATURE_DIR/test/case.md`, generate `FEATURE_DIR/test/{PSM}/api_test_case.yaml` following the template in `resources/test_case_template.md`. **Note**: for now, you should set `request.params` and `request.body` in `api_test_case.yaml` to empty, since you are not ready to generate test data.

## Phase 3: Detailed Execution Instructions

*Follow the detailed instructions below corresponding to the pending items in your generated checklist.*

### Instructions for Part 1: Test Case Generation (If applicable)
1. **Setup**: Install/Reinstall the `api-mind` tool and read `scripts/api-mind.md`. Verify `FEATURE_DIR/spec.md`, `FEATURE_DIR/test/task.md`, and `FEATURE_DIR/test/case.md` exist. Generate `FEATURE_DIR/test/{PSM}/.env` (from `resources/env_template.md`) and skeleton `FEATURE_DIR/test/{PSM}/api_test_case.yaml` (from `resources/test_case_template.md` with empty `request.params` and `request.body`).
2. **Knowledge Base Inquiry**: Use `AskUserQuestion` tool to ask the user: *"Before generating test data, could you provide a knowledge base? You can provide a skill name, a local knowledge base path, or simply reply 'skip' to proceed without one."* **Halt execution and wait for the user's response.**
3. **Get X-Jwt-Token**: Generate it via the `user_jwt` skill.
4. **Data Correlation & Knowledge Constraints**: Analyze IDL and search the configured knowledge base (using the user-provided skill name or local path) to establish strict parameter rules BEFORE generating test data. (If the user explicitly skipped, rely only on source code and general logic).
   - *Dynamic Correlation*: Identify "Entity Resource IDs" requiring real DB existence. Find safe query APIs (e.g., supporting `test_user_id = 9999`) to retrieve them, and design a test chain to extract and inject these IDs into the Target API.
   - *Knowledge Constraints*: Extract custom parameter generation methods, mandatory values, and enum constraints specific to the current APIs from the knowledge base.
   - Update `api_test_case.yaml` with both the extraction logic and the specific generation rules defined in the knowledge base.
5. **Generate test data**: Run `api-mind generate-param` to generate base parameters. Merge the generated results with the constraints identified in Step 3 (Knowledge Base rules) and the overrides from `FEATURE_DIR/test/case.md` (which take highest precedence). Update `api_test_case.yaml` with the final payload. If the tool fails, derive the payload directly from the code, knowledge constraints, and `case.md`.

### Instructions for Part 2: Test Case Execution (If applicable)
1. **Assess risk**:
    a. Safe if domain contains "boe" or "localhost" OR if test account is explicitly provided. Unsafe if "ppe".
    b. Write operations exist if API is POST/PUT/DELETE or name contains create/update/delete.
    c. If safe, proceed. If unsafe AND has write operations, output: *"Environment is not safe to test due to write operations in test case. Please provide test environment or a valid test account to continue. You can directly modify the `FEATURE_DIR/test/{PSM}/.env` file to provide the information."* Then redo Risk Assessment.
2. **Execute test cases**: Execute each case in `FEATURE_DIR/test/{PSM}/api_test_case.yaml` using:
    `./api-mind test-exec [FEATURE_DIR/test/{PSM}/api_test_case.yaml] --token [X-Jwt-Token] --env-file [FEATURE_DIR/test/{PSM}/.env] --log-dir [FEATURE_DIR/test/{PSM}/api_test_logs/]`
    *(Read `scripts/api-mind.md` to know command parameters. MUST reinstall `api-mind` tool before execution).*
3. **Generate test report**: Read `resources/test_report_guide.md`. Parse test metadata, expectations, and execution logs. Write final report to `FEATURE_DIR/test/{PSM}/test_report.md` (overwrite if exists, do not modify other files).

## Strict Constraints
1. **No Premature Confirmation**: You are strictly prohibited from changing `[ ]` to `[x]` before the task is actually finished and the final deliverable is outputted.
2. **Multi-step Tasks**: If a todo item requires multiple conversational turns to complete, it MUST remain `[-]` or `[ ]` until the entire process concludes.
3. **Proof of Completion**: Every `[x]` must correspond to a tangible deliverable successfully provided in your current response.
4. **Strict Sequential Single-Step Execution**: In each response, you must execute exactly ONE pending item ([ ]) from the checklist, and you must proceed strictly in the order they appear (from top to bottom). You are strictly prohibited from skipping ahead, choosing items out of order, or executing multiple tasks in a single turn.
5. **NEVER USE CURL TO TEST**: You are strictly prohibited from testing the test cases with `CURL`. You must use `api-mind` tool to execute the test cases.
6. **DO NOT EDIT `.env`**: You are strictly prohibited from editing `.env` file.
```