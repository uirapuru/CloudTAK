<template>
    <section>
        <TablerAlert
            v-if='error'
            :err='error'
        />
        <TablerLoading v-if='loading' />
        <div
            v-else-if='!alerts.length'
            class='text-muted small'
            v-text='t("videoAnalysis.noAlerts")'
        />
        <div
            v-else
            class='list-group'
            data-testid='analysis-alerts'
        >
            <div
                v-for='a in newestFirst'
                :key='a.id'
                class='list-group-item d-flex align-items-center gap-2'
            >
                <img
                    v-if='a.sighting_id !== null'
                    :src='sightingSrc(a.sighting_id, "face", token)'
                    alt=''
                    class='rounded flex-shrink-0 alert-thumb'
                >
                <div class='flex-grow-1 overflow-hidden'>
                    <div
                        class='fw-semibold text-truncate'
                        v-text='kindLabel(a.kind)'
                    />
                    <div class='small text-muted text-truncate'>
                        {{ [a.label, formatAlertAt(a.at, locale), a.from_recording ? t('videoAnalysis.fromRecording') : ''].filter(Boolean).join(' · ') }}
                    </div>
                </div>
            </div>
        </div>
    </section>
</template>

<script setup lang='ts'>
/**
 * taklab: alerts raised by this analysis (watchlist, motion, counter). The service filters
 * them by analysis: the first read gives the newest ones, each refresh adds only what came
 * after the last read.
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { TablerAlert, TablerLoading } from '@tak-ps/vue-tabler';
import {
    type Analysis,
    type VisionAlert,
    formatAlertAt,
    getAlerts,
    sightingSrc,
} from '../../../base/video-analysis.ts';
import { useResults } from './use-results.ts';

const props = defineProps<{
    analysis: Analysis;
    token: string | undefined;
}>();

const { t, te, locale } = useI18n();

/** Newest alert id seen (null before the first read) and the alerts read so far. */
let cursor: number | null = null;
const mine: VisionAlert[] = [];
/** One read at a time: a refresh during a read shares it instead of moving the cursor twice. */
let reading: Promise<VisionAlert[]> | null = null;

async function readNew(id: number): Promise<VisionAlert[]> {
    const body = await getAlerts(id, cursor);
    mine.push(...body.alerts);
    if (body.last_id > (cursor ?? 0) || cursor === null) cursor = body.last_id;
    return [...mine];
}

function load(id: number): Promise<VisionAlert[]> {
    reading ??= readNew(id).finally(() => { reading = null; });
    return reading;
}

const { data: alerts, error, loading } = useResults<VisionAlert[]>(() => props.analysis, load, []);

const newestFirst = computed(() => [...alerts.value].reverse());

function kindLabel(kind: string): string {
    const key = `videoAnalysis.alertKind.${kind}`;
    return te(key) ? t(key) : kind;
}
</script>

<style scoped>
.alert-thumb {
    width: 48px;
    height: 48px;
    object-fit: cover;
}
</style>
