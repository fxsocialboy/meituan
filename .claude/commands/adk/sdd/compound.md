---
description: "Scan services/* code and specs/ requirements to extract reusable assets and populate docs/ with knowledge patterns"
---

## User Input

```text
$ARGUMENTS
```
You **MUST** consider the user input before proceeding (if not empty).

## Context

**Read context before Executing**:
1. Language Setting
   - Read `preferred_language` from `.ttadk/config.json` (default: 'en' if missing). **IMPORTANT** **Use the configured language for ALL outputs: 'en' → English, 'zh' → 中文. This applies to: generated documents, interactive prompts, confirmations, status messages, and error descriptions.**

2. Compound Knowledge Assets
   - Read `.ttadk/plugins/ttadk/core/resources/compound/schema.yaml` for dimension schema, activation rules, extraction guidance, structure, dedup rules, and verification settings (single source of truth)
   - Read `.ttadk/plugins/ttadk/core/resources/compound/output-templates.md` for output format templates (frontmatter, TOC, cross-reference, source trace, verification markers)
   - `.ttadk/plugins/ttadk/core/resources/compound/scan-dimensions.md` is reference-only (not used in execution logic)

## Outline

Execute the following workflow to scan code and requirements, then populate the docs/ directory with reusable knowledge patterns.

### Phase 0: Determine Input Mode and Scan Scope

1. Parse user input:
   - **Lark link**: Detect if it contains `bytedance.larkoffice.com`, `feishu.cn`, or `larksuite.com`
   - **Local file**: Detect if it starts with `/`, or contains common file extensions (`.md`, `.txt`, `.docx`, `.pdf`, etc.)
   - **Plain text**: Treat all other non-empty input as business background / requirement notes
   - **Empty input**: Run with repository-only auto-detect mode

2. Ingest optional business documents:
   - **If Lark link**:
     - Use `lark-docs` MCP to export the document as markdown
     - Store/export it under the existing `specs/doc_export/` convention
     - Read the exported markdown content and preserve both the original URL and local exported path for provenance
   - **If local file**:
     - For markdown/text files, read the file directly
     - For unsupported rich document formats, ask the user to convert the file to markdown/text first rather than introducing a new conversion pipeline here
     - If a local copy needs to be retained for provenance, keep it under the `specs/doc_export/` convention
   - **If plain text**:
     - Use the text directly as seed material
   - **If empty input**:
     - Skip ingestion and continue with repository-only scan

3. Determine scan mode automatically:
   - Check if any file in `docs/` contains `last_compound_scan` in YAML frontmatter
   - If found → Incremental (AI judgment) mode
   - If not found → Full scan (first run)
   - Detect recent changes for incremental judgment by combining:
     - `git diff HEAD~5 --name-only` (or adjust N based on repo activity): committed changes
     - `git diff --name-only`: unstaged changes
     - `git diff --cached --name-only`: staged but uncommitted changes
     - `git status --short`: untracked files (lines starting with `??`)
     - Deduplicate and merge all results into a single candidate file list
   - If git history is insufficient, fall back to full scan and inform the user
   - Optional business-document seed material augments the scan; it does not replace repository scanning

### Phase 0.5: Dimension Activation Probe

1. Using the schema.yaml already read in Context, iterate `scan_dimensions` and check each `control.activation`:
   - **L1 probe_paths**: Use Glob to check if any specified paths exist.
   - **L2 probe_patterns**: Use Glob to check if any files matching the specified patterns exist.
   - **L3 fallback_sniff**: If L1+L2 both miss and `fallback_sniff: true`, use Grep to search for dimension-related keywords.
   - **Optimization**: Batch Glob calls — group dimensions sharing the same `probe_paths` value, execute each unique path only once, then distribute results.
   - If all probes fail → mark `enabled: false` and record reason.
   - If any probe succeeds → mark `enabled: true`.
2. **User intent override**: If the user's natural language input indicates they want to scan specific dimensions, parse their intent and force-enable those dimensions regardless of probe results.
3. Output a dimension activation summary listing all dimensions and their enabled status + reason.

### Phase 1: Launch Parallel Sub-Agents

4. **Pre-flight checks** before launching sub-agents:
   - Check if `services/` directory exists and contains files:
     - If empty or missing → skip Code Scanner, inform user "services/ 目录为空，跳过代码扫描"
   - Check if `specs/` directory exists and contains files:
     - If empty or missing → skip Spec Scanner for repository specs and rely only on optional seed material
   - If both `services/` and `specs/` are empty and there is no seed material:
     - inform user and exit early with suggestion to add code, specs, or a business document first

5. Use the Agent tool to launch sub-agents (only for sources that passed pre-flight checks):

   **Agent A — Code Scanner**:
   - Input: Only dimensions with `scan_source: code` AND `enabled: true` from schema.yaml. For each dimension, include its `output.extraction_guidance` as precise scanning instructions. Also inject each dimension's `output.dedup` config so the scanner knows which topics are `secondary_for` (produce only one-line summary + cross-reference per output-templates.md format) vs `primary_for` (produce full description).
   - **Priority ordering**: Dimensions are sorted by `control.priority` (high → medium → low). High-priority dimensions are allocated more context space or dedicated sub-agent calls.
   - **Null-value passthrough**: If a dimension's scan results cannot provide incremental value beyond "reading the source code directly", the scanner MUST omit that section entirely. Do NOT fill sections with low-value content to satisfy a "complete document" bias.
   - **Context overflow handling**: When context overflow occurs, low-priority dimensions are downgraded to summary-only scans. High-priority dimensions retain full scan depth.
   - Task: For each enabled code-related dimension, scan the specified files and extract knowledge patterns following the extraction_guidance
   - **CRITICAL CONSTRAINT**: Return ONLY text data. Do NOT write any files.
   - Output: Structured text containing extracted patterns per dimension

   **Agent B — Spec Scanner**:
   - Input: Only dimensions with `scan_source: spec` AND `enabled: true` from schema.yaml. Include `output.extraction_guidance` and `output.dedup` for each dimension (same dedup-aware scanning as Agent A).
   - Include repository `specs/` content if present.
   - Include optional seed material from business documents or plain-text notes as an additional spec-like source.
   - For seed material, extract business terminology, workflows, constraints, rules, assumptions, and reusable requirement patterns. Mark those findings as coming from stakeholder/business documents.
   - **Null-value passthrough**: Same as Agent A — omit sections that lack incremental value.
   - Task: For each enabled spec-related dimension, scan specs/ plus optional seed material and extract knowledge patterns following extraction_guidance
   - **CRITICAL CONSTRAINT**: Return ONLY text data. Do NOT write any files.
   - Output: Structured text containing extracted patterns per dimension

   **Agent C — Docs Updater**:
   - Input: Results from Agent A and B + existing docs/ content + output-templates.md
   - Task: Read existing docs/ files, determine incremental update strategy, format results according to output templates
   - **Constitution takeover rule**: If a target dimension uses `output.style: constitution` and the existing target file lacks compound frontmatter, treat it as a migration target even when scanners returned no new findings. Read the file content and determine whether it is an unfilled template skeleton (e.g., contains only placeholder headings, generic section titles like `[Principle Name]`, or boilerplate structure without project-specific content). If judged as an unfilled template → skip conflict detection and directly overwrite with compound content (same as creating a new file). If judged as filled content with project-specific substance → you MUST return a complete candidate file for conflict detection; `无增量价值` is not a valid reason to skip this case. When uncertain, default to conflict detection (conservative strategy).
   - **CRITICAL CONSTRAINT**: Return ONLY text data. Do NOT write any files. Return the complete content for each file that needs to be written.
   - Output: For each dimension, return the complete file content with YAML frontmatter

6. **Context overflow recovery**: If any sub-agent fails or returns truncated output:
   - Log which agent and dimensions failed
   - Re-launch failed agent with fewer dimensions (3-4 per call)
   - If individual dimension still fails, skip it and report in completion summary

### Phase 2: Conflict Detection and Resolution

5. Before writing any file, check for potential conflicts:
   - Read each target file in docs/ that will be updated
   - For files with `last_compound_scan` frontmatter → compare new content with existing content for conflicts
   - For files that appear to be unfilled template skeletons (AI semantic judgment: contains only placeholder headings, generic section titles, or boilerplate structure without project-specific content) → treat as an empty shell that needs to be fully populated. **Skip conflict detection entirely** and directly overwrite with compound-generated content (same as creating a new file). Replace any existing frontmatter with standard compound frontmatter (`last_compound_scan` + `compound_scan_mode`). When uncertain whether a file is an unfilled template, default to conflict detection (conservative strategy).
   - For files without any recognized frontmatter (human-edited or constitution-filled) → evaluate whether the content is still correct and valuable
   - **Mandatory constitution migration**: If the target dimension uses `output.style: constitution` and the existing file lacks compound frontmatter and is not judged as an unfilled template skeleton, you MUST enter conflict detection even when the scanner/docs-updater judged there was no incremental value. In this case, the absence of frontmatter itself is a migration trigger.
   - If conflicts are detected or human-edited content needs updating:
     - Use AskUserQuestion to present the conflict to the user with three options:
       - **Accept suggestion**: Use the compound-generated content
       - **Keep existing**: Keep the current file content unchanged
       - **Manual edit**: Pause for the user to manually edit before continuing
   - Only proceed with writing after user confirmation for each conflict

### Phase 2.5: Dedup Verification

5.5 After sub-agents return, verify cross-dimension dedup consistency:
   - For dimensions with `dedup.secondary_for` entries: confirm the generated content uses the cross-reference format from output-templates.md (not a full description).
   - For dimensions with `dedup.primary_for` entries: confirm they retain full descriptions.
   - This is a design-time static rule declared in schema.yaml, NOT a runtime AI judgment.

### Phase 3: Write Results to docs/

6. The coordinator agent (main session) writes all files:
   - Write each file with YAML frontmatter per output-templates.md frontmatter spec
   - **Constitution-style output**: When a dimension has `output.style: constitution`, use `.ttadk/plugins/ttadk/core/resources/templates/constitution/{TYPE}.md` as the structure reference. Preserve compound frontmatter, skip `## 目录` and source trace blocks, and follow the constitution-style headings/sections defined in output-templates.md.
   - **Architecture index (docs/arch/index.md) enhanced output**: The architecture index MUST include three sections per schema.yaml: `Knowledge Asset Manifest` (required: true), `SDD Command Knowledge Guidance` (required: true), and `Document List` (required: false). Use the enhanced template from output-templates.md (section 9) which includes the knowledge asset inventory table and SDD command loading guidance table. These sections serve as the unified discovery entry point for SDD commands. Section headings follow `preferred_language` (zh: 知识资产清单/SDD 命令知识指引/文档清单, en: Knowledge Asset Manifest/SDD Command Knowledge Guidance/Document List), but the structural identifiers referenced by SDD commands are always in English.
   - **Table of contents**: For `toc_required: true` dimensions without `output.style: constitution`, add `## 目录` section per output-templates.md TOC format, generating anchor links from `output.structure` (skip required=false sections with no content).
   - **Source traceability**: For `source_required: true` dimensions without `output.style: constitution`, each knowledge entry MUST follow the source trace format defined in output-templates.md (来源行 + 扫描时间行 + confidence marker).
   - For **full scan mode**: Create or completely replace file content
   - For **incremental scan mode**:
     - Read existing content → merge new discoveries (deduplicate) → write back
     - For files with human edits: evaluate correctness, keep if correct, suggest updates if outdated
   - For all files in docs/ (no "do not overwrite" exceptions):
     - If file doesn't exist → create with compound frontmatter
     - If file exists with compound frontmatter → merge/update
     - If file exists and is judged as an unfilled template skeleton (AI semantic judgment) → treat as new file, fully overwrite with compound frontmatter (no conflict detection needed)
     - If file exists without any recognized frontmatter → evaluate and handle conflicts per Phase 2
   - **Skip guard**: A constitution-style target file without compound frontmatter that is not judged as an unfilled template skeleton cannot be silently skipped. Even if scanners omitted the dimension for low incremental value, the coordinator must still prepare a migration candidate and run Phase 2 conflict handling.

7. **Cross-reference validation** (before writing any file):
   - **Path validation**: Every `[text](path#anchor)` cross-reference must use a path relative to the **current file's directory**, NOT the project root. Follow the relative path rules in output-templates.md. Key rules:
     - Files inside `docs/` must NOT use `docs/` prefix when referencing other docs files
     - Files at the same level in `docs/` use bare filenames (e.g., `RELIABILITY.md`), NOT `../RELIABILITY.md`
     - Only files inside subdirectories like `docs/arch/` or `docs/references/` use `../` to reach siblings
   - **Anchor validation**: Every `#anchor` in a cross-reference must correspond to an actual heading in the target file. Before writing, verify the anchor exists by reading the target file's headings. If the exact heading doesn't exist, find the closest matching heading — never fabricate anchors.
   - **Remediation**: If any invalid cross-reference is found, fix it before writing. Log all corrections in the completion summary.

8. Report completion:
   - List all files written/updated
   - List any files with conflicts that were resolved
   - List any files skipped (with reasons)
   - **Cross-reference corrections**: List any cross-reference paths or anchors that were corrected during Phase 3 validation
   - **Dimension activation summary**: List all dimensions with their enabled status and the reason for each (probe hit / probe miss / user intent override)
   - **Skipped dimensions**: Explicitly list dimensions that were not scanned, with the specific probe reason
   - Suggest running SDD commands that can now reference the generated knowledge assets

### Phase 3.5: Output Verification

9. For dimensions where `output.verify_assertions: true` in schema.yaml:
   - Extract all `[代码直引]` entries from the generated documentation
   - **Optimization**: Group entries by source file, read each file once, then verify all line ranges locally — avoid per-entry Grep calls.
   - If verification passes → add `[已验证]` marker after the source trace per output-templates.md format
   - If verification fails → add `[待确认]` marker and include the discrepancy in the completion summary
   - **Non-blocking**: Verification failures do NOT block the write process; they are reported as advisory markers
   - Only verify `[代码直引]` entries (skip `[AI 推断]` and `[外链索引]`)

### Edge Cases

- If `services/` directory is empty or doesn't exist → Code Scanner returns empty results, inform user
- If `specs/` directory is empty and there is no seed material → Spec Scanner returns empty results
- If `specs/` directory is empty but seed material exists → continue with seed-material-only spec extraction
- If sub-agent context overflows → fall back to scanning by dimension isolation (one dimension per sub-agent call)
- If a Lark link cannot be accessed → report error with suggestion to check the link or permissions
- If a local file path does not exist → report error with suggestion to verify the path
- If a local file format is unsupported for direct reading → ask the user to convert it to markdown/text first

## General Guidelines

- **Schema-driven**: All dimension definitions and rules are read from `schema.yaml`. Do NOT hardcode dimension lists.
- **Sub-agents MUST NOT write files** — only the coordinator agent (main session) writes files
- **Use the configured language** for all prompts, status messages, and generated content
- **Preserve human-edited content** when it's correct and valuable; suggest updates only when content is outdated or incorrect
- **Always include YAML frontmatter** in compound-generated files
- **Deduplication**: When merging incremental results, remove duplicates while preserving existing correct content
- **Each write operation must go through conflict detection** if there's existing content
- **Format authority**: All output formats (frontmatter, TOC, cross-reference, source trace, verification markers) are defined in `output-templates.md` — follow that document, do not redefine formats here.

## Next Step Guidance

After executing this command, provide next-step guidance:

### Immediate Verification
- Check that all expected files were generated in docs/
- Review the content of key files (patterns.md, CODING.md, service-topology.md)

### Follow-up Commands
- `/adk:sdd:brainstorm` — Now leverages compound-generated knowledge assets
- `/adk:sdd:specify` — References requirement patterns from compound
- `/adk:sdd:plan` — References service topology and design patterns
- `/adk:sdd:implement` — References coding standards and config templates

### Maintenance
- Run `/adk:sdd:compound` again after significant code changes or after receiving new business documents to refresh knowledge assets
- When business context changes substantially, rerun compound with the updated Lark document, local markdown/text file, or plain-text background notes
