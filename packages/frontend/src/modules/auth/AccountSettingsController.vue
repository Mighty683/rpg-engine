<script setup lang="ts">
import { computed, h, onUnmounted, ref } from "vue";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { useToast } from "@nuxt/ui/composables";
import { useApiServices } from "../../shared/api-services";
import { tr } from "../../shared/i18n";
import { useQueryErrorToast } from "../../shared/useQueryErrorToast";
import AccountSettingsView from "./AccountSettingsView.vue";
import { account } from "./session";
import type { McpKey } from "./types";
import { useApprovalSettings } from "./useApprovalSettings";

const { auth } = useApiServices();
const { agent, mcp, save: saveApproval, refresh: refreshApproval } = useApprovalSettings();
const queryClient = useQueryClient();
const toast = useToast();
const queryKey = ["accounts", account.value?.id, "mcp-keys"];
const keyList = useQuery({ queryKey, queryFn: auth.listMcpKeys });
useQueryErrorToast(keyList, tr("accountSettings.loadFailed"));
const keys = computed(() => keyList.data.value?.keys ?? []);
const endpoint = new URL("/api/mcp", window.location.origin).href;
const issuing = ref(false);
const uncertainCreation = ref(false);
const secret = ref<string | null>(null);
const revoking = ref(false);
const selected = ref<McpKey | null>(null);
let mounted = true;

onUnmounted(() => {
  mounted = false;
  secret.value = null;
});

async function refresh() {
  const result = await keyList.refetch();
  if (result.isSuccess) uncertainCreation.value = false;
}

async function issue() {
  if (issuing.value || uncertainCreation.value || secret.value) return;
  issuing.value = true;
  try {
    const created = await auth.issueMcpKey();
    if (!mounted) return;
    secret.value = created.secret;
    void queryClient.invalidateQueries({ queryKey });
    toast.add({ title: tr("accountSettings.created"), color: "success" });
  } catch (error) {
    if (!mounted) return;
    const status = (error as { status?: number }).status;
    uncertainCreation.value = status === undefined || status >= 500;
    toast.add({
      title: h(
        "span",
        { "data-testid": "mcp-create-error-toast" },
        tr(
          uncertainCreation.value
            ? "accountSettings.createUnconfirmed"
            : "accountSettings.createFailed",
        ),
      ),
      color: "error",
    });
  } finally {
    issuing.value = false;
  }
}

async function copy() {
  if (!secret.value) return;
  try {
    await navigator.clipboard.writeText(secret.value);
    toast.add({ title: tr("accountSettings.copied"), color: "success" });
  } catch {
    toast.add({ title: tr("accountSettings.copyFailed"), color: "error" });
  }
}

async function revoke() {
  if (!selected.value || revoking.value) return;
  revoking.value = true;
  try {
    await auth.revokeMcpKey(selected.value.id);
    if (!mounted) return;
    toast.add({
      title: h("span", { "data-testid": "mcp-revoked-toast" }, tr("accountSettings.revoked")),
      color: "success",
    });
  } catch {
    if (mounted) toast.add({ title: tr("accountSettings.revokeFailed"), color: "error" });
  } finally {
    if (mounted) void queryClient.invalidateQueries({ queryKey });
    revoking.value = false;
    selected.value = null;
  }
}
</script>

<template>
  <AccountSettingsView
    :keys="keys"
    :endpoint="endpoint"
    :loading="keyList.isPending.value"
    :load-error="keyList.isError.value"
    :refreshing="keyList.isFetching.value"
    :issuing="issuing"
    :uncertain-creation="uncertainCreation"
    :secret="secret"
    :selected="selected"
    :revoking="revoking"
    :agent-approval="agent"
    :mcp-approval="mcp"
    @approval="saveApproval"
    @refresh-approval="refreshApproval"
    @refresh="refresh"
    @issue="issue"
    @copy="copy"
    @close-secret="secret = null"
    @select="selected = $event"
    @revoke="revoke"
  />
</template>
