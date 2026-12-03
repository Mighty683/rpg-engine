<script setup lang="ts">
import { computed } from "vue";
import { tr } from "../../shared/i18n";
import SkeletonBlock from "../../shared/design-system/base/SkeletonBlock.vue";
import SkeletonRegion from "../../shared/design-system/base/SkeletonRegion.vue";
import type { ApprovalControlState } from "./types";

const props = defineProps<{
  state: ApprovalControlState;
  testId: string;
  scope?: string;
  compact?: boolean;
}>();
defineEmits<{ change: [enabled: boolean]; retry: [] }>();
const active = computed(() => props.state.mode === "auto_approval");
const mode = computed(() =>
  tr(active.value ? "accountSettings.autoApprovalOn" : "accountSettings.manualReview"),
);
</script>

<template>
  <div :data-testid="`${testId}-control`">
    <div v-if="state.failed" class="flex flex-wrap items-center gap-tight text-small">
      <span role="status">{{ tr("accountSettings.approvalUnavailable") }}</span>
      <UButton size="xs" color="neutral" variant="outline" @click="$emit('retry')">
        {{ tr("games.retry") }}
      </UButton>
    </div>
    <SkeletonRegion
      v-else-if="!state.mode && !compact"
      :label="tr('accountSettings.approvalLoading')"
    >
      <SkeletonBlock class="h-7 w-32" />
    </SkeletonRegion>
    <USwitch
      v-else
      :data-testid="testId"
      :aria-label="tr('accountSettings.autoApproval')"
      :aria-describedby="scope ? `${testId}-scope` : undefined"
      :label="compact ? undefined : tr('accountSettings.autoApproval')"
      :model-value="(state.selected ?? state.mode) === 'auto_approval'"
      :loading="!!state.selected || state.loading"
      :disabled="!state.mode"
      size="sm"
      @update:model-value="$emit('change', $event)"
    >
      <template v-if="compact" #label>
        <span class="text-small" :data-testid="`${testId}-mode`" role="status">
          {{ state.mode ? mode : tr("accountSettings.approvalLoading") }}
        </span>
      </template>
      <template v-if="scope" #description>
        <span :id="`${testId}-scope`">{{ mode }}. {{ scope }}</span>
      </template>
    </USwitch>
  </div>
</template>
