<template>
    <div class='p-3'>
        <div
            v-if='notice'
            class='alert'
            :class='notice.level === "warning" ? "alert-warning" : "alert-info"'
            data-testid='lab-notice'
            v-text='notice.text'
        />
        <div
            v-if='error'
            class='alert alert-danger'
            data-testid='snapshots-error'
            v-text='error'
        />
        <p
            class='text-secondary small'
            v-text='t("visionLab.snapshots.hint")'
        />
        <TablerNone
            v-if='loaded && !items.length'
            :label='t("visionLab.snapshots.none")'
            :create='false'
        />
        <div class='snap-grid'>
            <div
                v-for='s in items'
                :key='s.id'
                class='card'
                :data-testid='`snapshot-${s.id}`'
            >
                <RouterLink
                    :to='snapshotPath(s.id)'
                    class='text-reset text-decoration-none'
                >
                    <img
                        v-if='images[s.id]'
                        :src='images[s.id]'
                        class='card-img-top snap-thumb'
                        loading='lazy'
                        alt=''
                    >
                    <div class='card-body p-2 small'>
                        <div
                            class='fw-semibold text-truncate'
                            v-text='sourceLabel(s.source)'
                        />
                        <div
                            class='text-secondary'
                            v-text='formatTime(s.created_at)'
                        />
                        <div
                            v-if='s.state === "done"'
                            v-text='t("visionLab.snapshots.counts", { persons: s.persons_count, faces: s.faces_count, plates: s.plates_count })'
                        />
                        <span
                            v-else
                            class='badge'
                            :class='s.state === "failed" ? "bg-red text-white" : "bg-yellow text-dark"'
                            v-text='t(`visionLab.snapshots.state.${s.state}`)'
                        />
                    </div>
                </RouterLink>
            </div>
        </div>
    </div>
</template>

<script setup lang='ts'>
/** taklab: vision lab gallery of frame snapshots (spec 2026-12-01-vision-lab-snapshots). */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { TablerNone } from '@tak-ps/vue-tabler';
import {
    errorText, listSnapshots, snapshotImageUrl, snapshotPath, snapshotWaiting,
    type LabNotice, type LabSnapshotItem, type SnapSource,
} from '../../base/vision-lab.ts';

const POLL_MS = 3000;

const { t, locale } = useI18n();
const items = ref<LabSnapshotItem[]>([]);
const images = ref<Record<number, string>>({});
const notice = ref<LabNotice>(null);
const loaded = ref(false);
const error = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;
let stopped = false;

function sourceLabel(src: SnapSource): string {
    return src.label || src.path || src.recording_id || '?';
}

function formatTime(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale.value);
}

async function load(): Promise<void> {
    let retry = false;
    try {
        const out = await listSnapshots();
        items.value = out.snapshots;
        notice.value = out.notice;
        error.value = '';
        for (const s of out.snapshots) {
            if (!images.value[s.id]) images.value[s.id] = await snapshotImageUrl(s.id);
        }
    } catch (err) {
        error.value = errorText(err);
        retry = true;  // chwilowy błąd usługi: próbujemy dalej, zamiast zostawić stary obraz
    } finally {
        loaded.value = true;
    }
    if (!stopped && (retry || items.value.some((s) => snapshotWaiting(s)))) timer = setTimeout(load, POLL_MS);
}

onMounted(load);
onBeforeUnmount(() => {
    stopped = true;
    clearTimeout(timer);
});
</script>

<style scoped>
.snap-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 0.75rem; }
.snap-thumb { aspect-ratio: 16 / 9; object-fit: cover; }
</style>
