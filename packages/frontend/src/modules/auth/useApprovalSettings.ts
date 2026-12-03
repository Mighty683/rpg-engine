import { useToast } from "@nuxt/ui/composables";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { computed, reactive, type Ref } from "vue";
import { useApiServices } from "../../shared/api-services";
import { tr } from "../../shared/i18n";
import { useQueryErrorToast } from "../../shared/useQueryErrorToast";
import { account } from "./session";
import type {
  ApprovalControlState,
  ApprovalMode,
  ApprovalSettings,
  ApprovalSurface,
} from "./types";

const settingsField = { agent: "agentApprovalMode", mcp: "mcpApprovalMode" } as const;

export function useApprovalSettings(open?: Ref<boolean>) {
  const { auth } = useApiServices();
  const client = useQueryClient();
  const toast = useToast();
  const queryKey = computed(() => ["accounts", account.value?.id, "approval-settings"]);
  const settings = useQuery({
    queryKey,
    queryFn: ({ signal }) => auth.approvalSettings(signal),
    enabled: computed(() => Boolean(account.value && (open?.value ?? true))),
    staleTime: 0,
    refetchInterval: computed(() => (open?.value ? 2000 : false)),
  });
  useQueryErrorToast(settings, tr("accountSettings.approvalLoadFailed"));
  const saving = reactive<Partial<Record<ApprovalSurface, ApprovalMode>>>({});

  function state(surface: ApprovalSurface): ApprovalControlState {
    return {
      mode: settings.data.value?.[settingsField[surface]],
      selected: saving[surface],
      failed: settings.isError.value && !settings.isFetching.value,
      loading: settings.isFetching.value && (settings.isPending.value || settings.isError.value),
    };
  }

  async function save(surface: ApprovalSurface, enabled: boolean) {
    const current = state(surface);
    if (!current.mode || current.selected || current.failed || !account.value) return;
    const mode = enabled ? "auto_approval" : "manual_review";
    if (mode === current.mode) return;
    const key = queryKey.value;
    saving[surface] = mode;
    try {
      const { approvalMode } = await auth.setApprovalMode(surface, mode);
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<ApprovalSettings>(
        key,
        (previous) => previous && { ...previous, [settingsField[surface]]: approvalMode },
      );
    } catch (error) {
      const status = (error as { status?: number }).status;
      const uncertain = status === undefined || status >= 500;
      toast.add({
        title: tr(
          uncertain ? "accountSettings.approvalUnconfirmed" : "accountSettings.approvalSaveFailed",
        ),
        color: "error",
        actions: uncertain
          ? [
              {
                label: tr("games.retry"),
                onClick: () => void client.invalidateQueries({ queryKey: key }),
              },
            ]
          : undefined,
      });
    } finally {
      await client.invalidateQueries({ queryKey: key });
      delete saving[surface];
    }
  }

  return {
    agent: computed(() => state("agent")),
    mcp: computed(() => state("mcp")),
    refresh: () => settings.refetch(),
    save,
  };
}
