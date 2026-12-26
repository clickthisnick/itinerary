# Agent notes

Static itinerary page. Browsers run `itinerary.html`, `itinerary.js`, `sw.js`, `manifest.webmanifest`, and `assets/ceruleanBootswatch.min.css` directly. There is no build and no `dist/`.

## Before you finish

Run:

```bash
npm run check
```

That is the only check CI runs. It checks ESLint, `tsc --noEmit`, spelling, the workflow files, tests with the coverage floor, and the size budget.

The fast subset skips actionlint:

```bash
npm run check:fast
```

## Rules

- Keep it simple, with no new build step.
- Don't add a dependency without a stated reason.
- Keep archived content.
- Every bug fix gets a test.
- Never lower the coverage floor or the size budget.
- Don't make visible UI changes unless asked.
- Keep existing URLs working: `index.html`, `itinerary.html`, `itinerary.js`, and `assets/ceruleanBootswatch.min.css`. `index.html` redirects to `itinerary.html`.

## Why these tools are here

Dev-only. None of them are sent to the browser.

- `typescript` checks JSDoc with `tsc --noEmit` and emits nothing.
- `@types/node` types the Node scripts and tests for that check.
- `eslint`, `@eslint/js`, and `globals` lint JS.
- `codespell` (pip, `requirements-dev.txt`) spells. The npm package named codespell is a different project.
- actionlint `1.7.12` is downloaded by `scripts/actionlint.js` from the official release. There is no maintained npm CLI.

## CI

`.github/workflows/ci.yml` runs on push and pull_request. The job has `contents: read`, installs the Node version in `.node-version`, runs `npm ci`, then `npm run check`. Actions are pinned to commit SHAs, checkout does not persist credentials, and the workflow cancels superseded runs.

Dependabot groups npm, pip, and GitHub Actions version updates and security updates. npm updates run monthly; pip and GitHub Actions updates run weekly.

The coverage floor is the `--test-coverage-*` flags on `test:ci` in `package.json`. The size budget is `maxBytes` in `size-budget.json`.

Branch protection cannot be set from this repo's workflow. Require the `check` job on `master` in the repository settings.
