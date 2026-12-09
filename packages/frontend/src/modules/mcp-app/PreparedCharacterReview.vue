<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import copy from "../../shared/i18n/mcp-app.en.json";
import CharacterEditReview from "./CharacterEditReview.vue";
import { inputMatchesPreview, record } from "./character-edit-payload.ts";
import type {
  CharacterEditInput,
  CharacterEditReviewStatus,
  CharacterEditReviewView,
  PreparedCharacterEdit,
} from "./types.ts";

const props = defineProps<{
  input?: CharacterEditInput | null;
  proposal?: PreparedCharacterEdit | null;
  supported?: boolean;
  cancelled: boolean;
  applyProposal: (
    gameId: string,
    proposalId: string,
  ) => Promise<{ isError?: boolean; structuredContent?: unknown }>;
}>();
const emit = defineEmits<{ committed: [characterId: string, revision: number] }>();
const outcome = ref<CharacterEditReviewStatus>();
const statusText = ref<string>();
const committedRevision = ref<number>();
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let uncertain = false;

watch(
  () => props.proposal,
  (value) => {
    if (value?.approval === "manual") trackExpiry(value.expiresAt);
  },
  { immediate: true },
);
watch(
  () => props.cancelled,
  (value) => {
    if (value && outcome.value === undefined) finish("unavailable", copy.cancelled);
  },
  { immediate: true },
);

const presentation = computed((): { status: CharacterEditReviewStatus; text?: string } => {
  if (outcome.value) return { status: outcome.value, text: statusText.value };
  if (props.proposal === null) return { status: "fallback" };
  if (!props.proposal) {
    if (props.supported === false) return { status: "fallback", text: copy.unsupported };
    return { status: "waiting" };
  }
  if (props.proposal.approval === "automatic") return { status: "fallback", text: copy.automatic };
  if (props.supported === false) return { status: "fallback", text: copy.unsupported };
  if (props.input === undefined || props.supported === undefined)
    return { status: "waiting", text: copy.waitingForInput };
  if (props.input === null || !inputMatchesPreview(props.input, props.proposal))
    return { status: "fallback" };
  return { status: "review" };
});

const review = computed<CharacterEditReviewView>(() => ({
  characterName: props.proposal?.name ?? "",
  changes: props.proposal?.rows ?? [],
  status: presentation.value.status,
  revision: committedRevision.value,
}));
const mayApprove = computed(
  () => review.value.status === "review" || review.value.status === "error",
);

function finish(status: CharacterEditReviewStatus, text?: string) {
  clearTimeout(expiryTimer);
  outcome.value = status;
  statusText.value = text;
}

function expire() {
  finish("expired", uncertain ? copy.expiredUncertain : copy.expired);
}

function trackExpiry(expiresAt: number) {
  clearTimeout(expiryTimer);
  const remaining = expiresAt - Date.now();
  if (remaining <= 0) {
    if (outcome.value === undefined || outcome.value === "error") expire();
    return;
  }
  expiryTimer = setTimeout(() => trackExpiry(expiresAt), Math.min(remaining, 2_147_483_647));
}

function unconfirmed(expiresAt: number) {
  uncertain = true;
  if (Date.now() >= expiresAt) expire();
  else {
    finish("error");
    trackExpiry(expiresAt);
  }
}

function rejected(data: Record<string, unknown> | undefined, expiresAt: number) {
  const message = typeof data?.message === "string" ? data.message : copy.toolError;
  if (data?.code === "stale_revision") finish("stale");
  else if (data?.code === "proposal_unavailable" && Date.now() >= expiresAt) expire();
  else if (data?.code === "request_cancelled") unconfirmed(expiresAt);
  else finish("unavailable", message);
}

async function apply() {
  const prepared = props.proposal;
  const args = props.input;
  if (!mayApprove.value || !prepared || !args) return;
  if (Date.now() >= prepared.expiresAt) {
    expire();
    return;
  }

  finish("applying");
  try {
    const result = await props.applyProposal(args.gameId, prepared.proposalId);
    const data = record(result.structuredContent);
    if (result.isError) {
      rejected(data, prepared.expiresAt);
      return;
    }
    if (
      data?.kind !== "edit_character" ||
      data.characterId !== args.characterId ||
      typeof data.revision !== "number" ||
      !Number.isSafeInteger(data.revision) ||
      data.revision <= 0
    ) {
      unconfirmed(prepared.expiresAt);
      return;
    }
    committedRevision.value = data.revision;
    finish("applied");
    emit("committed", args.characterId, data.revision);
  } catch (error) {
    const failure = record(error);
    const httpStatus = record(failure?.data)?.status;
    if (httpStatus === 401 || httpStatus === 403) finish("unavailable", copy.accessEnded);
    else if (failure?.code === -32601 || failure?.code === -32602)
      finish("unavailable", copy.unsupported);
    else unconfirmed(prepared.expiresAt);
  }
}

function dismiss() {
  if (review.value.status === "review") finish("dismissed");
}

onUnmounted(() => clearTimeout(expiryTimer));
</script>

<template>
  <CharacterEditReview
    :review="review"
    :status-text="presentation.text"
    :may-approve="mayApprove"
    :may-dismiss="review.status === 'review'"
    @approve="apply"
    @dismiss="dismiss"
  />
</template>
