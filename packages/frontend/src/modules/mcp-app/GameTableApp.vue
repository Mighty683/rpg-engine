<script setup lang="ts">
import { computed, onMounted, onUnmounted, shallowRef } from "vue";
import { App, PostMessageTransport } from "@modelcontextprotocol/ext-apps";
import PreparedCharacterReview from "./PreparedCharacterReview.vue";
import { characterEditInput, preparedCharacterEdit, record } from "./character-edit-payload.ts";
import PreparedRollReview from "./PreparedRollReview.vue";
import ReadOnlyCharacterCard from "./ReadOnlyCharacterCard.vue";
import RecentRolls from "./RecentRolls.vue";
import SessionNotes from "./SessionNotes.vue";
import copy from "../../shared/i18n/mcp-app.en.json";
import { readGameTableBlocks } from "./game-table-payload.ts";
import type { ComposedEditBlock, GameTableBlock } from "./types";

const input = shallowRef<Record<string, unknown>>();
const canApplyRoll = shallowRef(false);
const canApplyEdit = shallowRef<boolean>();
const refreshFailed = shallowRef(false);
const receipt = shallowRef<{ id: string; revision: number }>();
const refreshing = shallowRef(false);
const cancelled = shallowRef(false);
const blocks = shallowRef<GameTableBlock[]>();
const status = shallowRef(copy.waitingForResult);
const app = new App(
  { name: "rpg-engine-game-table", version: "1.0.0" },
  {},
  {
    strict: true,
    autoResize: true,
  },
);
app.addEventListener("toolinput", ({ arguments: args }) => {
  input.value ??= args;
});
app.addEventListener("toolresult", (result) => {
  if (blocks.value) return;
  blocks.value = result.isError ? undefined : readGameTableBlocks(result.structuredContent);
  status.value = blocks.value ? "" : copy.fallback;
});
app.addEventListener("toolcancelled", () => {
  cancelled.value = true;
  status.value = copy.cancelled;
});
onMounted(() => {
  void app
    .connect(new PostMessageTransport(window.parent, window.parent), { timeout: 10_000 })
    .then(() => {
      const tool = app.getHostContext()?.toolInfo?.tool.name;
      canApplyEdit.value =
        (!tool || tool === "present_table") && !!app.getHostCapabilities()?.serverTools;
      canApplyRoll.value =
        (!tool || tool === "prepare_throw") && !!app.getHostCapabilities()?.serverTools;
    })
    .catch(() => {
      canApplyEdit.value = false;
      status.value = copy.fallback;
    });
});
function applyProposal(gameId: string, proposalId: string) {
  return app.callServerTool(
    { name: "apply_proposal", arguments: { gameId, proposalId } },
    { timeout: 15_000 },
  );
}
const composedEdit = computed(() =>
  blocks.value?.find((block) => block.type === "proposal-review"),
);

function editInput(block: ComposedEditBlock) {
  const args = input.value;
  if (!args) return undefined;
  const refs = args.blocks;
  const partyFirst = blocks.value?.[0]?.type === "character-card";
  if (
    args.gameId !== block.gameId ||
    !Array.isArray(refs) ||
    refs.length !== 2 ||
    record(refs[partyFirst ? 0 : 1])?.type !== "party"
  )
    return null;
  const edit = record(refs[partyFirst ? 1 : 0]);
  if (edit?.type !== "character-edit" || edit.proposalId !== block.proposalId) return null;
  return (
    characterEditInput({
      gameId: args.gameId,
      id: block.characterId,
      changes: block.preview.changes,
    }) ?? null
  );
}

async function refreshCard() {
  const edit = composedEdit.value;
  const confirmed = receipt.value;
  if (!edit || !confirmed || refreshing.value) return;
  refreshing.value = true;
  refreshFailed.value = true;
  try {
    const result = await app.callServerTool(
      { name: "get_table", arguments: { gameId: edit.gameId } },
      { timeout: 15_000 },
    );
    const updated =
      !result.isError &&
      readGameTableBlocks(result.structuredContent)?.find(
        (block) =>
          block.type === "character-card" &&
          block.character?.id === confirmed.id &&
          block.character.revision >= confirmed.revision,
      );
    if (!updated) return;
    blocks.value = blocks.value?.map((block) =>
      block.type === "character-card" && block.character?.id === confirmed.id ? updated : block,
    );
    refreshFailed.value = false;
  } catch {
    // The edit already committed. Keep its receipt and allow a read retry.
  } finally {
    refreshing.value = false;
  }
}

function committed(id: string, revision: number) {
  receipt.value = { id, revision };
  void refreshCard();
}
onUnmounted(() => {
  void app.close();
});
</script>

<template>
  <div class="game-table-view">
    <template v-for="(block, index) in blocks" :key="index">
      <div v-if="block.type === 'character-card'" class="character-card">
        <ReadOnlyCharacterCard :character="block.character" />
      </div>
      <PreparedCharacterReview
        v-else-if="block.type === 'proposal-review'"
        :key="block.proposalId"
        :input="editInput(block)"
        :proposal="preparedCharacterEdit(block)"
        :supported="canApplyEdit"
        :cancelled="cancelled"
        :apply-proposal="applyProposal"
        @committed="committed"
      />
      <PreparedRollReview
        v-else-if="block.type === 'roll-review'"
        :key="block.proposalId"
        :block="block"
        :input="input"
        :supported="canApplyRoll"
        :cancelled="cancelled"
        :apply="applyProposal"
      />
      <RecentRolls v-else-if="block.type === 'roll-history'" :rolls="block.rolls" />
      <SessionNotes v-else-if="block.type === 'note-results'" :result="block" />
    </template>
    <p v-if="refreshFailed && !refreshing" data-testid="refresh-failed" role="status">
      {{ copy.refreshFailed }}
      <button type="button" data-testid="retry-refresh" @click="refreshCard">
        {{ copy.retryRefresh }}
      </button>
    </p>
    <p v-if="blocks?.length === 0" class="empty-result" data-testid="empty-result" role="status">
      {{ copy.emptyParty }}
    </p>
    <p v-else-if="status" class="empty-result" role="status">{{ status }}</p>
  </div>
</template>
