<script setup lang="ts">
import { computed } from "vue";
import DieIcon from "../../shared/design-system/domain/DieIcon.vue";
import copy from "../../shared/i18n/mcp-app.en.json";
import type { CharacterEditReviewView, ReviewValue } from "./types.ts";

const props = defineProps<{
  review: CharacterEditReviewView;
  statusText?: string;
  mayApprove?: boolean;
  mayDismiss?: boolean;
}>();
const emit = defineEmits<{ approve: []; dismiss: [] }>();
const statusText = computed(() => {
  if (props.statusText !== undefined) return props.statusText;
  const { status, revision } = props.review;
  if (status === "applied" && revision !== undefined)
    return copy.appliedRevision.replace("{revision}", String(revision));
  if (status === "error") return copy.uncertain;
  if (status === "waiting") return copy.preparing;
  if (status === "review" || status === "unavailable") return "";
  return copy[status];
});
const showApprove = computed(() => props.mayApprove === true || props.review.status === "applying");
const showDismiss = computed(() => props.mayDismiss === true || props.review.status === "applying");

function dieSides(value: ReviewValue) {
  return typeof value === "number" ? value : Number(String(value).slice(1));
}
</script>

<template>
  <section class="review-panel" :aria-label="copy.title" data-testid="proposal-review">
    <header class="review-heading">
      <h2>{{ review.characterName || copy.title }}</h2>
      <span v-if="review.characterName" class="review-meta">{{ copy.title }}</span>
    </header>
    <table
      v-if="review.changes.length"
      class="diff"
      :aria-label="copy.diffLabel"
      data-testid="review-diff"
    >
      <thead>
        <tr>
          <th scope="col">{{ copy.field }}</th>
          <th scope="col">{{ copy.before }}</th>
          <th scope="col">{{ copy.proposed }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="change in review.changes" :key="change.label" data-testid="review-change">
          <td>{{ change.label }}</td>
          <td
            v-for="(value, index) in [change.before, change.after]"
            :key="index"
            :data-testid="index === 0 ? 'review-before' : 'review-proposed'"
          >
            <span v-if="change.kind === 'die'" class="diff-die">
              <DieIcon :sides="dieSides(value)" />{{ `d${dieSides(value)}` }}
            </span>
            <template v-else>{{ value ?? copy.none }}</template>
          </td>
        </tr>
      </tbody>
    </table>
    <p
      v-if="statusText"
      class="status-line"
      role="status"
      :data-state="review.status"
      data-testid="review-status"
    >
      {{ statusText }}
    </p>
    <div v-if="showApprove || showDismiss" class="review-actions">
      <button
        v-if="showApprove"
        class="primary"
        type="button"
        data-testid="mcp-approve"
        :disabled="review.status === 'applying'"
        @click="emit('approve')"
      >
        {{ review.status === "error" ? copy.retry : copy.approve }}
      </button>
      <button
        v-if="showDismiss"
        type="button"
        data-testid="mcp-dismiss"
        :disabled="review.status === 'applying'"
        @click="emit('dismiss')"
      >
        {{ copy.dismiss }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.review-panel {
  min-width: 0;
  overflow-wrap: anywhere;
  border: var(--spacing-divider) solid var(--ui-border-accented);
  border-radius: var(--radius-panel);
  padding: var(--spacing-large);
  background: var(--ui-bg);
  color: var(--ui-text);
  font: var(--text-small) / var(--text-small--line-height) var(--font-sans);
  font-variant-numeric: tabular-nums;
}
.review-heading,
.review-actions,
.status-line {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--spacing-small);
}
.review-heading {
  justify-content: space-between;
  margin-bottom: var(--spacing-large);
}
h2,
p {
  margin: 0;
}
h2 {
  font: 600 var(--text-section) / var(--text-label--line-height) var(--font-sans);
  letter-spacing: -0.025em;
  color: var(--ui-text-highlighted);
}
.review-meta,
.diff th,
.status-line {
  color: var(--ui-text-muted);
}
.review-meta,
.diff th {
  font-size: var(--text-label);
}
.diff {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}
.diff th,
.diff td {
  padding: var(--spacing-small) var(--spacing-tight);
  text-align: left;
  vertical-align: top;
}
.diff th:first-child,
.diff td:first-child {
  padding-left: 0;
}
.diff th {
  font-weight: 500;
  border-bottom: var(--spacing-divider) solid var(--ui-border-accented);
}
.diff td {
  border-bottom: var(--spacing-divider) solid var(--ui-border);
}
.diff td:last-child {
  color: var(--ui-text-highlighted);
  font-weight: 600;
}
.diff-die {
  display: inline-flex;
  align-items: center;
  gap: var(--spacing-tight);
}
.diff-die .die-icon {
  width: 1.125rem;
  height: 1.125rem;
}
.review-actions,
.status-line {
  margin-top: var(--spacing-large);
}
.status-line[data-state="applied"] {
  color: var(--ui-success);
}
.status-line[data-state="error"],
.status-line[data-state="stale"],
.status-line[data-state="expired"],
.status-line[data-state="unavailable"] {
  color: var(--ui-warning);
}
.review-actions button {
  cursor: pointer;
  background: var(--ui-bg-muted);
  color: var(--ui-text);
  border: var(--spacing-divider) solid var(--ui-border-accented);
  border-radius: var(--radius-control);
  font: 600 var(--text-small) / var(--text-label--line-height) var(--font-sans);
  min-height: 2.5rem;
  padding: var(--spacing-small) var(--spacing-large);
}
.review-actions .primary {
  background: var(--ui-primary);
  border-color: var(--ui-primary);
  color: var(--ui-text-inverted);
}
.review-actions button:disabled {
  cursor: default;
  opacity: 0.6;
}
.review-actions button:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: var(--focus-ring-offset);
}
@media (min-width: 37.5rem) {
  .review-panel {
    padding: var(--spacing-section);
  }
}
@media (max-width: 320px) {
  h2 {
    font-size: var(--text-body);
  }
}
@media (pointer: coarse) {
  .review-actions button {
    min-height: 44px;
  }
}
</style>
