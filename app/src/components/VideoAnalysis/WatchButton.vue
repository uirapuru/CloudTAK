<template>
    <button
        type='button'
        class='btn btn-sm'
        :class='watched ? "btn-danger" : "btn-outline-danger"'
        :disabled='watch.busy.value'
        :title='watched ? t("videoAnalysis.watch.stopTitle") : t("videoAnalysis.watch.startTitle")'
        data-testid='watch-button'
        @click.stop='watch.toggle(kind, value, label)'
    >
        <IconBell
            :size='16'
            stroke='1.5'
            class='me-1'
        />
        <span v-text='watched ? t("videoAnalysis.watch.watched") : t("videoAnalysis.watch.alarm")' />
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

const watched = computed(() => props.watch.find(props.kind, props.value) !== null);
</script>
