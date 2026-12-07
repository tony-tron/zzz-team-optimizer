---
name: zzz-web-optimizer
description: Maintainer workflow and authoring rules for the Zenless Zone Zero Team Composition Optimizer web app (data/characters.json, data/rotations.json, data/sampleBuffs.json, data/changelog.json, 2-Tier EffectBlocks, unit calibrations, and schema evolution).
---
# ZZZ Web Optimizer Maintainer Skill

Use this skill whenever adding new agents, updating Shiyu Defense / Deadly Assault rotations, authoring buffs, or evolving schemas in `tony-tron/zzz-team-optimizer`.

---

## 1. 2-Tier Effect Authoring Rule (Prefer Structured `statEffect` Over Raw Formulas)

Always author new buffs, endgame stages, and agent synergy rules using **Tier 1 Structured `EffectBlock`s** (`statEffect`, `elementMod`, `flat`) with **real in-game numbers** whenever possible. Decompose multi-part in-game buff sentences into **separate `statEffect` cards** instead of packing multiple stats into a single raw `formula` string.

- **Use `elementMod`** (or `slot.weak` / `slot.resistant` on `EndgameStageSlot`) for enemy elemental weaknesses & resistances — never write `Buff('...')` / `Nerf('...')` in canonical JSON.
- **Use `statEffect`** for single-stat bonuses, specialty/attribute/action-scoped buffs, uptime triggers (`exSpecial`, `ultimate`, `anomaly`, `disorder`, `stun`, `chain`, `abloom`, `contamination`, with optional `stacks` and `additionalSources` for `Min(1, src1 + src2)` dual-trigger caps), stun-window multipliers, squad thresholds (`defensiveAssist >= 2`), and squad-count tables.
- **Use `flat`** for unconditional constant strength bonuses/penalties.
- **Use `formula` (Tier 2)** only for genuinely bespoke ~10–15% mechanics that cannot be represented cleanly by `statEffect` (e.g., `Tags.includes('CounterAssist') * 0.5`, `EtherVeilFocus * (...)`, `VortexFocus`, or custom nonlinear expressions). Always use clean built-ins (`Max`, `Min`, `Sqrt`, `Abs`, `Round` — not `Math.*`) and parenthesize comparisons/ternaries inside sums (e.g., `+ (NumDefensiveAssist >= 2)`).

---

## 2. Centralized In-Game Unit Calibration (`src/engine/calibration.ts`)

Never hand-convert percentages inside `statEffect.amount`; always enter the **literal in-game number** (e.g. `15` for `+15% DEF`, `30` for `+30 Anomaly Proficiency`, `-125` for `-125% CRIT DMG`). The engine calibrates all units in one place (`src/engine/calibration.ts`):

| `StatEffectKey` | In-Game Input Example | Compiled Engine Multiplier | Target Variable |
| --- | --- | --- | --- |
| `atkPct` | `15` (`+15% ATK`) | `amount * 0.025` (`0.375`) | `AttackBenefit` / `atkBenefit` |
| `defPct` | `15` (`+15% DEF`) | `amount * 0.025` (`0.375`) | `DefenseBenefit` / `defBenefit` |
| `hpPct` | `20` (`+20% HP`) | `amount * 0.02` (`0.4`) | `HPBenefit` / `hpBenefit` |
| `flatAtk` | `500` (`+500 ATK`) | `amount / 1000` (`0.5`) | `AttackBenefit` / `atkBenefit` |
| `dmgBonusPct` | `30` (`+30% DMG`) | `amount / 100` (`0.3`) | `DamageBonusBenefit` / `damageBonusBenefit` |
| `critRatePct` | `15` (`+15% CRIT Rate`) | `amount / 100` (`0.15`) | `CritRateBenefit` / `critRateBenefit` |
| `critDmgPct` | `40` (`+40% CRIT DMG`) | `amount / 100` (`0.4`) | `CritDamageBenefit` / `critDamageBenefit` |
| `defShredPct` | `20` (`Ignore 20% DEF`) | `amount / 100` (`0.2`) | `DefenseShredBenefit` / `defShredBenefit` |
| `resShredPct` | `20` (`Ignore 20% RES`) | `amount / 100` (`0.2`) | `ResistanceShredBenefit` / `resShredBenefit` |
| `sheerDmgPct` | `15` (`+15% Sheer DMG`) | `amount / 100` (`0.15`) | `SheerDamage` / `sheerDamage` |
| `anomalyDmgPct` | `25` (`+25% Anomaly DMG`) | `amount / 100` (`0.25`) | `TotalAnomalyDamage` / `anomalyDamage` |
| `anomalyProficiency` | `30` (`+30 AP`) | `amount / 300` (`0.1`) | `TotalAnomalyDamage` / `anomalyDamage` |
| `anomalyBuildupPct` | `20` (`+20% Buildup`) | `amount / 100` (`0.2`) | `TotalAnomalyBuildup` / `anomalyBuildup` |
| `abloomDmgPct` | `10` (`+10% Abloom DMG`) | `amount / 100` (`0.1`) | `AbloomDamage` / `abloomDamage` |
| `stunDmgMultPct` | `30` (`+30% Stun DMG Mult`) | `amount / 100` (`0.3`) | `StunDamageMultiplier*` |
| `stunRecoveryReductionPct` | `10` (`-10% Recovery Speed`) | `StunUptime * (amount / 100)` | Combined with uptime trigger |
| `decibels` | `500` (`+500 Decibels`) | `(amount / 3000) * UltimateFocus` | `UltimateFocus` |
| `lacerationDmgPct` | `25` (`+25% Laceration DMG`) | `amount / 100` (`0.25`) | `LacerationDamageBonusBenefit` |
| `sharpDmgPct` | `15` (`+15% Sharp DMG`) | `amount / 100` (`0.15`) | `SharpDamageBonusBenefit` |

---

## 3. Adding or Updating Characters (`data/characters.json`)

1. **Append new agents to the end of `data/characters.json`** — array order defines canonical **Release Date** order in Roster sorting.
2. **Invariants enforced by tests & `validateCharacterSchema`:**
   - Stable kebab-case `id` (`"ye-shunguang"`, `"orphie-and-magus"`). Strip `(TBD)` from `name` and set `released: false` for unreleased agents.
   - `baseStrength` MUST be a multiple of `0.25`.
   - `fieldTime` MUST be `<= 2.0`.
   - `damageBreakdown` sums automatically to `Damage Focus`; omit `benefits.damageBonus` unless intentionally overriding derived `Damage Focus`.
   - Encode special mechanics via `traits` (never hardcode character names in `src/engine/`): `anomalySubtype` (`'frost' | 'honedEdge' | 'auricInk' | 'genesisFlare'`), `dynamicAttributeMode` (`'sunna' | 'yuzuha'`), `forceLeadSlot`, `ignoreStunWindowForMultiplier`.
3. **Changelog attribution & snapshot tests:** Always bump `latestVersion` and prepend a new entry in `data/changelog.json` listing `affectedCharacterIds` so users with sparse local/cloud overrides get accurate `"Upstream Updated (vX.Y.Z)"` conflict diffs, and update expected snapshot counts in `src/data/__tests__/canonicalData.test.ts`.

---

## 4. Investment Modifiers (`Mindscapes`, `Signature W-Engines`, & `Awakened Potential`)

Every agent in `data/characters.json` defines `investmentModifiers` with a non-empty `sigWEngineName`.

1. **Baselines (`baselineInvestment`):**
   - **Standard S-Ranks** default to `M0W0` (positive deltas for `W1–W5` and `M1–M6`).
   - **A-Ranks** default to `M6W5` (missing mindscapes `M(k+1)..M6` and missing W-Engine phases `W(k+1)..W5` automatically subtract negative deltas when configured below `M6W5`; `isFreeInvestment: true` at `M6W5`).
   - **Free S-Ranks** (e.g. Pyrois) explicitly set `baselineInvestment: { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true }` so `M6W5 = 0.00` and missing tiers below `M6W5` subtract negative deltas.
2. **Signature W-Engine (`W1–W5` Overclock) Calibration:**
   - Calibrate `investmentModifiers.sigWEngine` (`W1`) relative to the agent's **realistic accessible `W0` baseline** — including Standard S-Rank W-Engines (*The Brimstone*, *Hellfire Gears*, *Fusion Compiler*, *Weeping Cradle*, *The Restrained*, *Steel Cushion*), free event S-Rank W-Engines, W5 A-Rank W-Engines, and viable off-role Energy Regen W-Engines (not bare no-W-Engine stats).
   - Author **incremental passive-only** refinement steps across `investmentModifiers.wEnginePhases["2".."5"]`: NEVER scale fixed Base ATK or fixed Substats (such as `24% CRIT Rate`, `48% CRIT DMG`, `50% Energy Regen`), NEVER inject `tagsToAdd`, and preserve strict monotonicity (`W0 < W1 < W2 < W3 < W4 < W5`). Use `+25%/step` (`W5 = 2.00×` W1 passive) for Standard S-Ranks, `+15%/step` (`W5 = 1.60×` W1 passive) for Limited S-Ranks and A-Ranks, and official in-game passive curves for free signatures (e.g., Pyrois `Sol Exuvia`: `+1.5%` Ether RES ignore per phase).
3. **Awakened Potential (`P1–P6`) Rules:**
   - Modeled as free progression with **`P6 = 0.00` canonical baseline** (`P6` is pre-baked into the character's canonical `baseStrength`, stats, `synergyBonus`, and `teamSynergy`).
   - Whenever an existing agent receives Awakened Potential (or an automated PR scaffolds `P1–P6` `TODO` placeholders), update the agent's canonical stats to reflect the post-Potential (`P6`) kit, and author **positive** incremental **Tier 1 `EffectBlock`s** across `investmentModifiers.potentials["1".."6"]`.
   - Maintain strict monotonicity (`P0 < P1 < P2 < P3 < P4 < P5 < P6`) and **never inject `tagsToAdd`** on potential tiers (`missing-penalty` subtraction handles `P0–P5` cleanly while preserving exact `P6 = 0.00` baseline parity).
4. **Scoring Precision:**
   - Engine Sums 1–6 round to `0.01` across all 41,664 squads (no `> 3` team filter floor); keep canonical `baseStrength` in `0.25` increments.

---

## 5. Endgame Rotations (`data/rotations.json`)

- **Sync default Endgame tab & date:** Whenever updating a **Shiyu Defense** or **Deadly Assault** rotation in `data/rotations.json`, update that rotation's `updatedAt` (`YYYY-MM-DD`) and also update the initial `useState<EndgameMode>(...)` in `src/features/endgame/EndgameView.tsx` to match that mode (`'shiyu'` when updating Shiyu Defense, `'deadly-assault'` when updating Deadly Assault).

---

## 6. Schema & Formula Evolution Rules

- **Never break existing `UserProfile` documents** in `localStorage` or Firestore (`users/{uid}`).
- When renaming a `Character` dot-path field, add the old-to-new mapping to `CHARACTER_FIELD_RENAME_MAP` in `src/schema/schemaEvolution.ts` so `migrateUserProfile` upgrades existing overrides automatically.
- **Strict CSP:** Never introduce `eval`, `new Function`, or inline script execution anywhere in `src/`.
- **Verification before committing:** Always run `npm run validate:data`, `npm run typecheck`, `npm run test:run`, and `npm run build` (`tsc -b && vite build`).
