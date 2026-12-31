# Man vs Myopia app: agent map

A Vite + React + TypeScript single-page app for measuring visual acuity at home; `README.md` says what it does for a user. It serves Kevin's own eye data from production, so treat every merge as shipping to a live medical record. `CLAUDE.md` is a symlink to this file.

## Where things live

- `app/`: all code and its tooling (`package.json`, `package-lock.json`, strict `tsconfig`, ESLint, Prettier).
  - `app/src/lib/UserLogMARGuessingEngine.ts`: the QUEST+ estimator of acuity and of the psychometric slope (beta).
  - `app/src/lib/AssessmentStopping.ts`: the rule that ends an eye's test.
  - `app/src/firebase.ts`: Firebase client config; `npm run dev` points it at the local emulators.
  - `app/src/lib/ApiKeyFormat.ts`, `app/src/lib/ApiKeyStorage.ts`, `app/src/pages/ApiKeysPage.tsx` (`/app/api-keys`): user-created, scoped API keys. Each key is a Firebase Auth account of its own; its secret lives only there. What it may do is the grant doc `users/{owner}/apiKeys/{keyUid}`, enforced in `firestore.rules`; deleting the grant revokes the key.
  - `app/firestore.rules`, `app/firestore.indexes.json`: Firestore config. **Not deployed by merging**; see below.
  - `app/rules-tests/`, `app/vitest.rules.config.ts`: tests of the rules and of the reader script against the Firebase emulators.
  - `app/e2e/`, `app/playwright.config.ts`: the end-to-end test, a simulated user of known acuity in a headless browser. `app/e2e/speechStub.ts` stands in for Chrome's speech recognition.
- `.github/workflows/`: `ci.yml` (the `check` job), `firestore-rules-gate.yml` (the `firestore-rules` job), `verify-production.yml` (post-merge deploy check).
- `.github/rulesets/main.json`: the ruleset that protects `main`, as exported JSON.
- `scripts/verify-production-deploy.sh`: proves production serves a given build.
- `scripts/read-acuity-history.sh`: how an agent reads the owner's acuity history with a read-only API key held in a file. It repeats the key format from `ApiKeyFormat.ts` in bash; change the two together.
- `scripts/e2e-in-container.sh`: runs the end-to-end test where there is no Node, Java or make.
- `docs/`, `laboratory-config/`: images and reference notes, no code.
- Legacy, not on any live path: `.devcontainer/`, `database/init.sql` and `app/run-dev.sh` (from a Postgres era), `app/cloudbuild.yaml` and the `hosting` block of `app/firebase.json` (Firebase Hosting, torn down 2026-10-31). Do not read them as how anything runs today.

## Build and check

Everything goes through the root `Makefile`, and CI runs the same targets:

- `make setup`: `npm ci` in `app/` (only when `package-lock.json` changed) and points `core.hooksPath` at `.githooks/`.
- `make check`: format check, lint, unit tests, typecheck and production build. The required `check` job runs this, then `make e2e`. Lint warnings pass; errors fail.
- `make test`, `make build`: the single steps.
- `make test-rules`: runs `app/rules-tests/` inside the Firebase emulators (needs Java 21, curl and jq) under the demo project `demo-man-vs-myopia`, so it cannot reach production. `make check` and `make test` leave it out; CI's `rules` job runs it on every PR, but the ruleset does not require that job.
- `make e2e`: signs up, calibrates, answers a full test of both eyes and checks the saved result, all in a headless browser against the same emulators (needs Java 21, and ports 5173, 8080 and 9099 free). It starts and stops everything itself. The app still names the production project in its requests, so what keeps a run off production is that its browser can reach only the local machine. Run it before pushing a change to a page, to storage or to the test flow, since neither `make check` nor the `pre-push` hook includes it. On a machine without Node or Java, such as Kevin's factory box, run `scripts/e2e-in-container.sh`, which needs only Podman or Docker. A failed run leaves a Playwright trace in `app/e2e-results/`; CI keeps it as the `e2e-results` artifact.

`npm --prefix app run format` fixes formatting. The `pre-push` hook runs `make check`; `git push --no-verify` skips it, CI does not. Hooks and targets work from any git worktree; Claude Code's worktrees go under `.claude/worktrees/`, which is ignored.

Unit tests are Vitest files beside the code (`*.test.ts`). Two QUEST+ tests in `app/src/lib/UserLogMARGuessingEngine.test.ts` derive their expected values in comments, assuming the engine's beta grid and lambda (0.01); if either changes, re-derive the expectations independently, as those comments show, instead of pasting in the engine's new output.

To click through the app locally: `npx firebase-tools emulators:start` in `app/` (needs Java; never install `firebase-tools` globally), then `npm --prefix app run dev`.

## Shipping a change

1. Branch in a worktree, open a PR. Vercel builds a preview for every push.
2. The `main` ruleset requires the `check` and `firestore-rules` jobs green, a pull request, no force-push and no deletion. Merge with `gh pr merge --merge`. `gh` acts as Kevin, the repo admin, so an agent could edit or disable the ruleset: never do it, and never pass `--admin`. A blocked merge is the signal, not an obstacle.
3. Before merging, have an agent that did not write the change review the diff in a fresh context. GitHub cannot enforce this yet: agents and Kevin share one account and GitHub forbids approving your own PR (identity work is Linear project P-KEV-24).
4. **Merge is the deploy.** Vercel ships `main` to https://man-vs-myopia-app.vercel.app, usually within a minute.
5. **Verify it landed.** The `Verify production deploy` workflow runs on every push to `main`: it builds the commit and waits until production serves a byte-identical `index.html` (Vite names assets by content hash) at both `/` and the deep link `/login`, and answers a missing asset with a 404; then it checks every asset loads. Green therefore proves routing as well as the bundle, so it is meaningful for a change to `app/vercel.json` or a revert of one, which leaves `index.html` unchanged. Read its result with `gh run list --workflow verify-production.yml --branch main`. Locally: `make build && scripts/verify-production-deploy.sh`. This relies on CI and Vercel producing the same bundle, which holds while the build reads no Vercel-only environment variables; adding a `VITE_*` variable on Vercel would make every verify time out.
6. **Roll back by revert.** `git revert <sha>` (with `-m 1` when it is a merge commit) on a new branch, PR, same gates, merge; the verify workflow then confirms production serves the reverted build. No special access needed.

## When a deploy fails or the live site misbehaves

On Kevin's factory box, `vercel-read` shows what Vercel knows, with no login: `vercel-read deployments` lists the newest deployments with their state and error and `vercel-read build-log` prints the newest one's build log. `vercel-read --help` has the rest, page requests included. It only reads: to deploy again, merge. The site is static, with no server functions, so an error in the app itself shows in the browser and not in these logs.

This repo is public and the logs are not. Say in a pull request or an issue what a log told you, in your own words, and never paste its lines: they can hold a visitor's address or data.

## Firestore rules do not deploy on merge

Vercel ships the site only. `app/firestore.rules` and `app/firestore.indexes.json` reach production only when someone with credentials for the Firebase project `myopia-data-streams` deploys them, and today that is Kevin alone. On 2026-10-31 production was found enforcing rules ten days older than the repo's, granting a former contractor access to every user's document, because merging had looked like shipping.

So the `firestore-rules` job fails any PR that changes either file until the PR carries the label `firestore-rules-deployed`. An agent never deploys rules and never adds that label itself; it assigns the work to Kevin, who deploys from the PR branch and then labels the PR, so `main` and production agree the moment it merges:

```
cd app
npx firebase-tools deploy --only firestore:rules,firestore:indexes --project myopia-data-streams
```

The same deploy is two REST calls against `firebaserules.googleapis.com` (create a ruleset, then point the `cloud.firestore` release at it): https://firebase.google.com/docs/reference/rules/rest.

Since nothing required tests the rules, a PR that changes `app/firestore.rules` gets a passing `make test-rules` before it goes to Kevin, with a test in `app/rules-tests/` for whatever access it grants or removes.

A push that changes either file after the label was added removes the label and fails the check, so the deploy always matches what merges. Nothing yet compares the live rules with `main`: if a labelled PR is abandoned, redeploy `main`'s rules by hand.

## Agent-ready status

Measured against the `/agent-ready-repo` essentials, 2026-11-21 (essential 7: 2026-12-29):

| Essential | State |
| -- | -- |
| 1. Protected mainline | `.github/rulesets/main.json`. Agents cannot apply it (`gh api` is denied to them), so Kevin imports it in the repo's settings; `gh ruleset check main` shows whether it is live. Binds agents only while they never use admin powers (above). |
| 2. CI required before merge | `check` (which includes `make e2e`) and `firestore-rules`, required by the ruleset. |
| 3. Narrow CI | `check` finishes green in seconds when only Markdown, `docs/` or `laboratory-config/` changed; npm downloads are cached on the lockfile. |
| 4. Merge is the deploy | Vercel, for the site. Firestore config is the named exception, gated above. |
| 5. Verify and roll back | `verify-production.yml`; revert PR. |
| 6. Repeatable build | `Makefile`, `package-lock.json`, Node 24 in CI. |
| 7. End-to-end tests | `make e2e`, in the required `check` job. The spoken answers go through a stub, so real speech recognition is untested. |
| 8. Local hooks mirroring CI | `.githooks/pre-push` runs `make check`, installed by `make setup`. |
| 9. `AGENTS.md`, `CLAUDE.md` symlinked | This file. |
| 10. Fresh-context review | Practised, not enforceable until agents have their own GitHub identity (P-KEV-24). |
| 11. Worktree-native | Relative hooks path, no absolute paths, `.claude/worktrees/` ignored. |
