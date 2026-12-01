<template>
    <div class='p-3'>
        <div
            v-if='error'
            class='alert alert-danger'
            v-text='error'
        />
        <template v-else-if='runs.length'>
            <div class='d-flex align-items-center mb-2'>
                <h3 class='m-0 flex-grow-1'>
                    #{{ runs.map((r) => r.id).join(' / ') }} · {{ runs[0].source.label || runs[0].source.path || runs[0].source.recording_id }}
                </h3>
                <button
                    v-if='runs.some(isActive)'
                    type='button'
                    class='btn btn-sm btn-outline-danger'
                    data-testid='lab-stop'
                    @click='stop'
                    v-text='t("visionLab.stop")'
                />
            </div>
            <div
                v-if='notice'
                class='alert alert-warning'
                v-text='notice.text'
            />

            <LabRecordingPlayer
                v-if='runs[0].source_kind === "recording" && recordingSrc'
                :src='recordingSrc'
                :run-ids='runs.map((r) => r.id)'
                :recording-id='runs[0].source.recording_id'
                :label='runs[0].source.label'
            />
            <div
                v-else-if='runs[0].source_kind === "live"'
                class='d-flex gap-2'
            >
                <div
                    v-for='(r, i) in runs'
                    :key='r.id'
                    class='flex-fill position-relative'
                >
                    <VideoPlayer
                        v-if='streamUrl'
                        :url='streamUrl'
                        :live-path='r.source.path'
                    />
                    <div
                        v-else
                        class='text-secondary'
                        v-text='t("visionLab.noStream")'
                    />
                    <LabBoxes :boxes='liveFrames[i]?.boxes ?? []' />
                </div>
            </div>

            <div class='row mt-3'>
                <div
                    v-for='r in runs'
                    :key='r.id'
                    class='col'
                    data-testid='lab-run-metrics'
                >
                    <div
                        v-if='r.side'
                        class='text-secondary small'
                        v-text='r.side'
                    />
                    <LabMetrics :run='r' />
                </div>
            </div>
        </template>
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: one vision lab run, or both runs of a pair: the recording with saved boxes
 * (one slider for A and B) or the live stream with the latest boxes, and the numbers.
 */
import { onMounted, onUnmounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import VideoPlayer from '../util/VideoPlayer.vue';
import LabBoxes from './LabBoxes.vue';
import LabMetrics from './LabMetrics.vue';
import LabRecordingPlayer from './LabRecordingPlayer.vue';
import { getRuntimeToken, stdurl } from '../../std.ts';
import { liveStreamUrl } from '../../base/video-analysis.ts';
import {
    getRun, isActive, listRuns, live, stopRun, type LabFrame, type LabNotice, type LabRun,
} from '../../base/vision-lab.ts';

const LIVE_MS = 500;
const REFRESH_MS = 3000;

const { t } = useI18n();
const route = useRoute();
const runs = ref<LabRun[]>([]);
const notice = ref<LabNotice | undefined>(null);
const error = ref<string | null>(null);
const recordingSrc = ref<string | null>(null);
const streamUrl = ref<string | null>(null);
const liveFrames = ref<Array<LabFrame | null>>([]);
let liveTimer: ReturnType<typeof setInterval> | undefined;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;

async function loadRuns(): Promise<void> {
    const one = await getRun(Number(route.params.id));
    notice.value = one.notice ?? null;
    if (one.pair_id === null) {
        runs.value = [one];
    } else {
        const all = (await listRuns()).runs.filter((r) => r.pair_id === one.pair_id);
        runs.value = (all.length ? all : [one]).sort((x, y) => (x.side ?? '').localeCompare(y.side ?? ''));
    }
}

async function pollLive(): Promise<void> {
    liveFrames.value = await Promise.all(runs.value.map(async (r) => {
        try {
            return (await live(r.id)).frame;
        } catch {
            return null;
        }
    }));
}

async function refresh(): Promise<void> {
    try {
        await loadRuns();
    } catch {
        // przejściowy błąd odświeżania: zostaje ostatni stan
    }
    if (runs.value.some(isActive)) refreshTimer = setTimeout(refresh, REFRESH_MS);
    else clearInterval(liveTimer);
}

async function stop(): Promise<void> {
    try {
        await stopRun(runs.value[0].id);
        await loadRuns();
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    }
}

onMounted(async () => {
    try {
        await loadRuns();
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
        return;
    }
    const first = runs.value[0];
    if (first.source_kind === 'recording' && first.source.recording_id) {
        const url = stdurl(`/api/recordings/${encodeURIComponent(first.source.recording_id)}/file`);
        const token = await getRuntimeToken();
        if (token) url.searchParams.set('token', token);
        recordingSrc.value = url.toString();
    } else if (first.source_kind === 'live' && first.source.path) {
        streamUrl.value = await liveStreamUrl(first.source.path).catch(() => null);
        if (runs.value.some(isActive)) {
            await pollLive();
            liveTimer = setInterval(pollLive, LIVE_MS);
        }
    }
    if (runs.value.some(isActive)) refreshTimer = setTimeout(refresh, REFRESH_MS);
});

onUnmounted(() => {
    clearInterval(liveTimer);
    clearTimeout(refreshTimer);
});
</script>
