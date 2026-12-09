<script setup lang="ts">
import copy from "../../shared/i18n/mcp-app.en.json";
import ThrowResultCard from "../game-table/ThrowResultCard.vue";
import type { RollHistoryView } from "./types";

defineProps<{ rolls: RollHistoryView["rolls"] }>();
</script>

<template>
  <section :aria-label="copy.recentRolls" data-testid="roll-history">
    <header>
      <h2>{{ copy.recentRolls }}</h2>
      <span class="meta">{{ copy.gmVisible }}</span>
    </header>
    <ul v-if="rolls.length" class="grid gap-small">
      <ThrowResultCard v-for="roll in rolls" :key="roll.id" :entry="roll" read-only />
    </ul>
    <p v-else class="detail">{{ copy.emptyRolls }}</p>
  </section>
</template>
