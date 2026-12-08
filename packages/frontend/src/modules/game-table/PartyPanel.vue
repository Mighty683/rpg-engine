<script setup lang="ts">
import { tr } from "../../shared/i18n";
import { computed, nextTick, ref, useId, useTemplateRef, watch } from "vue";
import ContentState from "../../shared/design-system/base/ContentState.vue";
import ScreenSection from "../../shared/design-system/base/ScreenSection.vue";
import SkeletonRegion from "../../shared/design-system/base/SkeletonRegion.vue";
import TableCardSkeleton from "./TableCardSkeleton.vue";
import type { Attribute, PartyCharacter } from "./types";
import PartyClassSummary from "../class-progression/PartyClassSummary.vue";
import PlayerEquipment from "./PlayerEquipment.vue";
import PartyCharacterCard from "./PartyCharacterCard.vue";
import VitalResourceSummary from "../../shared/design-system/domain/VitalResourceSummary.vue";
import AttributeRollButton from "./AttributeRollButton.vue";

const props = defineProps<{
  party: readonly PartyCharacter[];
  gameId?: string;
  playerCharacter?: PartyCharacter | null;
  playerLevel?: number;
  hidePinnedSummary?: boolean;
  isLoading?: boolean;
  isError?: boolean;
  weaponHint?: { character: PartyCharacter; weaponName: string } | null;
}>();
const attributes: readonly Attribute[] = ["DEX", "INS", "MIG", "WLP"];
const headingId = useId();
const characterCollapsed = ref(false);
const expandButton = useTemplateRef("expandButton");
const collapseButton = useTemplateRef("collapseButton");

async function setCharacterCollapsed(collapsed: boolean) {
  characterCollapsed.value = collapsed;
  await nextTick();
  (collapsed ? expandButton.value : collapseButton.value)?.$el.focus();
}

const showPinnedSummary = computed(() => characterCollapsed.value && !props.hidePinnedSummary);
const own = computed(() => (props.isLoading || props.isError ? null : props.playerCharacter));
watch(
  () => own.value?.id,
  () => {
    characterCollapsed.value = false;
  },
);
const tableMembers = computed(() => props.party.filter((member) => member.id !== own.value?.id));
const emit = defineEmits<{
  rollAttribute: [character: PartyCharacter, attribute: Attribute];
  rollWeapon: [character: PartyCharacter, weaponId: string];
  needsWeaponSetup: [character: PartyCharacter, weaponId: string];
  retry: [];
  openSheet: [characterId: string];
}>();
</script>

<template>
  <div class="space-y-medium" :class="{ 'pb-page-wide sm:pb-page': own && showPinnedSummary }">
    <ScreenSection :aria-labelledby="headingId" class="p-large">
      <h2 :id="headingId" class="text-section font-semibold">{{ tr("ui.table") }}</h2>
      <SkeletonRegion
        v-if="isLoading"
        :label="tr('ui.loadingParty')"
        class="party-grid table-cards-compact grid grid-cols-2 pt-small md:grid-cols-3 lg:grid-cols-4"
      >
        <TableCardSkeleton v-for="card in 2" :key="card" />
      </SkeletonRegion>
      <ContentState
        v-else-if="isError"
        kind="error"
        retry-test-id="retry-party"
        @retry="emit('retry')"
      />
      <ul
        v-else
        class="party-grid table-cards-compact relative grid grid-cols-2 pt-small md:grid-cols-3 lg:grid-cols-4"
        data-testid="party-list"
      >
        <PartyCharacterCard
          v-for="member in tableMembers"
          :key="member.id"
          :member="member"
          :can-edit="Boolean(gameId && member.canRoll)"
          :can-view="Boolean(gameId)"
          @edit="emit('openSheet', member.id)"
          @roll-attribute="emit('rollAttribute', member, $event)"
          @roll-weapon="emit('rollWeapon', member, $event)"
          @needs-weapon-setup="emit('needsWeaponSetup', member, $event)"
        >
          <template v-if="gameId" #class-progression>
            <PartyClassSummary
              :game-id="gameId"
              :member="member"
              @open-sheet="emit('openSheet', member.id)"
            />
          </template>
        </PartyCharacterCard>
        <slot />
      </ul>
      <p
        v-if="!isLoading && !isError && !party.length"
        class="text-muted"
        data-testid="party-empty"
      >
        {{ tr("ui.noActiveCharacters") }}
      </p>
      <p v-if="own" class="empty-player-table text-muted">
        {{ tr("ui.noOtherCharactersOrNpcsAtTheTable") }}
      </p>
      <p
        v-if="weaponHint && party.some((member) => member.id === weaponHint?.character.id)"
        role="alert"
        class="text-error pt-medium"
        data-testid="weapon-setup-hint"
      >
        {{
          tr("ui.setBothAttributesAndTheAccuracyBonusForValue1", { value1: weaponHint.weaponName })
        }}
        <UButton
          variant="link"
          data-testid="open-sheet-for-weapon"
          @click="emit('openSheet', weaponHint.character.id)"
          >{{ tr("ui.openCharacterSheet") }}</UButton
        >
      </p>
    </ScreenSection>
    <template v-if="own">
      <UContainer
        v-if="showPinnedSummary"
        class="pointer-events-none fixed inset-x-0 bottom-0 z-30 pb-small"
      >
        <div
          class="pointer-events-auto relative isolate mx-auto grid max-w-6xl gap-small rounded-panel border border-default bg-default p-small sm:flex sm:items-center"
          data-testid="collapsed-player-character"
        >
          <UButton
            ref="expandButton"
            class="absolute inset-0 rounded-panel"
            color="neutral"
            variant="ghost"
            :aria-label="tr('ui.openPlayerCharacter', { name: own.name })"
            :aria-expanded="false"
            data-testid="open-player-character"
            @click="setCharacterCollapsed(false)"
          />
          <div class="pointer-events-none relative flex min-w-0 items-center gap-small px-small">
            <span class="flex min-w-0 flex-wrap items-center gap-x-small gap-y-tight">
              <span class="wrap-anywhere text-body font-semibold">{{ own.name }}</span>
              <UBadge v-if="playerLevel != null" color="neutral" variant="outline" size="sm">
                {{ tr("ui.lvValue1", { value1: playerLevel }) }}
              </UBadge>
            </span>
          </div>
          <VitalResourceSummary
            class="pointer-events-none relative min-w-0 sm:max-w-3xs sm:flex-1"
            :hp="{ current: own.resources.hp, max: own.maxima.hp }"
            :mp="{ current: own.resources.mp, max: own.maxima.mp }"
            hp-test-id="player-summary-hp"
            compact
          />
          <div
            class="pointer-events-none relative grid grid-cols-4 gap-tight sm:ml-auto"
            role="group"
            :aria-label="tr('ui.attributes2')"
            data-testid="player-quick-rolls"
          >
            <AttributeRollButton
              v-for="attribute in attributes"
              class="pointer-events-auto"
              :key="attribute"
              :attribute="attribute"
              :sides="(own.currentDice ?? own.baseDice)[attribute]"
              :character-name="own.name"
              :can-roll="own.canRoll"
              @roll="emit('rollAttribute', own, attribute)"
            />
          </div>
        </div>
      </UContainer>
      <section
        v-else-if="!characterCollapsed"
        :aria-labelledby="headingId + '-player'"
        class="min-w-0"
      >
        <ul class="table-cards-featured grid min-w-0 wrap-anywhere" data-testid="player-character">
          <PartyCharacterCard
            :key="own.id"
            :member="own"
            :player-label-id="headingId + '-player'"
            :can-edit="Boolean(gameId && own.canRoll)"
            :can-view="Boolean(gameId)"
            @edit="emit('openSheet', own.id)"
            @roll-attribute="emit('rollAttribute', own, $event)"
            @roll-weapon="emit('rollWeapon', own, $event)"
            @needs-weapon-setup="emit('needsWeaponSetup', own, $event)"
          >
            <template #header-actions>
              <UButton
                ref="collapseButton"
                color="neutral"
                variant="outline"
                size="sm"
                icon="i-lucide-chevron-down"
                :aria-label="tr('ui.collapsePlayerCharacter', { name: own.name })"
                :aria-expanded="true"
                data-testid="collapse-player-character"
                @click="setCharacterCollapsed(true)"
              />
            </template>
            <template v-if="gameId" #class-progression>
              <PartyClassSummary
                :game-id="gameId"
                :member="own"
                @open-sheet="emit('openSheet', own.id)"
              />
            </template>
            <template v-if="gameId" #equipment>
              <PlayerEquipment :game-id="gameId" :character-id="own.id" />
            </template>
          </PartyCharacterCard>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
.empty-player-table {
  display: none;
}
.party-grid:not(:has(> .table-card, > [role="status"])) + .empty-player-table {
  display: block;
}
.party-grid {
  gap: var(--table-card-grid-gap);
}
.party-grid > :deep(.table-card) {
  container-type: inline-size;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: var(--table-card-body-size);
  line-height: 1.3;
}
</style>
