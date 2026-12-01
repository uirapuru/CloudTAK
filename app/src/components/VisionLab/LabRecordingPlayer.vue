<template>
    <div>
        <div class='d-flex gap-2'>
            <div
                v-for='(id, i) in runIds'
                :key='id'
                class='flex-fill position-relative'
            >
                <video
                    ref='videos'
                    :src='src'
                    class='w-100 d-block'
                    style='height: auto'
                    muted
                    playsinline
                    @timeupdate='onTime'
                    @loadedmetadata='onMeta'
                />
                <LabBoxes :boxes='current[i]?.boxes ?? []' />
                <SnapshotButton
                    :video='videos[i] ?? null'
                    :source='snapshotSource'
                />
            </div>
        </div>
        <div class='d-flex align-items-center gap-2 mt-2'>
            <button
                type='button'
                class='btn btn-sm btn-outline-secondary'
                @click='toggle'
                v-text='playing ? "❚❚" : "▶"'
            />
            <input
                type='range'
                class='form-range flex-grow-1'
                min='0'
                :max='duration'
                step='0.1'
                :value='time'
                data-testid='lab-seek'
                @input='seek(Number(($event.target as HTMLInputElement).value))'
            >
            <span
                class='small text-secondary'
                v-text='`${time.toFixed(1)} s`'
            />
        </div>
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: vision lab recording playback, one video per run (A, B), one shared slider; the
 * boxes come from the saved frames of each run (GET .../frames in windows of WINDOW_MS).
 */
import { computed, onMounted, ref } from 'vue';
import SnapshotButton from '../util/video/SnapshotButton.vue';
import type { SnapshotSource } from '../../base/vision-snapshot.ts';
import LabBoxes from './LabBoxes.vue';
import { frameAt, frames as getFrames, type LabFrame } from '../../base/vision-lab.ts';

const WINDOW_MS = 10_000;

const props = defineProps<{ src: string; runIds: number[]; recordingId?: string; label?: string }>();
const snapshotSource = computed<SnapshotSource | null>(() => props.recordingId
    ? { kind: 'recording', recording_id: props.recordingId, ...(props.label ? { label: props.label } : {}) }
    : null);

const videos = ref<HTMLVideoElement[]>([]);
const time = ref(0);
const duration = ref(0);
const playing = ref(false);
const loaded = ref<Array<{ from: number; to: number; list: LabFrame[] }>>([]);
const current = ref<Array<LabFrame | null>>([]);

async function ensure(tMs: number): Promise<void> {
    await Promise.all(props.runIds.map(async (id, i) => {
        const have = loaded.value[i];
        if (have && tMs >= have.from && tMs <= have.to) return;
        const from = Math.max(0, tMs - 1000);
        const list = await getFrames(id, from, from + WINDOW_MS);
        loaded.value[i] = { from, to: from + WINDOW_MS, list };
    }));
}

async function show(tMs: number): Promise<void> {
    await ensure(tMs);
    current.value = props.runIds.map((_, i) => frameAt(loaded.value[i]?.list ?? [], tMs));
}

async function onTime(ev: Event): Promise<void> {
    time.value = (ev.target as HTMLVideoElement).currentTime;
    await show(Math.round(time.value * 1000));
}

function onMeta(ev: Event): void {
    const d = (ev.target as HTMLVideoElement).duration;
    if (Number.isFinite(d)) duration.value = d;
}

async function seek(seconds: number): Promise<void> {
    time.value = seconds;
    for (const v of videos.value) v.currentTime = seconds;
    await show(Math.round(seconds * 1000));
}

function toggle(): void {
    playing.value = !playing.value;
    for (const v of videos.value) {
        if (playing.value) v.play().catch(() => undefined);
        else v.pause();
    }
}

onMounted(() => show(0));
</script>
