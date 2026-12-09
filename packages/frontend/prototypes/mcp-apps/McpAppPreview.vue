<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  createPreviewSession,
  readFrameMessage,
  type ApplyOutcome,
  type ExampleId,
} from "./preview-session";
import type { HostMessage } from "./types";
import { widgetDocument } from "./widget-document";

const props = defineProps<{
  example: ExampleId;
  prompt: string;
  characterId: string;
  narrow: boolean;
  empty: boolean;
  reviewFirst: boolean;
  outcome: ApplyOutcome;
}>();
const frame = ref<HTMLIFrameElement>();
const height = ref(220);
const session = createPreviewSession();

function sendResult() {
  const data: HostMessage = {
    type: "mcp-preview/render",
    blocks: session.blocks(props.example, props.empty, props.reviewFirst, props.characterId),
  };
  // The sandboxed srcdoc has an opaque origin. Address only this specific frame.
  frame.value?.contentWindow?.postMessage(data, "*");
}

function receive(event: MessageEvent<unknown>) {
  const child = frame.value?.contentWindow;
  if (!child || event.source !== child || event.origin !== "null") return;
  const message = readFrameMessage(event.data);
  if (!message) return;
  if (message.type === "mcp-preview/resize") {
    height.value = Math.min(3000, Math.ceil(message.height));
    return;
  }
  if (message.type !== "mcp-preview/ready") {
    if (!["review", "combined", "roll-review"].includes(props.example)) return;
    session.act(message, props.outcome);
  }
  sendResult();
}

onMounted(() => window.addEventListener("message", receive));
onBeforeUnmount(() => window.removeEventListener("message", receive));
watch(() => [props.empty, props.reviewFirst, props.characterId], sendResult);
</script>

<template>
  <div class="mcp-preview" :class="{ 'mcp-preview--narrow': narrow }">
    <p class="gm-prompt">{{ prompt }}</p>
    <iframe
      ref="frame"
      data-testid="mcp-widget-frame"
      title="Game Table MCP result"
      sandbox="allow-scripts"
      :srcdoc="widgetDocument"
      :style="{ height: height + 'px' }"
    />
  </div>
</template>

<style scoped>
.mcp-preview {
  box-sizing: border-box;
  width: 100%;
  max-width: 46rem;
  margin-inline: auto;
  padding: clamp(0.5rem, 3vw, 2rem);
}
.mcp-preview--narrow {
  max-width: 22rem;
}
.gm-prompt {
  width: fit-content;
  max-width: 90%;
  margin: 0 0 1.25rem auto;
  border-radius: 1rem 1rem 0.25rem 1rem;
  padding: 0.65rem 1rem;
  background: var(--ui-bg-elevated);
  color: var(--ui-text);
  font-size: 0.95rem;
}
iframe {
  display: block;
  width: 100%;
  border: 0;
  /* Match the widget document so the browser composites its canvas over the host. */
  color-scheme: light dark;
  background: transparent;
}
</style>
