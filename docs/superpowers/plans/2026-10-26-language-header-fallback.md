# Language Header Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recognize language columns whose human-readable headers are not already known, while keeping ordinary columns out of translation targets.

**Architecture:** Keep deterministic aliases and language-code parsing as the first resolver. For remaining unique headers, ask the configured translation model for a strict language-column classification with a BCP 47 tag and confidence; accept only exact-header matches above a conservative threshold. Run this asynchronous fallback before the existing synchronous header resolver is used by translation and snapshot-check flows.

**Tech Stack:** Node.js ES modules, OpenAI-compatible Chat Completions client, `node:test`.

**Spec:** User request in this conversation; no separate product spec.

## Global Constraints

- Preserve the current user changes in `src/index.js`, `README.md`, and `data/languages.json`.
- Never pass spreadsheet cell contents to the header classifier; send header strings only.
- A model failure or low-confidence classification must not misclassify an ordinary column.
- No live Feishu writes or service deployment are part of this change.

---

### Task 1: Add a testable classification seam

**Files:**
- Create: `test/language-header-inference.test.js`
- Create: `src/lib/language-header-inference.js`

- [x] Add tests for Czech and Taiwan Traditional Chinese fallback, rejection of non-language/low-confidence proposals, deduplication, and not calling the model when all headers are already known.
- [x] Run `node --test test/language-header-inference.test.js` and confirm the new tests fail because the module is missing.
- [x] Implement a pure resolver that accepts a known-tag lookup and an injected classifier, then validates exact requested header, BCP 47 syntax, language classification, and confidence.
- [x] Re-run the focused test and the full `node --test test/*.test.js` suite.

### Task 2: Integrate safe model fallback in header scans

**Files:**
- Modify: `src/index.js`
- Modify: `test/language-header-inference.test.js`

- [x] Add direct aliases for the reported common Czech and Taiwan Traditional Chinese names.
- [x] Implement a batched model classifier that receives only unknown header strings and requires JSON output with a tag and confidence.
- [x] Cache positive and negative classifications for the process lifetime and log aggregate candidate/accepted counts.
- [x] Resolve the candidate header row before the existing synchronous header scan in all three call sites.
- [x] Test fallback failure, low confidence, ordinary headers, and all-recognized headers.
- [x] Run `node --check src/index.js` and `node --test test/*.test.js`.

### Task 3: Document behavior and verify final diff

**Files:**
- Modify: `README.md`

- [x] Document the rule-first/model-fallback behavior and the confidence-safe fallback.
- [x] Run syntax checks and the complete test suite; inspect the final diff to ensure prior user changes remain intact.
