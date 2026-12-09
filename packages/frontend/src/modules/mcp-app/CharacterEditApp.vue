<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from "vue";
import PreparedCharacterReview from "./PreparedCharacterReview.vue";
import { characterEditBridge } from "./bridge.ts";
import { characterEditInput, preparedCharacterEdit } from "./character-edit-payload.ts";
import type { CharacterEditInput, PreparedCharacterEdit } from "./types.ts";

const input = shallowRef<CharacterEditInput | null>();
const proposal = shallowRef<PreparedCharacterEdit | null>();
const supported = shallowRef<boolean>();
const cancelled = shallowRef(false);
const bridge = characterEditBridge({
  input(args) {
    if (input.value === undefined) input.value = characterEditInput(args) ?? null;
  },
  result(data) {
    if (proposal.value === undefined) proposal.value = preparedCharacterEdit(data) ?? null;
  },
  cancel() {
    cancelled.value = true;
  },
});
onMounted(async () => {
  try {
    supported.value = await bridge.connect();
  } catch {
    supported.value = false;
  }
});
onUnmounted(() => {
  void bridge.close();
});
</script>

<template>
  <PreparedCharacterReview
    :input="input"
    :proposal="proposal"
    :supported="supported"
    :cancelled="cancelled"
    :apply-proposal="bridge.apply"
  />
</template>
