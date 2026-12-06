# Data Validation & Automated Draft PR Workflows

This repository pairs strict CI validation (`npm run validate:data`) with scheduled, Draft-PR-only GitHub Actions workflows that keep Endgame rotations and agent rosters up to date without ever pushing directly to `main`.

---

## 1. Canonical Data Validation CLI (`npm run validate:data`)

Entrypoint: `scripts/validate-data.ts`

Checks enforced on every pull request and push to `main` (in `.github/workflows/firebase-hosting.yml`, right after `npm run typecheck`):

1. **`data/characters.json`:**
   - Non-empty array with unique kebab-case IDs and valid `rank` (`"S"` | `"A"`).
   - Full `validateCharacterSchema` invariants (`baseStrength` in `0.25` increments, `fieldTime <= 2.0`, valid predicates, finite numeric maps).
   - Strict `validateEffectBlockArray` + AST `lintFormula` (fails on both errors **and** warnings such as operator precedence ambiguity) across `synergyBonus`, `teamSynergy`, and `investmentModifiers` (`sigWEngine` & `mindscapes`).
   - Compiles every `EffectBlock` via `compileEffectBlocks` and checks compiled expressions for errors.
2. **`data/rotations.json`:**
   - Unique preset IDs, valid modes, matching `slots.length === teamCount`, no overlap between `weak` and `resistant` attributes on any slot, and strict `EffectBlock` + `lintFormula` validation across all slot effects and `buffOptions`.
3. **`data/sampleBuffs.json`:**
   - Unique IDs, valid categories, and strict `EffectBlock` + `lintFormula` validation across all stage & boss buffs.
4. **`data/changelog.json`:**
   - `latestVersion` matches `entries[0].version`, unique version numbers, and all `affectedCharacterIds` resolve to real character IDs in `data/characters.json`.
5. **Public Static Assets (`public/`):**
   - Verifies PWA manifest/Apple icons (`favicon.svg`, `apple-touch-icon.png`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`) and all official Attribute, Specialty, and Anomaly Subtype icon paths exist on disk and are non-empty.

---

## 2. Scheduled Draft PR Workflows

### Endgame Rotation Sync
- **Workflow:** `.github/workflows/rotation-check.yml`
- **Schedule:** Mondays & Fridays at `06:00 UTC` (plus manual `workflow_dispatch`)
- **Script:** `scripts/check-rotations.ts`
- **Behavior:**
  - Fetches structured schedule data (`ZZZ_ROTATION_FEED_URL` or fallback endpoint) with a 10s timeout. Exits cleanly (`exit 0`) without failing CI if the upstream source is unreachable or unchanged.
  - Matches bosses/buffs against `data/sampleBuffs.json`. Unrecognized mechanics emit safe `0`-weight `TODO` placeholder blocks and checklist items in the Draft PR body so CI stays green while alerting the maintainer.
  - Updates `data/rotations.json`, prepends a draft entry to `data/changelog.json`, validates via `npm run validate:data && npm run test:run`, and opens a **Draft PR** (`auto/rotation-YYYY-MM-DD`).

### New / Upcoming Agent Check
- **Workflow:** `.github/workflows/new-agent-check.yml`
- **Schedule:** Wednesdays at `06:00 UTC` (plus manual `workflow_dispatch`)
- **Script:** `scripts/check-new-agents.ts`
- **Behavior:**
  - Compares structured upstream agent entries (`ZZZ_AGENT_FEED_URL` or public API) against `data/characters.json`.
  - For any missing agent, scaffolds a schema-valid stub with `released: false`, pre-filled rank/attribute/specialty metadata, and neutral placeholder weights, plus a maintainer checklist referencing `.agents/skills/zzz-web-optimizer/SKILL.md`.
  - Opens a **Draft PR** (`auto/agents-YYYY-MM-DD`).

---

## 3. Local Dry-Run & Fixture Testing

You can test either automation script safely without writing to `data/`:

```bash
npm run validate:data
npx tsx scripts/check-rotations.ts --dry-run
npx tsx scripts/check-new-agents.ts --dry-run
```

To simulate a detected update locally with a fixture JSON file:

```bash
npx tsx scripts/check-rotations.ts --dry-run --fixture /path/to/rotations-feed.json
npx tsx scripts/check-new-agents.ts --dry-run --fixture /path/to/agents-feed.json
```

---

## 4. Safety & GitHub Actions `GITHUB_TOKEN` Caveat

- **Draft PRs Only:** Both workflows pass `draft: true` to `peter-evans/create-pull-request@v7` and never commit directly to `main`. Every automated PR must be manually reviewed (verifying in-game kit numbers, calibrated Tier 1 `EffectBlock`s, and `baseStrength`/`fieldTime` weights per `.agents/skills/zzz-web-optimizer/SKILL.md`) before clicking **Ready for review**.
- **`GITHUB_TOKEN` PR Trigger Limitation:** By default, GitHub Actions suppresses `pull_request` workflows (including `.github/workflows/firebase-hosting.yml` Firebase Preview deploys) on PRs opened using the default `secrets.GITHUB_TOKEN` to prevent recursive workflow loops. To generate a Firebase Hosting preview URL for an automated Draft PR:
  1. Close and immediately reopen the PR as a maintainer (or run `workflow_dispatch` on CI), **or**
  2. Configure a scoped repository PAT / GitHub App installation token secret and pass it via `token:` in `peter-evans/create-pull-request@v7`.
