<script setup lang="ts">
import McpAppPreview from "./McpAppPreview.vue";
import { applyOutcomes, examples } from "./preview-session";
import { createPrototypeSeed } from "../mock-backend/store";

const characterNames = Object.fromEntries(
  createPrototypeSeed().characters.map(({ id, name }) => [id, name]),
);

function initialState() {
  return {
    narrow: false,
    empty: false,
    reviewFirst: false,
    characterId: "nera",
    outcome: "Success",
    run: 0,
  };
}
</script>

<template>
  <Story title="Prototypes/Game Table MCP Apps" :init-state="initialState">
    <Variant v-for="example in examples" :id="example.id" :key="example.id" :title="example.title">
      <template #default="{ state }">
        <McpAppPreview
          :key="[example.id, state.outcome, state.run].join('-')"
          :example="example.id"
          :prompt="
            example.id === 'character'
              ? `Show me the character card for ${characterNames[state.characterId]}.`
              : example.prompt
          "
          :character-id="state.characterId"
          :narrow="state.narrow"
          :empty="state.empty"
          :review-first="state.reviewFirst"
          :outcome="state.outcome"
        />
      </template>
      <template #controls="{ state }">
        <HstCheckbox v-model="state.narrow" title="Narrow frame" />
        <HstSelect
          v-if="example.id === 'character'"
          v-model="state.characterId"
          title="Character requested by the GM"
          :options="characterNames"
        />
        <HstCheckbox
          v-if="example.id === 'combined'"
          v-model="state.reviewFirst"
          title="Show edit first"
        />
        <template v-if="['combined', 'review', 'roll-review'].includes(example.id)">
          <HstSelect v-model="state.outcome" title="Apply outcome" :options="[...applyOutcomes]" />
          <HstButton @click="state.run++">Restart review</HstButton>
        </template>
        <HstCheckbox v-else v-model="state.empty" title="Empty result" />
      </template>
    </Variant>
  </Story>
</template>
