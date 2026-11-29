<template>
    <button
        type='button'
        class='btn btn-sm'
        :class='state === "on" ? "btn-danger" : state === "off" ? "btn-outline-secondary" : "btn-outline-danger"'
        :disabled='watch.busy.value'
        :title='t(`videoAnalysis.watch.${TITLES[state]}`)'
        data-testid='watch-button'
        @click.stop='watch.toggle(kind, value, label)'
    >
        <IconBell
            :size='16'
            stroke='1.5'
            class='me-1'
        />
        <span v-text='t(`videoAnalysis.watch.${TEXTS[state]}`)' />
    </button>
</template>

<script setup lang='ts'>
/** taklab: "Alarmuj" - raise an alert when this person, plate or object word shows up again. */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { IconBell } from '@tabler/icons-vue';
import type { WatchKind } from '../../base/video-analysis.ts';
import type { Watchlist } from './use-watchlist.ts';

const props = defineProps<{
    watch: Watchlist;
    kind: WatchKind;
    value: string | number;
    label: string;
}>();

const { t } = useI18n();

/** on: watched (click deletes), off: on the list but switched off (click switches on), none: not on the list. */
type State = 'on' | 'off' | 'none';
const TEXTS: Record<State, string> = { on: 'watched', off: 'disabled', none: 'alarm' };
const TITLES: Record<State, string> = { on: 'stopTitle', off: 'enableTitle', none: 'startTitle' };

const state = computed<State>(() => {
    const entry = props.watch.find(props.kind, props.value);
    if (entry === null) return 'none';
    return entry.enabled ? 'on' : 'off';
});
</script>
