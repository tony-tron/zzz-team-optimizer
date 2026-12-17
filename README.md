# ZZZ Team Composition Optimizer

**Live App:** [https://zzz-team-optimizer.web.app](https://zzz-team-optimizer.web.app)

A web application for determining optimal **Zenless Zone Zero** team compositions based on your built roster, with automated team suggestions, Dynamic Tier List, and endgame solvers for **Shiyu Defense** and **Deadly Assault**.

## Features

- **Team Composition Optimizer:** Evaluates 3-agent team synergies, rotation DPS, and buff interactions tailored to your roster.
- **Dynamic Tier List & Account Strength:** Tracks roster coverage, element/pillar gaps, and investment breakpoints.
- **Who-To-Build & Pull Advisor:** Simulates horizontal (new agents) and vertical (Mindscapes / W-Engines) upgrades, including Synergy Duos.
- **Endgame Solver:** Generates distinct multi-team lineups for Shiyu Defense, Deadly Assault, and Threshold Simulation.

## Development

```bash
npm ci
npm run dev
```

### Verification

```bash
npm run typecheck
npm run validate:data
npm run test:run
npm run build
```
