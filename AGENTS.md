# Working on Patchbay

Patchbay is built with Patchbay running on this repo, so the user reviews every change as staged diffs in the app. Working rules live in this file or in SPEC.md, where the user can read and review them.

## Start a request before the first edit

```bash
npx tsx src/cli.ts request start "<short title>" --parent prd-patchbay --text "<the user's words>"
```

One request per ask; an ask that arrives mid-task gets its own request. Before `npx tsx src/cli.ts request done <id>`, update the `**Status:**` line of each SPEC.md section the work built or changed (SPEC §3.2 Status lines). Run `request done` when the ask is finished. The printed id can be truncated, so read the full id from `ls .topology/intent`.

A drift diff links to the request that is active when the server first sees it (SPEC §3.2.1), so a request started after editing links nothing.

## While editing

- Keep the `patchbay-self` server from `.claude/launch.json` running (port 4871, `tsx watch`), so drift diffs are linked as they appear.
- Accept and Revert belong to the user. Leave staged diffs for them to review in the app.
- Run `npm run build:ui` after UI changes, before checking the page.

## Committing

- Commit a request's `.topology` changes once the user has accepted them, before the code that builds on them. That commit holds the contracts, `graph.json` and the request file for that one request.
- Stage only the files the request touched.
