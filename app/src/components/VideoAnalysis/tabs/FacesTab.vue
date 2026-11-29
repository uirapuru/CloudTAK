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
            v-else-if='!faces.length'
            class='text-muted small'
            v-text='t("videoAnalysis.noFaces")'
        />
        <div
            v-else
            class='face-grid'
            data-testid='video-analysis-faces'
        >
            <button
                v-for='face in faces'
                :key='face.id'
                type='button'
                class='face btn p-0 border-0 position-relative'
                :class='{ "face-selected": selectedId === face.id }'
                :title='face.label'
                @click='selectedId = selectedId === face.id ? null : face.id'
            >
                <img
                    :src='thumbSrc(face, token)'
                    :alt='face.label'
                    class='w-100 rounded'
                >
                <span
                    class='face-count'
                    v-text='face.count'
                />
            </button>
        </div>

        <div
            v-if='selected'
            class='mt-3 p-2 border rounded'
            data-testid='video-analysis-face'
        >
            <div class='d-flex gap-2'>
                <img
                    :src='thumbSrc(selected, token)'
                    :alt='selected.label'
                    class='rounded flex-shrink-0'
                    style='width: 128px;'
                >
                <div class='overflow-hidden flex-grow-1'>
                    <div
                        class='fw-semibold'
                        v-text='selected.label'
                    />
                    <div
                        class='small text-muted'
                        v-text='t("videoAnalysis.appearances")'
                    />
                    <div
                        v-for='m in selected.moments'
                        :key='m.sighting_id'
                        class='small'
                        v-text='m.moment'
                    />
                </div>
                <WatchButton
                    class='align-self-start flex-shrink-0'
                    :watch='watch'
                    kind='person'
                    :value='selected.id'
                    :label='selected.label'
                />
            </div>
        </div>
    </section>
</template>

<script setup lang='ts'>
/** taklab: grid of the people recognised in the analysis, with the moments of the one picked. */
import { ref, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { TablerAlert, TablerLoading } from '@tak-ps/vue-tabler';
import { type Analysis, type AnalysisFace, getFaces, thumbSrc } from '../../../base/video-analysis.ts';
import { useResults } from './use-results.ts';
import WatchButton from '../WatchButton.vue';
import { useWatchlist } from '../use-watchlist.ts';

const props = defineProps<{
    analysis: Analysis;
    token: string | undefined;
}>();

const { t } = useI18n();

const { data: faces, error, loading } = useResults<AnalysisFace[]>(() => props.analysis, getFaces, []);
const watch = useWatchlist();
const selectedId = ref<number | null>(null);
const selected = computed(() => faces.value.find((f) => f.id === selectedId.value) ?? null);
</script>

<style scoped>
.face-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 8px;
}

.face-selected img {
    outline: 2px solid var(--tblr-primary);
}

.face-count {
    position: absolute;
    right: 4px;
    bottom: 4px;
    min-width: 22px;
    height: 22px;
    padding: 0 6px;
    border-radius: 11px;
    background: #d63939;
    color: #fff;
    font-size: 12px;
    font-weight: 600;
    line-height: 22px;
    text-align: center;
}
</style>
