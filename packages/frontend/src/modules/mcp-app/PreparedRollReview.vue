<script setup lang="ts">
import { computed, ref, onUnmounted } from "vue";
import copy from "../../shared/i18n/mcp-app.en.json";
import { record } from "./character-edit-payload.ts";
import { readGameTableBlocks } from "./game-table-payload.ts";
import type { PreparedRollBlock, CharacterEditReviewStatus, RollHistoryView } from "./types";
import RecentRolls from "./RecentRolls.vue";
import RollApproval from "./RollApproval.vue";

const props = defineProps<{
  block: PreparedRollBlock;
  input?: Record<string, unknown>;
  supported: boolean;
  cancelled: boolean;
  apply: (
    gameId: string,
    proposalId: string,
  ) => Promise<{ isError?: boolean; structuredContent?: unknown }>;
}>();
const state = ref<CharacterEditReviewStatus>("review");
const message = ref("");
const rolls = ref<RollHistoryView["rolls"]>([]);
const expired = ref(Date.parse(props.block.expiresAt) <= Date.now());
const timer = setTimeout(
  () => {
    expired.value = true;
  },
  Math.max(0, Date.parse(props.block.expiresAt) - Date.now()),
);
onUnmounted(() => clearTimeout(timer));
function matchesInput() {
  const { input, block } = props;
  if (!input || Object.keys(input).length !== Object.keys(block.input).length) return false;
  return Object.entries(block.input).every(
    ([key, value]) =>
      Object.hasOwn(input, key) && JSON.stringify(value) === JSON.stringify(input[key]),
  );
}
const presentation = computed(() => {
  if (state.value !== "review" && state.value !== "error")
    return { status: state.value, text: message.value };
  if (props.cancelled) return { status: "unavailable", text: copy.cancelled } as const;
  if (props.block.approval !== "manual")
    return { status: "fallback", text: copy.automatic } as const;
  if (expired.value) return { status: "expired", text: copy.rollExpired } as const;
  if (!props.supported || !matchesInput())
    return { status: "waiting", text: copy.fallback } as const;
  return { status: state.value, text: message.value };
});
function finish(status: CharacterEditReviewStatus, text: string) {
  state.value = status;
  message.value = text;
}
async function approve() {
  if (!["review", "error"].includes(presentation.value.status)) return;
  const { gameId } = props.block.input;
  finish("applying", copy.rolling);
  try {
    const reply = await props.apply(gameId, props.block.proposalId);
    const data = record(reply.structuredContent);
    if (reply.isError && data?.code === "stale_revision") {
      finish("stale", copy.staleRoll);
      return;
    }
    if (reply.isError && data?.code !== "request_cancelled") {
      finish("unavailable", typeof data?.message === "string" ? data.message : copy.fallback);
      return;
    }
    const result = record(data?.throw);
    const [history] =
      readGameTableBlocks({
        presentation: { blocks: [{ type: "roll-history", rolls: [result] }] },
      }) ?? [];
    if (
      data?.kind === "roll" &&
      result?.private === props.block.private &&
      typeof result.id === "string" &&
      history?.type === "roll-history"
    ) {
      rolls.value = history.rolls;
      finish("applied", copy.rollRecorded);
      return;
    }
  } catch (error) {
    const failure = record(error);
    const status = record(failure?.data)?.status;
    if (status === 401 || status === 403 || failure?.code === -32601) {
      finish("unavailable", status ? copy.accessEnded : copy.unsupported);
      return;
    }
  }
  finish("error", copy.uncertain);
}
</script>
<template>
  <RollApproval
    :review="{ ...block, status: presentation.status }"
    :status-text="presentation.text"
    @approve="approve"
    @dismiss="finish('dismissed', copy.dismissed)"
  />
  <RecentRolls v-if="rolls.length" :rolls="rolls" />
</template>
