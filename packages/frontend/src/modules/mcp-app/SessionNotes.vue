<script setup lang="ts">
import type { NoteResultsView } from "./types";
import copy from "../../shared/i18n/mcp-app.en.json";

defineProps<{ result: NoteResultsView }>();
</script>

<template>
  <section :aria-label="copy.sessionNotes" data-testid="note-results">
    <header>
      <h2>{{ copy.sessionNotes }}</h2>
      <span class="meta">{{ copy.notebook }}</span>
    </header>
    <p class="query">“{{ result.query }}”</p>
    <p v-if="result.matchCount !== undefined" class="meta" data-testid="note-match-count">
      {{ copy.noteMatchCount.replace("{count}", String(result.matchCount)) }}
    </p>
    <ul v-if="result.notes.length" class="list">
      <li v-for="note in result.notes" :key="note.id">
        <details :data-key="`note-${note.id}`">
          <summary :data-testid="`note-${note.id}`">
            <span class="summary-label name">{{ note.title }}</span>
            <span class="meta">{{
              note.source === "literal" ? copy.literalMatch : copy.semanticMatch
            }}</span>
          </summary>
          <p class="detail">{{ note.excerpt }}</p>
        </details>
      </li>
    </ul>
    <p v-else class="detail">
      {{ result.semanticStatus === "ready" ? copy.noRelevantNotes : copy.noMatchingText }}
    </p>
    <p v-if="result.semanticStatus !== 'ready'" class="meta" data-testid="note-coverage">
      {{ result.semanticStatus === "indexing" ? copy.notesIndexing : copy.notesUnavailable }}
    </p>
  </section>
</template>
