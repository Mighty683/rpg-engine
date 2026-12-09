<script setup lang="ts">
import copy from "../../shared/i18n/mcp-app.en.json";
import DieIcon from "../../shared/design-system/domain/DieIcon.vue";
import { tr } from "../../shared/i18n";
import type { RollReviewDisplay } from "./types";

defineProps<{ review: RollReviewDisplay; statusText: string }>();
defineEmits<{ approve: []; dismiss: [] }>();
</script>

<template>
  <section
    class="roll-approval space-y-medium"
    :aria-label="copy.rollApproval"
    data-testid="roll-review"
  >
    <div>
      <h2 class="text-body font-semibold">
        {{ review.characterName }} · {{ review.weapon ?? tr("ui.diceRoll") }}
      </h2>
      <p class="text-small text-muted">{{ review.private ? copy.gmPrivate : copy.publicRoll }}</p>
    </div>

    <div class="flex flex-wrap items-end gap-medium">
      <div v-for="(die, index) in review.dice" :key="index">
        <p v-if="die.label" class="mb-small text-small font-medium">
          {{ tr("ui.value1Die", { value1: die.label }) }}
        </p>
        <div class="die-tile border-primary! bg-elevated!">
          <DieIcon :sides="die.size" />
          <span>{{ tr("ui.dValue1", { value1: die.size }) }}</span>
        </div>
      </div>
    </div>

    <p v-if="review.redDice?.length">
      {{ tr("ui.opponent") }} · {{ review.redDice.map((die) => "d" + die.size).join(" + ") }} ({{
        review.redModifier
      }})
    </p>
    <p>
      {{ review.weapon ? tr("ui.weaponAccuracyBonus") : tr("ui.checkModifier") }}
      <strong>{{ review.modifier >= 0 ? "+" : "−" }}{{ Math.abs(review.modifier) }}</strong>
    </p>
    <p
      v-if="statusText"
      role="status"
      class="text-small text-muted"
      data-testid="review-status"
      :data-state="review.status"
    >
      {{ statusText }}
    </p>
    <div
      v-if="review.status === 'review' || review.status === 'error'"
      class="flex flex-wrap gap-small"
    >
      <UButton type="button" data-testid="mcp-approve" @click="$emit('approve')">
        {{ review.status === "error" ? copy.retry : copy.approveRoll }}
      </UButton>
      <UButton
        v-if="review.status === 'review'"
        type="button"
        color="neutral"
        variant="outline"
        data-testid="mcp-dismiss"
        @click="$emit('dismiss')"
      >
        {{ copy.dismiss }}
      </UButton>
    </div>
  </section>
</template>

<style scoped>
.roll-approval h2 {
  font: inherit;
  font-size: var(--text-body);
  font-weight: 600;
  letter-spacing: normal;
}
</style>
