# Agent-first RPG web app

**Created:** 2026-12-08
**Status:** Created

Explore making the agent the primary way to work at the game table inside the RPG web app. A player or GM describes an intent, and the workspace presents relevant game state, choices, and controls. Evaluate which workflows benefit from agent-composed views and which controls players need to reach directly during play.

A candidate design is for the in-app agent to describe a view using a validated component schema. The web app would render it with its own Vue components. Existing backend services would own game rules, role checks, visibility, and approval. Character-edit review offers a common workflow for comparison with the [external MCP Apps experience](../agent-first-generative-ui/summary.md).
