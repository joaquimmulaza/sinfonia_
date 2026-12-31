# Agent instructions

These rules apply to every agent working on `joaquimmulaza/sinfonia_`.
Graphify repository id: `23f453bb-33f9-4662-bb3d-223139daf8de`.

## Graphify first

Before editing:

1. Call `recall` with the paths and symbols you will touch. Read the saved decisions and gotchas.
2. Locate code with Graphify `search` or `graphify_find`, then `graphify_node`. Use `graphify_search_code` for a text pattern.
3. Run `graphify_impact` on each function or file you will change. Record callers, callees, and linked tests from `graphify_tests_for`.

If the Graphify MCP is not available, say so explicitly in the PR body. Do not skip this step silently.

## While changing code

Keep changes inside the blast radius you found.
Run the linked tests first.

## PR requirements

Every PR body has a `### Blast radius (Graphify)` section. List the changed symbols, their callers and callees, and the linked tests. Cross-check that list with `graphify_pr_changes` and `graphify_tests_for`.

Include the exact output of the relevant checks:

- Backend: `cd backend && pytest`
- Frontend: `cd frontend && npx vitest run`
- Frontend: `cd frontend && npm run lint` (the script already passes `--max-warnings 0`)
- Frontend: `cd frontend && npm run build`

State what is complete and what is partial. Never invent results.

## After

Save decisions, constraints, and gotchas with Graphify `remember`. Write one self-contained fact each, with tags.
Request `@graphify review` on a PR only when the owner asks. The monthly review quota is limited.

## Rules

Never merge to main, deploy to production, or change brand or costs without Joaquim's explicit approval.
