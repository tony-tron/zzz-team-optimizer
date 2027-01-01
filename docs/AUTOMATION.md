# Data Validation & Automated Draft PR Workflows

This repository pairs strict CI validation (`npm run validate:data`) with scheduled, Draft-PR-only GitHub Actions workflows that keep Endgame rotations and agent rosters up to date without ever pushing directly to `main`.

---

## 1. Canonical Data Validation CLI (`npm run validate:data`)

Entrypoint: `scripts/validate-data.ts`

Checks enforced on every pull request and push to `main` (in `.github/workflows/firebase-hosting.yml`, right after `npm run typecheck`):

1. **`data/characters.json`:**
   - Non-empty array with unique kebab-case IDs and valid `rank` (`"S"` | `"A"`).
   - Full `validateCharacterSchema` invariants (`baseStrength` in `0.25` increments, `fieldTime <= 2.0`, valid predicates, finite numeric maps).
   - Strict `validateEffectBlockArray` + AST `lintFormula` (fails on both errors **and** warnings such as operator precedence ambiguity) across `synergyBonus`, `teamSynergy`, and `investmentModifiers` (`sigWEngine`, `mindscapes`, & `potentials`).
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
- **Schedule:** Thursdays at `21:00 America/Los_Angeles` (`workflow_dispatch` triggered by Antigravity Pro cron, plus manual `workflow_dispatch`)
- **Script:** `scripts/check-rotations.ts`
- **Behavior:**
  - Fetches structured schedule data (`vars.ZZZ_ROTATION_FEED_URL` override or default `spiritfxxxx/buhflipexplode` GitHub raw JSONs: `zzz/sd/sd-versions.json`, `zzz/da/da-versions.json`, `assets/zzz/buffs.json`, and `assets/zzz/enemies.json`) with a 10s timeout. Exits cleanly (`exit 0`) without failing CI if the upstream source is unreachable or unchanged.
  - Selects active Shiyu Defense (Frontier 4 & 5) and Deadly Assault (3-boss Trial Mode) phases by UTC date, inferring 14-day Friday-aligned windows for trailing phases with placeholder dates, and skips seasons already synced in `data/rotations.json` so hand-calibrated effects are never overwritten.
  - Matches bosses/buffs against `data/sampleBuffs.json` (preferring `-mechanics` entries and stripping redundant `elementMod` blocks for Deadly Assault bosses). Unrecognized mechanics emit safe `0`-weight `TODO` placeholder blocks and checklist items (with upstream buff descriptions) in the Draft PR body so CI stays green while alerting the maintainer.
  - Updates `data/rotations.json`, prepends a draft entry to `data/changelog.json`, gates PR creation via `npm run validate:data` (so canonical snapshot counts in `src/data/__tests__/canonicalData.test.ts` do not block draft creation before maintainer review), and opens a **Draft PR** (`auto/rotation-YYYY-MM-DD`).

### New / Upcoming Agent & Awakened Potential Check
- **Workflow:** `.github/workflows/new-agent-check.yml`
- **Schedule:** Tuesdays at `21:00 America/Los_Angeles` (`workflow_dispatch` triggered by Antigravity Pro cron, plus manual `workflow_dispatch`)
- **Script:** `scripts/check-new-agents.ts`
- **Behavior:**
  - **New / Upcoming Agents:** Compares structured upstream agent entries (`vars.ZZZ_AGENT_FEED_URL` override or `EnkaNetwork/API-docs` `store/zzz/avatars.json` + `locs.json` + `weapons.json` merged with ZZZ Fandom Wiki `Category:Playable_Agents` fallback) against `data/characters.json` using canonical IDs and full-name aliases (`matchExistingCharacter`). Scaffolds any missing agent as `released: false` with pre-filled rank/attribute/specialty/signature W-Engine metadata, starter `investmentModifiers`, and neutral placeholder weights.
  - **Automatic Release Promotion:** Cross-checks existing `released: false` agents in `data/characters.json` against ZZZ Fandom Wiki `Category:Playable_Agents` (and any `released: true` entries in custom feeds), automatically promoting newly playable agents to `released: true` one-way without ever demoting existing agents or promoting freshly scaffolded stubs in the same run.
  - **Active S-Rank UP Banners (`onBanner: true`):** Syncs currently rate-up S-Rank agents (covering the featured agent, their Mindscapes, and their Signature W-Engine; A-Ranks and free Awakened Potentials excluded) and per-character `bannerEndDate` (parsed from `{{Signal Search Infobox}}` `time_end` and cleared when banners end) from ZZZ Fandom Wiki `Exclusive_Channel` and `Exclusive_Rescreening` (`Current Event Run` -> `{{Signal Search Pool}}` `agent_S_F`, with optional `vars.ZZZ_BANNER_FEED_URL` override). Fails safe without clearing existing `onBanner` flags if the feed is unavailable or matches no known S-Rank, and adds a rerun/UP calibration reminder to the Draft PR review checklist whenever new `onBanner: true` agents are added.
  - **Awakened Potential (`P1–P6`):** Independently checks `vars.ZZZ_POTENTIAL_FEED_URL` -> ZZZ Fandom Wiki `Potential_Vision/Skills` (`prop=links`, matching `File:Agent <Name> Icon.png` entries) against existing characters in `data/characters.json`. Agents that already have `investmentModifiers.potentials["1".."6"]` are skipped idempotently; newly detected agents receive schema-valid `0`-weight `P1–P6` `TODO` placeholders, a `data/changelog.json` entry, and a dedicated maintainer review checklist referencing `.agents/skills/zzz-web-optimizer/SKILL.md`.
  - **Pre-PR Validation:** Runs `npm run validate:data` before opening the **Draft PR** (`auto/agents-YYYY-MM-DD`) so strict schema, AST formula lint, and asset checks pass without failing on snapshot assertions (`canonicalData.test.ts`) prior to maintainer finalization.

---

## 3. Local Dry-Run & Fixture Testing

You can test either automation script safely without writing to `data/`:

```bash
npm run validate:data
npx tsx scripts/check-rotations.ts --dry-run
npx tsx scripts/check-rotations.ts --dry-run --date 2026-12-11
npx tsx scripts/check-new-agents.ts --dry-run
```

To simulate a detected update locally with a fixture JSON file (`scripts/check-new-agents.ts --fixture` accepts either a legacy array of agents or `{ "agents": [...], "potentials": [...], "releasedAgents": [...], "bannerAgents": [...] }`):

```bash
npx tsx scripts/check-rotations.ts --dry-run --fixture /path/to/rotations-feed.json
npx tsx scripts/check-new-agents.ts --dry-run --fixture /path/to/agents-and-potentials-feed.json
```

---

## 4. Safety & GitHub Actions `GITHUB_TOKEN` Caveat

- **Draft PRs Only:** Both workflows pass `draft: true` to `peter-evans/create-pull-request@v7` and never commit directly to `main`. Every automated PR must be manually reviewed (verifying in-game kit numbers, calibrated Tier 1 `EffectBlock`s, `baseStrength`/`fieldTime` weights, Awakened Potential `P1–P6` tiers, and `canonicalData.test.ts` snapshot counts per `.agents/skills/zzz-web-optimizer/SKILL.md`, then running `npm run validate:data && npm run typecheck && npm run test:run && npm run build`) before clicking **Ready for review**.
- **`GITHUB_TOKEN` PR Trigger Limitation:** By default, GitHub Actions suppresses `pull_request` workflows (including `.github/workflows/firebase-hosting.yml` Firebase Preview deploys) on PRs opened using the default `secrets.GITHUB_TOKEN` to prevent recursive workflow loops. To generate a Firebase Hosting preview URL for an automated Draft PR:
  1. Close and immediately reopen the PR as a maintainer (or run `workflow_dispatch` on CI), **or**
  2. Configure a scoped repository PAT / GitHub App installation token secret and pass it via `token:` in `peter-evans/create-pull-request@v7`.
