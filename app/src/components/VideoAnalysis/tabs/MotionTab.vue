<template>
    <section>
        <TablerAlert
            v-if='error'
            :err='error'
        />
        <TablerLoading v-if='loading' />
        <div
            v-else-if='!motions.length'
            class='text-muted small'
            v-text='t("videoAnalysis.noMotion")'
        />
        <div
            v-else
            class='result-grid'
            data-testid='analysis-motions'
        >
            <a
                v-for='m in newestFirst'
                :key='m.id'
                class='card text-reset'
                :href='imageSrc(m.frame_url, token)'
                target='_blank'
                rel='noopener'
                :title='t("videoAnalysis.openFrame")'
            >
                <div class='position-relative'>
                    <img
                        :src='imageSrc(m.frame_url, token)'
                        alt=''
                        class='card-img-top'
                    >
                    <div
                        v-if='m.box && m.box.length === 4'
                        class='motion-box'
                        :style='boxStyle(m.box)'
                    />
                </div>
                <div
                    class='card-body p-2 small text-muted'
                    v-text='formatAt(m.at, locale)'
                />
            </a>
        </div>
    </section>
</template>

<script setup lang='ts'>
/** taklab: motion events of the analysis (frame with the moving area), newest first. */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { TablerAlert, TablerLoading } from '@tak-ps/vue-tabler';
import { type Analysis, type AnalysisMotion, formatAt, getMotions, imageSrc } from '../../../base/video-analysis.ts';
import { useResults } from './use-results.ts';

const props = defineProps<{
    analysis: Analysis;
    token: string | undefined;
}>();

const { t, locale } = useI18n();

const { data: motions, error, loading } = useResults<AnalysisMotion[]>(() => props.analysis, getMotions, []);

// The service gives the last 200 events oldest first.
const newestFirst = computed(() => [...motions.value].reverse());

/** The box is in fractions of the frame: x1, y1, x2, y2. */
function boxStyle(box: number[]): Record<string, string> {
    const [x1, y1, x2, y2] = box;
    return {
        left: `${x1 * 100}%`,
        top: `${y1 * 100}%`,
        width: `${(x2 - x1) * 100}%`,
        height: `${(y2 - y1) * 100}%`,
    };
}
</script>

<style scoped>
.result-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 8px;
}

.motion-box {
    position: absolute;
    border: 2px solid #f59f00;
    pointer-events: none;
}
</style>
