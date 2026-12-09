<script setup lang="ts">
import ThrowResultCard from "../../src/modules/game-table/ThrowResultCard.vue";
import type { RollHistoryBlock } from "./types";

defineProps<{ rolls: RollHistoryBlock["rolls"] }>();
</script>

<template>
  <section aria-label="Recent rolls">
    <header>
      <h2>Recent rolls</h2>
      <span class="meta">Visible to this GM</span>
    </header>
    <ul v-if="rolls.length" class="grid gap-small">
      <ThrowResultCard v-for="roll in rolls" :key="roll.id" :entry="roll" read-only />
    </ul>
    <p v-else class="detail">No rolls visible to this GM.</p>
  </section>
</template>
