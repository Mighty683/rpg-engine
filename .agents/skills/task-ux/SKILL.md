---
name: task-ux
description: Research and document a task’s user flow, screen design, and prototype decisions.
---

# Task UX

Write the task’s UX decisions in `docs/tasks/<task>/ux.md`. Use the task, current screens, and research as evidence. Label observations, simulated findings, and assumptions. Record open questions that affect the design.

## Roles and screens

- Define unfamiliar terms. Use the same names for screens and actions in the flow, prototype, and handover.
- List actions in a `Role | Action | Screen or control | Scope` table. Start each action with a verb. Mark deferred work.
- Describe what each role can see or change. Name the prototype component for the interaction and record what you checked.

## User flow

Start with the role, goal, and entry screen. Draw a Mermaid `flowchart` for the changed task.

- Give each screen a titled `subgraph`. Nest drawers, panels, and dialogs inside their host.
- Put actions and outcomes where the user sees them. Use arrows to show the next step or return path. Label branches with the choice or result.
- Show what gets saved, how errors appear, and how the user recovers when those details affect the flow. Put API and database details, transaction order, and event delivery in `tech.md`.

## State diagram

Use `stateDiagram-v2` when a state changes what a user can see or do. Name each state, describe its visible effect, and label each transition with the action or event that causes it. Include the role or condition when it matters.

Keep diagrams in fenced Mermaid blocks in `ux.md`. Use labels that make sense in plain text and check the rendered diagrams in the intended viewer.

## Examples

These examples use a fictional library. Choose roles, screens, and states from the task you are documenting.

### User flow

A reader finds a book, places a hold, and checks its status.

| Role | Action | Screen or control | Scope |
| --- | --- | --- | --- |
| Reader | Place a hold | Book details → Choose pickup branch | Selected book |
| Reader | Check hold status | My holds | Reader’s own holds |

```mermaid
flowchart TD
    subgraph catalog["Catalog"]
        selectBook["Select a book"]
    end

    subgraph details["Book details"]
        placeHold["Place a hold"]
        saved["Hold confirmation"]
        viewHolds["Open My holds"]
        subgraph pickup["Choose pickup branch dialog"]
            selectBranch["Select a branch"]
            confirm["Confirm pickup branch"]
            cancel["Cancel"]
        end
    end

    subgraph holds["My holds"]
        status["Read hold status"]
    end

    selectBook --> placeHold --> selectBranch
    selectBranch --> confirm -->|Saved| saved
    selectBranch --> cancel --> placeHold
    saved --> viewHolds --> status
```

### State diagram

In My holds, a waiting reader can cancel the request. When the book is ready, the reader sees the pickup branch. Cancelled and collected holds appear in the reader’s history.

```mermaid
stateDiagram-v2
    Waiting --> Ready: Librarian sets the book aside
    Waiting --> Cancelled: Reader cancels the hold
    Ready --> Collected: Reader picks up the book
```
