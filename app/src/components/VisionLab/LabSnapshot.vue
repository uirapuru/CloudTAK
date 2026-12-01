<template>
    <div class='p-3'>
        <RouterLink
            :to='snapshotPath()'
            class='small'
        >
            {{ t("visionLab.snapshots.back") }}
        </RouterLink>
        <div
            v-if='error'
            class='alert alert-danger mt-2'
            data-testid='snapshot-error'
            v-text='error'
        />
        <TablerLoading v-if='!view' />
        <template v-else>
            <div
                v-if='view.notice'
                class='alert mt-2'
                :class='view.notice.level === "warning" ? "alert-warning" : "alert-info"'
                v-text='view.notice.text'
            />
            <div class='row g-3 mt-1'>
                <div class='col-lg-8'>
                    <div class='position-relative'>
                        <img
                            v-if='image'
                            :src='image'
                            class='w-100 d-block'
                            alt=''
                        >
                        <div
                            v-for='(b, i) in view.persons'
                            :key='`p${i}`'
                            class='snap-box snap-box-person'
                            :style='boxStyle(b)'
                        />
                        <div
                            v-for='f in view.faces'
                            :key='`f${f.index}`'
                            class='snap-box snap-box-face'
                            :class='{ "snap-box-selected": selected === `face-${f.index}` }'
                            :style='boxStyle(f.box)'
                            @click='selected = `face-${f.index}`'
                        />
                        <div
                            v-for='p in view.plates'
                            :key='`n${p.index}`'
                            class='snap-box snap-box-plate'
                            :class='{ "snap-box-selected": selected === `plate-${p.index}` }'
                            :style='boxStyle(p.box)'
                            @click='selected = `plate-${p.index}`'
                        />
                    </div>
                    <div class='small text-secondary mt-2'>
                        <a
                            v-if='view.source.kind === "recording" && view.source.recording_id'
                            :href='`/menu/recordings?open=${encodeURIComponent(view.source.recording_id)}`'
                            target='_blank'
                            data-testid='source-recording'
                            v-text='sourceText'
                        />
                        <span
                            v-else
                            v-text='sourceText'
                        /> 
                        · <span v-text='t("visionLab.snapshots.by", { who: view.created_by, when: formatTime(view.created_at) })' />
                    </div>
                </div>
                <div class='col-lg-4'>
                    <div
                        v-if='view.state === "pending"'
                        class='badge bg-yellow text-dark'
                        v-text='t("visionLab.snapshots.state.pending")'
                    />
                    <div
                        v-else-if='view.state === "failed"'
                        class='alert alert-danger'
                        v-text='view.error || t("visionLab.snapshots.state.failed")'
                    />
                    <template v-else>
                        <div
                            v-if='nothing'
                            class='text-secondary'
                            v-text='t("visionLab.snapshots.nothing")'
                        />
                        <div
                            v-else
                            class='fw-semibold mb-2'
                            v-text='t("visionLab.snapshots.persons", { n: view.persons_count })'
                        />

                        <div
                            v-for='f in view.faces'
                            :key='`face${f.index}`'
                            class='card mb-2'
                            :class='{ "border-primary": selected === `face-${f.index}` }'
                            :data-testid='`face-${f.index}`'
                        >
                            <div class='card-body p-2 d-flex gap-2'>
                                <img
                                    v-if='faceImages[f.index]'
                                    :src='faceImages[f.index]'
                                    class='snap-face'
                                    alt=''
                                >
                                <img
                                    v-if='f.match && f.match.thumb_sighting !== null && links[`face-${f.match.thumb_sighting}`]'
                                    :src='links[`face-${f.match.thumb_sighting}`]'
                                    class='snap-face'
                                    data-testid='person-thumb'
                                    :title='t("visionLab.snapshots.personThumb")'
                                    alt=''
                                >
                                <div class='flex-grow-1 small'>
                                    <div
                                        v-if='f.weak'
                                        class='text-secondary'
                                        v-text='t("visionLab.snapshots.weak")'
                                    />
                                    <div
                                        v-else-if='f.match'
                                        class='fw-semibold'
                                        v-text='t("visionLab.snapshots.match", { name: f.match.name || t("visionLab.snapshots.person", { n: f.match.number }), percent: f.match.percent })'
                                    />
                                    <div
                                        v-else
                                        v-text='t("visionLab.snapshots.unknown")'
                                    />
                                    <ul
                                        v-if='f.sightings.length'
                                        class='list-unstyled mb-1'
                                    >
                                        <li
                                            v-for='s in f.sightings'
                                            :key='s.id'
                                            data-testid='sighting'
                                        >
                                            <a
                                                :href='links[`frame-${s.id}`]'
                                                target='_blank'
                                                data-testid='sighting-frame'
                                                v-text='t("visionLab.snapshots.seen", { where: s.stream, when: formatTime(s.ended_at) })'
                                            />
                                            <a
                                                v-if='s.analysis_id !== null'
                                                class='ms-1'
                                                :href='analysisPath(s.analysis_id)'
                                                :target='ANALYSIS_WINDOW'
                                                data-testid='sighting-analysis'
                                                v-text='t("visionLab.snapshots.analysis")'
                                            />
                                        </li>
                                    </ul>
                                    <span
                                        v-if='f.watched || added[`face-${f.index}`]'
                                        class='badge bg-green text-white'
                                        v-text='t("visionLab.snapshots.watched")'
                                    />
                                    <button
                                        v-else
                                        type='button'
                                        class='btn btn-sm btn-outline-primary'
                                        :data-testid='`watch-face-${f.index}`'
                                        :disabled='busy'
                                        @click='watch("face", f.index)'
                                        v-text='t("visionLab.snapshots.watch")'
                                    />
                                </div>
                            </div>
                        </div>

                        <div
                            v-for='p in view.plates'
                            :key='`plate${p.index}`'
                            class='card mb-2'
                            :class='{ "border-primary": selected === `plate-${p.index}` }'
                            :data-testid='`plate-${p.index}`'
                        >
                            <div class='card-body p-2 small'>
                                <div class='d-flex gap-2 align-items-center mb-1'>
                                    <input
                                        v-model='plateText[p.index]'
                                        class='form-control form-control-sm snap-plate'
                                        :data-testid='`plate-text-${p.index}`'
                                    >
                                    <span
                                        class='text-secondary'
                                        v-text='`${Math.round(p.confidence * 100)}%`'
                                    />
                                </div>
                                <div
                                    v-if='p.vehicle'
                                    v-text='t("visionLab.snapshots.vehicle", { plate: p.vehicle.name || p.vehicle.plate })'
                                />
                                <ul
                                    v-if='p.sightings.length'
                                    class='list-unstyled mb-1'
                                >
                                    <li
                                        v-for='s in p.sightings'
                                        :key='s.id'
                                        data-testid='sighting'
                                    >
                                        <a
                                            :href='links[`frame-${s.id}`]'
                                            target='_blank'
                                            data-testid='sighting-frame'
                                            v-text='t("visionLab.snapshots.seen", { where: s.stream, when: formatTime(s.ended_at) })'
                                        />
                                        <a
                                            v-if='s.analysis_id !== null'
                                            class='ms-1'
                                            :href='analysisPath(s.analysis_id)'
                                            :target='ANALYSIS_WINDOW'
                                            data-testid='sighting-analysis'
                                            v-text='t("visionLab.snapshots.analysis")'
                                        />
                                    </li>
                                </ul>
                                <span
                                    v-if='p.watched || added[`plate-${p.index}`]'
                                    class='badge bg-green text-white'
                                    v-text='t("visionLab.snapshots.watched")'
                                />
                                <button
                                    v-else
                                    type='button'
                                    class='btn btn-sm btn-outline-primary'
                                    :data-testid='`watch-plate-${p.index}`'
                                    :disabled='busy'
                                    @click='watch("plate", p.index)'
                                    v-text='t("visionLab.snapshots.watch")'
                                />
                            </div>
                        </div>
                    </template>

                    <div class='card mt-3'>
                        <div class='card-body p-2 small'>
                            <button
                                type='button'
                                class='btn btn-sm btn-primary'
                                data-testid='ocr'
                                :disabled='!ocr || busy || view.ocr.state === "pending"'
                                @click='readText'
                                v-text='t("visionLab.snapshots.ocr")'
                            />
                            <span
                                v-if='!ocr'
                                class='ms-2 text-secondary'
                                v-text='t("visionLab.snapshots.ocrOff")'
                            />
                            <span
                                v-else-if='view.ocr.state === "pending"'
                                class='ms-2 text-secondary'
                                v-text='t("visionLab.snapshots.ocrPending")'
                            />
                            <div
                                v-if='view.ocr.state === "failed"'
                                class='text-danger mt-1'
                                v-text='view.ocr.error'
                            />
                            <template v-if='view.ocr.state === "done"'>
                                <pre
                                    class='mt-2 mb-1 snap-text'
                                    v-text='view.ocr.text || t("visionLab.snapshots.noText")'
                                />
                                <button
                                    v-if='view.ocr.text'
                                    type='button'
                                    class='btn btn-sm btn-outline-secondary'
                                    @click='copyText'
                                    v-text='t("visionLab.snapshots.copy")'
                                />
                            </template>
                        </div>
                    </div>

                    <button
                        type='button'
                        class='btn btn-sm btn-outline-danger mt-3'
                        :disabled='busy'
                        @click='remove'
                        v-text='t("visionLab.snapshots.delete")'
                    />
                </div>
            </div>
        </template>
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: one frame snapshot of the vision lab: boxes (people grey, faces red, plates blue),
 * faces and plates compared with known people and vehicles, the watch list and OCR.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { TablerLoading } from '@tak-ps/vue-tabler';
import {
    deleteSnapshot, errorText, getSnapshot, ocrEnabled, ocrSnapshot, sightingImageUrl, snapshotImageUrl, snapshotPath,
    snapshotWaiting, watchFromSnapshot, type LabSnapshotView, type SnapBox,
} from '../../base/vision-lab.ts';
import { ANALYSIS_WINDOW, analysisPath } from '../../base/video-analysis.ts';

const POLL_MS = 3000;

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const id = Number(route.params.id);
const view = ref<LabSnapshotView | null>(null);
const image = ref('');
const faceImages = ref<Record<number, string>>({});
const plateText = ref<Record<number, string>>({});
const added = ref<Record<string, boolean>>({});
const selected = ref('');
const ocr = ref(false);
const busy = ref(false);
const error = ref('');
const links = ref<Record<string, string>>({});
let timer: ReturnType<typeof setTimeout> | undefined;
let stopped = false;

const nothing = computed(() => !!view.value && view.value.persons_count === 0 && !view.value.faces.length
    && !view.value.plates.length);

const sourceText = computed(() => {
    const src = view.value?.source;
    if (!src) return '';
    const name = src.label || src.path || src.recording_id || '?';
    if (src.kind === 'recording' && typeof src.t_ms === 'number') {
        const s = Math.floor(src.t_ms / 1000);
        return `${name} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    return name;
});

function boxStyle(b: SnapBox): Record<string, string> {
    const [x1, y1, x2, y2] = b;
    return { left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` };
}

function formatTime(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale.value);
}

function apply(next: LabSnapshotView): void {
    view.value = next;
    for (const p of next.plates) {
        if (plateText.value[p.index] === undefined) plateText.value[p.index] = p.text;
    }
}

async function loadLinks(next: LabSnapshotView): Promise<void> {
    const sightings = [...next.faces.flatMap((f) => f.sightings), ...next.plates.flatMap((p) => p.sightings)];
    for (const s of sightings) {
        if (!links.value[`frame-${s.id}`]) links.value[`frame-${s.id}`] = await sightingImageUrl(s.id, 'frame');
    }
    for (const f of next.faces) {
        const thumb = f.match?.thumb_sighting;
        if (thumb !== null && thumb !== undefined && !links.value[`face-${thumb}`]) {
            links.value[`face-${thumb}`] = await sightingImageUrl(thumb, 'face');
        }
    }
}

async function load(): Promise<void> {
    try {
        apply(await getSnapshot(id));
        error.value = '';
        if (!image.value) image.value = await snapshotImageUrl(id);
        for (const f of view.value?.faces ?? []) {
            if (!faceImages.value[f.index]) faceImages.value[f.index] = await snapshotImageUrl(id, f.index);
        }
        if (view.value) await loadLinks(view.value);
        schedule();
    } catch (err) {
        error.value = errorText(err);
        schedule(true);  // chwilowy błąd: odpytujemy dalej
    }
}

function schedule(retry = false): void {
    clearTimeout(timer);
    if (!stopped && (retry || (view.value && snapshotWaiting(view.value)))) timer = setTimeout(load, POLL_MS);
}

async function readText(): Promise<void> {
    busy.value = true;
    try {
        apply(await ocrSnapshot(id));
        error.value = '';
        schedule();
    } catch (err) {
        error.value = errorText(err);
    } finally {
        busy.value = false;
    }
}

async function watch(kind: 'face' | 'plate', index: number): Promise<void> {
    busy.value = true;
    try {
        const label = t('visionLab.snapshots.label', { when: new Date().toLocaleString(locale.value) });
        const body = kind === 'plate'
            ? { kind, index, label, plate: plateText.value[index] }
            : { kind, index, label };
        await watchFromSnapshot(id, body);
        added.value[`${kind}-${index}`] = true;
        error.value = '';
    } catch (err) {
        error.value = errorText(err);
    } finally {
        busy.value = false;
    }
}

async function copyText(): Promise<void> {
    if (view.value?.ocr.text) await navigator.clipboard?.writeText(view.value.ocr.text);
}

async function remove(): Promise<void> {
    busy.value = true;
    try {
        await deleteSnapshot(id);
        await router.push(snapshotPath());
    } catch (err) {
        error.value = errorText(err);
    } finally {
        busy.value = false;
    }
}

onMounted(async () => {
    ocr.value = await ocrEnabled();
    await load();
});
onBeforeUnmount(() => {
    stopped = true;
    clearTimeout(timer);
});
</script>

<style scoped>
.snap-box { position: absolute; border: 2px solid; cursor: pointer; }
.snap-box-person { border-color: #adb5bd; pointer-events: none; }
.snap-box-face { border-color: #d63939; }
.snap-box-plate { border-color: #206bc4; }
.snap-box-selected { border-width: 4px; }
.snap-face { width: 64px; height: 64px; object-fit: cover; border-radius: 4px; }
.snap-plate { max-width: 10rem; font-family: monospace; }
.snap-text { white-space: pre-wrap; max-height: 16rem; overflow: auto; }
</style>
