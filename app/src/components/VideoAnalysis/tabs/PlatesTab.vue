<template>
    <section data-testid='analysis-plates'>
        <TablerAlert
            v-if='watch.error.value'
            :err='watch.error.value'
        />
        <TablerAlert
            v-if='error'
            :err='error'
        />
        <TablerLoading v-if='loading' />
        <div
            v-else-if='!plates.length'
            class='text-muted small'
            v-text='t("videoAnalysis.noPlates")'
        />
        <div
            v-else
            class='list-group'
        >
            <div
                v-for='p in plates'
                :key='p.id'
                class='list-group-item d-flex align-items-center gap-2'
                data-testid='analysis-plate'
            >
                <img
                    v-if='p.thumb_url'
                    :src='imageSrc(p.thumb_url, token)'
                    :alt='p.plate'
                    class='rounded flex-shrink-0 plate-thumb'
                >
                <div class='flex-grow-1 overflow-hidden'>
                    <div class='fw-semibold text-truncate'>
                        <span v-text='p.plate' />
                        <span
                            v-if='p.name'
                            class='text-muted fw-normal'
                            v-text='` · ${p.name}`'
                        />
                    </div>
                    <div
                        class='small text-muted'
                        v-text='t("videoAnalysis.plateSeen", { count: p.count })'
                    />
                    <div
                        class='small text-muted'
                        v-text='t("videoAnalysis.plateFirstLast", { first: p.first_at, last: p.last_at })'
                    />
                </div>
                <WatchButton
                    class='flex-shrink-0'
                    :watch='watch'
                    kind='plate'
                    :value='p.plate'
                    :label='p.name || p.plate'
                />
            </div>
        </div>
    </section>
</template>

<script setup lang='ts'>
/** taklab: licence plates read in the analysis, one row per plate. */
import { useI18n } from 'vue-i18n';
import { TablerAlert, TablerLoading } from '@tak-ps/vue-tabler';
import { type Analysis, type AnalysisPlate, getPlates, imageSrc } from '../../../base/video-analysis.ts';
import { useResults } from './use-results.ts';
import WatchButton from '../WatchButton.vue';
import { useWatchlist } from '../use-watchlist.ts';

const props = defineProps<{
    analysis: Analysis;
    token: string | undefined;
}>();

const { t } = useI18n();

const watch = useWatchlist();
const { data: plates, error, loading } = useResults<AnalysisPlate[]>(() => props.analysis, getPlates, []);
</script>

<style scoped>
.plate-thumb {
    width: 96px;
    height: 48px;
    object-fit: cover;
}
</style>
