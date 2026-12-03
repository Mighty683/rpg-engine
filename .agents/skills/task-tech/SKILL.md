---
name: task-tech
description: Research affected modules and document technical decisions for a task.
---

# Task Tech

Read the task UX when available, plus relevant implementation, tests, and architecture guidance. Follow the real entry points and carry forward agreed behavior. Keep implementation sequencing in the plan.

Write `docs/tasks/<task>/tech.md` and link it from the task summary. Cover the decisions needed to build the feature.

## Architecture

Use one Mermaid `flowchart` with nested `subgraph` boxes. Include just enough to show who owns the change.

| Level | What to show |
| --- | --- |
| C1 · Systems | We skip this level as our application is not complex system 
| C2 · Containers | Frontend and backend boxes, plus the user and any external system involved. |
| C3 · Modules | The screen or feature inside the frontend and the owning module inside the backend. |
| C4 · Code | The frontend component and HTTP method and route for each relevant endpoint. |

In a document editor, one dialog lets an author request a translation and decide whether to save it.

```mermaid
flowchart LR
    author["Author"]
    subgraph web["Frontend"]
        subgraph editor["Document editor"]
            dialog["TranslationDialog"]
        end
    end
    subgraph api["Backend"]
        subgraph translation["Translation module"]
            suggest["POST /translation-suggestions"]
        end
        subgraph documents["Documents module"]
            save["PATCH /documents/{id}"]
        end
    end
    author -->|Reviews translation| dialog
    dialog -->|Requests suggestion| suggest
    suggest -->|Translates text| provider["AI provider"]
    dialog -->|Applies edit| save
```

## User action sequences

Use a separate `sequenceDiagram` when call order matters. Show the user action, the calls that explain it, and the visible outcome. Include a branch only when it changes the decision being documented.

### Request a translation

```mermaid
sequenceDiagram
    actor Author
    participant UI as TranslationDialog
    participant API as Translation module
    participant AI as AI provider
    Author->>UI: Translate selection
    UI->>API: Request suggestion
    API->>AI: Translate text
    AI-->>API: Translation
    API-->>UI: Suggestion
    UI-->>Author: Show preview
```

### Apply or discard

```mermaid
sequenceDiagram
    actor Author
    participant UI as TranslationDialog
    participant Docs as Documents module
    alt Apply
        Author->>UI: Apply
        UI->>Docs: Save approved edit
        Docs-->>UI: Saved
        UI-->>Author: Show updated text
    else Discard
        Author->>UI: Discard
        UI-->>Author: Close preview
    end
```

## Data model

```mermaid
erDiagram
    characters ||..o{ character_class_levels : has
    game_classes ||..o{ character_class_levels : defines
```

- **Model the affected domain.** Use a scoped Mermaid `erDiagram` with actual table names, cardinality, and optionality. Include changed tables and their immediate dependencies. Show keys when they explain a relationship. Mark proposed designs and identify the relevant migrations and application code in the task document.
- **Document enforcement.** State each affected invariant beside the diagram and identify the migration and named constraint, service check, or transaction that enforces it. Cover relevant ownership scope, composite keys, conditional uniqueness, deletion behavior, and index purpose. SQL migrations are authoritative for PostgreSQL constraints and indexes. Keep the Drizzle declarations and runtime grants aligned with the resulting schema.
  In migration `005_game_ownership.sql`, `characters_game_controller_fk` uses `(game_id, player_id)` to keep a character's controlling membership in the same game. `players_active_character_fk` includes the membership ID so a player can select only a character they control.
- **Document rollout.** Describe migration order, existing-row preconditions or backfills, deployment compatibility, and recovery after a failed deployment. Include runtime-role grants and seed changes when applicable. Provide reproducible local migration and seed commands, the roles that run them, and the effect of any destructive reset. Record fresh-install and representative upgrade evidence in `handover.md` for the paths affected by the change.
- Document needed migrations using <here>

## OpenAPI

For unchanged HTTP contracts, state that no schema update is needed. Link a machine-readable OpenAPI 3.1 `openapi.yaml` beside `tech.md` for HTTP changes. Cover changed operations, schemas, authorization, and errors. Reuse canonical components and validate the task contract with the repository's existing tooling.
