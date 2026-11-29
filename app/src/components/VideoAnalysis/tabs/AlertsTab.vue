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
                        {{ [a.label, formatAt(a.at, locale)].filter(Boolean).join(' · ') }}
                    </div>
                </div>
            </div>
        </div>
    </section>
</template>

<script setup lang='ts'>
/**
 * taklab: alerts raised by this analysis (watchlist, motion, counter). The alert
 * feed is environment-wide and read in pages from a cursor; each refresh reads
 * only what came after the last page and keeps the alerts of this analysis.
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { TablerAlert, TablerLoading } from '@tak-ps/vue-tabler';
import {
    type Analysis,
    type VisionAlert,
    formatAt,
    getAlerts,
    sightingSrc,
} from '../../../base/video-analysis.ts';
import { useResults } from './use-results.ts';

const props = defineProps<{
    analysis: Analysis;
    token: string | undefined;
}>();

const { t, te, locale } = useI18n();

/** Pages read per refresh, so a long feed cannot keep the tab busy. */
const MAX_PAGES = 20;

let cursor = 0;
const mine: VisionAlert[] = [];
/** One read of the feed at a time: a refresh during a read shares it instead of moving the cursor twice. */
let reading: Promise<VisionAlert[]> | null = null;

async function readFeed(id: number): Promise<VisionAlert[]> {
    for (let page = 0; page < MAX_PAGES; page++) {
        const body = await getAlerts(cursor);
        if (!body.alerts.length || body.last_id <= cursor) break;
        cursor = body.last_id;
        mine.push(...body.alerts.filter((a) => a.analysis_id === id));
    }
    return [...mine];
}

function load(id: number): Promise<VisionAlert[]> {
    reading ??= readFeed(id).finally(() => { reading = null; });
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
