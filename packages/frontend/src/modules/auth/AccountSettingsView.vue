<script setup lang="ts">
import { computed } from "vue";
import ConfirmDialog from "../../shared/design-system/base/ConfirmDialog.vue";
import ContentState from "../../shared/design-system/base/ContentState.vue";
import ScreenSection from "../../shared/design-system/base/ScreenSection.vue";
import SkeletonBlock from "../../shared/design-system/base/SkeletonBlock.vue";
import SkeletonRegion from "../../shared/design-system/base/SkeletonRegion.vue";
import { tr } from "../../shared/i18n";
import ApprovalControl from "./ApprovalControl.vue";
import type { ApprovalControlState, ApprovalSurface, McpKey } from "./types";

const props = defineProps<{
  keys: McpKey[];
  endpoint: string;
  loading: boolean;
  loadError: boolean;
  refreshing: boolean;
  issuing: boolean;
  uncertainCreation: boolean;
  secret: string | null;
  selected: McpKey | null;
  revoking: boolean;
  agentApproval: ApprovalControlState;
  mcpApproval: ApprovalControlState;
}>();
defineEmits<{
  refresh: [];
  issue: [];
  copy: [];
  closeSecret: [];
  select: [key: McpKey | null];
  revoke: [];
  approval: [surface: ApprovalSurface, enabled: boolean];
  refreshApproval: [];
}>();

const codexSetup = computed(
  () =>
    `codex mcp add game-table --url ${props.endpoint} --bearer-token-env-var RPG_ENGINE_MCP_KEY`,
);
const claudeSetup = computed(() =>
  JSON.stringify(
    {
      mcpServers: {
        "game-table": {
          type: "http",
          url: props.endpoint,
          headers: { Authorization: "Bearer ${RPG_ENGINE_MCP_KEY}" },
        },
      },
    },
    null,
    2,
  ),
);

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const shortId = (id: string) => id.slice(0, 8);
</script>

<template>
  <div class="space-y-section" data-testid="account-settings">
    <h1 class="text-section font-semibold">{{ tr("accountSettings.title") }}</h1>
    <ScreenSection class="space-y-medium">
      <h2 class="text-label font-semibold">{{ tr("ui.agent") }}</h2>
      <ApprovalControl
        test-id="settings-agent-auto-approval"
        :state="agentApproval"
        :scope="tr('accountSettings.agentApprovalScope')"
        @change="$emit('approval', 'agent', $event)"
        @retry="$emit('refreshApproval')"
      />
    </ScreenSection>
    <ScreenSection class="space-y-large">
      <div class="flex flex-wrap items-start justify-between gap-medium">
        <div class="space-y-small">
          <h2 class="text-label font-semibold">{{ tr("accountSettings.mcp") }}</h2>
          <p class="text-small text-muted">{{ tr("accountSettings.scope") }}</p>
        </div>
        <UButton
          data-testid="generate-mcp-key"
          :loading="issuing"
          :disabled="uncertainCreation || secret !== null"
          @click="$emit('issue')"
          >{{ tr("accountSettings.generate") }}</UButton
        >
      </div>

      <ApprovalControl
        test-id="settings-mcp-auto-approval"
        :state="mcpApproval"
        :scope="tr('accountSettings.mcpApprovalScope')"
        @change="$emit('approval', 'mcp', $event)"
        @retry="$emit('refreshApproval')"
      />

      <UButton
        v-if="uncertainCreation"
        color="neutral"
        variant="outline"
        data-testid="refresh-mcp-keys"
        :loading="refreshing"
        @click="$emit('refresh')"
        >{{ tr("accountSettings.refresh") }}</UButton
      >
      <SkeletonRegion v-if="loading" :label="tr('accountSettings.loading')">
        <SkeletonBlock class="h-8 w-full" />
      </SkeletonRegion>
      <ContentState
        v-else-if="loadError"
        kind="error"
        retry-test-id="retry-mcp-keys"
        @retry="$emit('refresh')"
      />
      <ContentState v-else-if="!keys.length" kind="empty" data-testid="no-mcp-keys">
        {{ tr("accountSettings.empty") }}
      </ContentState>
      <ul v-else class="divide-y divide-default" data-testid="mcp-keys">
        <li
          v-for="key in keys"
          :key="key.id"
          class="flex flex-wrap items-center justify-between gap-small py-small"
          :data-testid="`mcp-key-${shortId(key.id)}`"
        >
          <div class="space-y-small">
            <p class="text-label" :title="key.id">
              {{ tr("accountSettings.keyIdentifier", { id: shortId(key.id) }) }}
            </p>
            <time class="text-small text-muted" :datetime="key.createdAt">{{
              tr("accountSettings.createdAt", { date: dateFormat.format(new Date(key.createdAt)) })
            }}</time>
          </div>
          <UButton
            color="error"
            variant="outline"
            data-testid="revoke-mcp-key"
            @click="$emit('select', key)"
            >{{ tr("accountSettings.revoke") }}</UButton
          >
        </li>
      </ul>

      <div
        class="space-y-small border-t border-default pt-medium"
        data-testid="mcp-connection-details"
      >
        <h3 class="text-label font-semibold">{{ tr("accountSettings.connection") }}</h3>
        <p class="text-small">{{ tr("accountSettings.endpoint") }}</p>
        <code class="block break-all text-small" data-testid="mcp-endpoint">{{ endpoint }}</code>
        <p class="text-small text-muted">{{ tr("accountSettings.setup") }}</p>
        <p class="text-small text-muted">
          {{ tr("accountSettings.approval", { tool: "apply_proposal" }) }}
        </p>
        <details>
          <summary class="cursor-pointer text-small" data-testid="mcp-codex-setup">
            {{ tr("accountSettings.codex") }}
          </summary>
          <pre class="whitespace-pre-wrap break-all p-small text-small">{{ codexSetup }}</pre>
        </details>
        <details>
          <summary class="cursor-pointer text-small" data-testid="mcp-claude-setup">
            {{ tr("accountSettings.claude") }}
          </summary>
          <pre class="whitespace-pre-wrap break-all p-small text-small">{{ claudeSetup }}</pre>
        </details>
      </div>
    </ScreenSection>

    <UModal
      :open="secret !== null"
      :title="tr('accountSettings.secretTitle')"
      @update:open="
        (open: boolean) => {
          if (!open) $emit('closeSecret');
        }
      "
    >
      <template #description>
        <span data-testid="mcp-secret-instructions">{{
          tr("accountSettings.secretDescription")
        }}</span>
      </template>
      <template #body>
        <div v-if="secret" class="space-y-medium" data-testid="mcp-secret-dialog">
          <UFormField :label="tr('accountSettings.secretLabel')">
            <UTextarea
              :model-value="secret"
              readonly
              autoresize
              class="w-full"
              data-testid="mcp-secret"
            />
          </UFormField>
          <div class="flex flex-wrap gap-small">
            <UButton data-testid="copy-mcp-key" @click="$emit('copy')">{{
              tr("accountSettings.copy")
            }}</UButton>
            <UButton
              color="neutral"
              variant="outline"
              data-testid="close-mcp-secret"
              @click="$emit('closeSecret')"
              >{{ tr("accountSettings.done") }}</UButton
            >
          </div>
        </div>
      </template>
    </UModal>

    <ConfirmDialog
      :open="selected !== null"
      :title="tr('accountSettings.revokeTitle', { id: selected ? shortId(selected.id) : '' })"
      :description="tr('accountSettings.revokeDescription')"
      :confirm-label="tr('accountSettings.revokeConfirm')"
      :pending="revoking"
      destructive
      confirm-test-id="confirm-revoke-mcp-key"
      cancel-test-id="cancel-revoke-mcp-key"
      @confirm="$emit('revoke')"
      @cancel="$emit('select', null)"
    />
  </div>
</template>
