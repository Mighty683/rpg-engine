<script setup lang="ts">
import PartyCharacterCard from "../../src/modules/game-table/PartyCharacterCard.vue";
import ClassLevelBars from "../../src/modules/class-progression/ClassLevelBars.vue";
import type { CharacterCardBlock } from "./types";

defineProps<{ character: CharacterCardBlock["character"] }>();
</script>

<template>
  <UApp v-if="character" :toaster="null">
    <ul class="table-cards-compact read-only-card grid min-w-0" :aria-label="character.name">
      <PartyCharacterCard :member="{ ...character, canRoll: false }">
        <template #class-progression>
          <ClassLevelBars
            :entries="
              character.classSummary ?? character.classes.map((name) => ({ name, level: null }))
            "
          />
        </template>
      </PartyCharacterCard>
    </ul>
  </UApp>
  <section v-else aria-label="Character card">
    <h2>Character card</h2>
    <p data-testid="character-card-unavailable">Character unavailable.</p>
  </section>
</template>

<style scoped>
.read-only-card :deep(.attribute-card:disabled),
.read-only-card :deep(.weapon-card:disabled) {
  opacity: 1;
  cursor: default;
}
</style>
