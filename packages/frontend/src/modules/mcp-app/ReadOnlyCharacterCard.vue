<script setup lang="ts">
import copy from "../../shared/i18n/mcp-app.en.json";
import PartyCharacterCard from "../game-table/PartyCharacterCard.vue";
import ClassLevelBars from "../class-progression/ClassLevelBars.vue";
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
  <section v-else :aria-label="copy.characterCard">
    <h2>{{ copy.characterCard }}</h2>
    <p data-testid="character-card-unavailable">{{ copy.characterUnavailable }}</p>
  </section>
</template>

<style scoped>
.read-only-card :deep(.attribute-card:disabled),
.read-only-card :deep(.weapon-card:disabled) {
  opacity: 1;
  cursor: default;
}
</style>
