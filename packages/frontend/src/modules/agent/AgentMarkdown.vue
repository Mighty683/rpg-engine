<script lang="ts">
import MarkdownIt from "markdown-it";

// Replies are untrusted. Markdown-it escapes raw HTML and rejects dangerous link schemes.
const markdown = new MarkdownIt({ html: false, breaks: true });
markdown.renderer.rules.image = (tokens, index) =>
  markdown.utils.escapeHtml(tokens[index]!.content);
</script>

<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{ text: string }>();
const html = computed(() => markdown.render(props.text));
</script>

<template>
  <div class="agent-markdown wrap-anywhere overflow-x-auto" v-html="html"></div>
</template>

<style scoped>
.agent-markdown > :deep(* + *) {
  margin-block-start: var(--spacing-tight);
}

.agent-markdown :deep(ol),
.agent-markdown :deep(ul) {
  padding-inline-start: var(--spacing-list-indent);
}

.agent-markdown :deep(ol) {
  list-style: decimal;
}

.agent-markdown :deep(ul) {
  list-style: disc;
}

.agent-markdown :deep(h1),
.agent-markdown :deep(h2),
.agent-markdown :deep(h3),
.agent-markdown :deep(h4),
.agent-markdown :deep(h5),
.agent-markdown :deep(h6) {
  font-weight: 600;
}

.agent-markdown :deep(a) {
  text-decoration: underline;
}

.agent-markdown :deep(pre) {
  overflow-x: auto;
}

.agent-markdown :deep(td),
.agent-markdown :deep(th) {
  padding-inline-end: var(--spacing-small);
}
</style>
