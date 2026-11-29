<template>
    <section>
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
            v-else-if='!objects.length'
            class='text-muted small'
            v-text='t("videoAnalysis.noObjects")'
        />
        <div
            v-else
            class='result-grid'
            data-testid='analysis-objects'
        >
            <div
                v-for='o in objects'
                :key='o.id'
                class='card'
            >
                <a
                    :href='imageSrc(o.frame_url, token)'
                    target='_blank'
                    rel='noopener'
                    :title='t("videoAnalysis.openFrame")'
                >
                    <img
                        :src='imageSrc(o.crop_url, token)'
                        :alt='o.word'
                        class='card-img-top'
                    >
                </a>
                <div class='card-body p-2 small'>
                    <div
                        class='fw-semibold text-truncate'
                        v-text='o.word'
                    />
                    <div
                        class='text-muted'
                        v-text='detail(o)'
                    />
                    <WatchButton
                        class='mt-1'
                        :watch='watch'
                        kind='object'
                        :value='o.word'
                        :label='o.word'
                    />
                </div>
            </div>
        </div>
    </section>
</template>

<script setup lang='ts'>
/** taklab: objects found by the analysis words (YOLOE), one card per track. */
import { useI18n } from 'vue-i18n';
import { TablerAlert, TablerLoading } from '@tak-ps/vue-tabler';
import { type Analysis, type AnalysisObject, formatAt, getObjects, imageSrc } from '../../../base/video-analysis.ts';
import { useResults } from './use-results.ts';
import WatchButton from '../WatchButton.vue';
import { useWatchlist } from '../use-watchlist.ts';

const props = defineProps<{
    analysis: Analysis;
    token: string | undefined;
}>();

const { t, locale } = useI18n();

/** When it was seen and how sure the detector was. */
function detail(o: AnalysisObject): string {
    const parts = [formatAt(o.at, locale.value)];
    if (o.confidence !== null) parts.push(t('videoAnalysis.confidence', { pct: Math.round(o.confidence * 100) }));
    return parts.filter(Boolean).join(' · ');
}

const watch = useWatchlist();
const { data: objects, error, loading } = useResults<AnalysisObject[]>(() => props.analysis, getObjects, []);
</script>

<style scoped>
.result-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 8px;
}

.result-grid img {
    aspect-ratio: 4 / 3;
    object-fit: cover;
}
</style>
