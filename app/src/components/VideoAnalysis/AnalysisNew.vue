<template>
    <div
        ref='root'
        class='p-3 d-flex flex-column gap-3 analysis-new'
        data-testid='analysis-new-form'
    >
        <h2
            class='m-0'
            v-text='t("videoAnalysis.new")'
        />
        <TablerLoading v-if='loading' />
        <TablerAlert
            v-if='error'
            :err='error'
        />

        <template v-if='!loading && templates.length'>
            <TablerNone
                v-if='!sources.live.length && !sources.recordings.length'
                :label='t("videoAnalysis.nothing")'
                :create='false'
            />
            <template v-else>
                <div>
                    <label
                        class='form-label'
                        for='analysis-source'
                        v-text='t("videoAnalysis.source")'
                    />
                    <select
                        id='analysis-source'
                        v-model='sourceKey'
                        class='form-select'
                        data-testid='analysis-source'
                    >
                        <option
                            value=''
                            disabled
                            v-text='t("videoAnalysis.pickSource")'
                        />
                        <optgroup
                            v-if='sources.live.length'
                            :label='t("videoAnalysis.live")'
                        >
                            <option
                                v-for='s in sources.live'
                                :key='s.path'
                                :value='`live:${s.path}`'
                                v-text='liveLabel(s)'
                            />
                        </optgroup>
                        <optgroup
                            v-if='sources.recordings.length'
                            :label='t("videoAnalysis.recordings")'
                        >
                            <option
                                v-for='r in sources.recordings'
                                :key='r.id'
                                :value='`recording:${r.id}`'
                            >
                                {{ r.name }} · {{ when(r.started_at, locale) }}
                            </option>
                        </optgroup>
                    </select>
                    <div
                        v-if='missing'
                        class='alert alert-warning mt-2 mb-0'
                        role='status'
                        data-testid='analysis-source-missing'
                        v-text='missing === "recording" ? t("videoAnalysis.missingRecording") : t("videoAnalysis.missingLive")'
                    />
                </div>

                <div>
                    <div
                        class='form-label'
                        v-text='t("videoAnalysis.template")'
                    />
                    <TemplatePicker
                        v-model='templateKey'
                        :templates='templates'
                    />
                </div>

                <div
                    v-for='(spec, name) in template?.params ?? {}'
                    :key='`${templateKey}-${name}`'
                    :data-testid='`analysis-param-${name}`'
                >
                    <template v-if='spec.type === "bool"'>
                        <label class='form-check form-switch m-0'>
                            <input
                                v-model='values[name]'
                                type='checkbox'
                                class='form-check-input'
                            >
                            <span
                                class='form-check-label'
                                v-text='paramLabel(name)'
                            />
                        </label>
                    </template>
                    <template v-else>
                        <label
                            class='form-label'
                            :for='`analysis-param-input-${name}`'
                            v-text='paramLabel(name)'
                        />

                        <!-- line and zone: drawn on a still frame of the source -->
                        <template v-if='spec.type === "line" || spec.type === "zone"'>
                            <div
                                v-if='grabbing && frameSourceUrl'
                                class='analysis-frame-source rounded overflow-hidden mb-2'
                            >
                                <VideoPlayer
                                    v-if='choice?.source === "live"'
                                    :url='frameSourceUrl'
                                />
                                <video
                                    v-else
                                    :src='frameSourceUrl'
                                    class='w-100 h-100'
                                    crossorigin='anonymous'
                                    preload='auto'
                                    muted
                                    playsinline
                                />
                                <div
                                    class='analysis-frame-wait small'
                                    v-text='t("videoAnalysis.draw.grabbing")'
                                />
                            </div>
                            <FrameDraw
                                :model-value='(values[name] as number[][] | null) ?? []'
                                :mode='spec.type'
                                :image='frame'
                                @update:model-value='values[name] = $event'
                            />
                            <div class='d-flex align-items-center gap-2 mt-1'>
                                <span
                                    v-if='!frame && !grabbing'
                                    class='small text-muted flex-grow-1'
                                    v-text='t("videoAnalysis.draw.noFrame")'
                                />
                                <button
                                    v-if='!grabbing'
                                    type='button'
                                    class='btn btn-sm btn-outline-secondary ms-auto'
                                    @click='startGrab'
                                    v-text='t("videoAnalysis.draw.newFrame")'
                                />
                            </div>
                        </template>

                        <!-- words: chips, Enter or comma adds one -->
                        <template v-else-if='spec.type === "words"'>
                            <div class='form-control d-flex flex-wrap align-items-center gap-1'>
                                <span
                                    v-for='word in (values[name] as string[])'
                                    :key='word'
                                    class='badge bg-blue-lt d-inline-flex align-items-center gap-1'
                                >
                                    <span
                                        data-testid='analysis-word'
                                        v-text='word'
                                    />
                                    <button
                                        type='button'
                                        class='btn-close btn-close-sm'
                                        :aria-label='t("videoAnalysis.removeWord", { word })'
                                        @click='removeWord(name, word)'
                                    />
                                </span>
                                <input
                                    :id='`analysis-param-input-${name}`'
                                    v-model='wordDrafts[name]'
                                    type='text'
                                    class='border-0 flex-grow-1 analysis-word-input'
                                    :maxlength='MAX_WORD_LEN'
                                    :disabled='(values[name] as string[]).length >= (spec.max ?? MAX_WORDS)'
                                    :placeholder='t("videoAnalysis.wordsPlaceholder")'
                                    @keydown='wordKey(name, spec, $event)'
                                    @blur='addWord(name, spec)'
                                >
                            </div>
                            <div
                                class='small text-muted mt-1'
                                v-text='t("videoAnalysis.wordsHint", { max: spec.max ?? MAX_WORDS })'
                            />
                        </template>

                        <!-- classes: people and vehicles, at least one -->
                        <div
                            v-else-if='spec.type === "classes"'
                            class='d-flex gap-3'
                        >
                            <label
                                v-for='cls in COUNT_CLASSES'
                                :key='cls'
                                class='form-check m-0'
                            >
                                <input
                                    type='checkbox'
                                    class='form-check-input'
                                    :checked='(values[name] as string[]).includes(cls)'
                                    :data-testid='`analysis-class-${cls}`'
                                    @change='toggleClass(name, cls, ($event.target as HTMLInputElement).checked)'
                                >
                                <span
                                    class='form-check-label'
                                    v-text='t(`videoAnalysis.count.${cls}`)'
                                />
                            </label>
                        </div>

                        <!-- number within the template range -->
                        <div
                            v-else-if='spec.type === "number"'
                            class='d-flex align-items-center gap-2'
                        >
                            <input
                                :id='`analysis-param-input-${name}`'
                                v-model.number='values[name]'
                                type='number'
                                class='form-control analysis-number'
                                :class='{ "is-invalid": !numberOk(values[name], spec) }'
                                :min='spec.min'
                                :max='spec.max'
                                :step='spec.integer ? 1 : "any"'
                            >
                            <span
                                v-if='spec.min !== undefined && spec.max !== undefined'
                                class='small text-muted'
                                data-testid='analysis-range'
                                v-text='t("videoAnalysis.range", { min: spec.min, max: spec.max })'
                            />
                        </div>
                    </template>
                </div>

                <div
                    v-if='runningId !== null'
                    class='alert alert-info mb-0 d-flex align-items-center gap-2'
                    role='status'
                    data-testid='analysis-running'
                >
                    <span
                        class='flex-grow-1'
                        v-text='t("videoAnalysis.alreadyRunning")'
                    />
                    <button
                        type='button'
                        class='btn btn-sm btn-primary'
                        data-testid='analysis-open-running'
                        @click='openView(runningId)'
                        v-text='t("videoAnalysis.openRunning")'
                    />
                </div>
                <div
                    v-else
                    class='d-flex'
                >
                    <button
                        type='button'
                        class='btn btn-primary ms-auto'
                        :disabled='!ready || submitting'
                        data-testid='analysis-submit'
                        @click='submit'
                        v-text='t("videoAnalysis.analyse")'
                    />
                </div>
            </template>
        </template>
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: new analysis wizard (/analysis/new?path=|recording_id=&template=): the
 * source (a live stream or a ready recording), the template, then its parameters
 * by type. The counting line and the motion zone are drawn on a still frame of
 * the source; when no frame can be grabbed the drawing goes on an empty box.
 * A stream already being analysed opens that analysis instead of a new one.
 */
import { ref, reactive, computed, watch, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { TablerAlert, TablerLoading, TablerNone } from '@tak-ps/vue-tabler';
import { getRuntimeToken, stdurl } from '../../std.ts';
import VideoPlayer from '../util/VideoPlayer.vue';
import FrameDraw from './FrameDraw.vue';
import TemplatePicker from './TemplatePicker.vue';
import {
    COUNT_CLASSES,
    MAX_WORDS,
    MAX_WORD_LEN,
    type AnalysisChoice,
    type AnalysisTemplate,
    type LiveSource,
    type RecordingSource,
    type TemplateParam,
    getSources,
    getTemplates,
    grabFrame,
    isConflict,
    liveAnalysisOf,
    liveStreamUrl,
    startAnalysis,
    when,
} from '../../base/video-analysis.ts';

/** How long the wizard waits for a picture before drawing on an empty box. */
const GRAB_TIMEOUT_MS = 15000;
const GRAB_EVERY_MS = 500;

const { t, te, locale } = useI18n();
const route = useRoute();
const router = useRouter();

const loading = ref(true);
const error = ref<Error | undefined>();
const submitting = ref(false);
const templates = ref<AnalysisTemplate[]>([]);
const sources = ref<{ live: LiveSource[]; recordings: RecordingSource[] }>({ live: [], recordings: [] });
const sourceKey = ref('');
const templateKey = ref('');
const values = reactive<Record<string, unknown>>({});
const wordDrafts = reactive<Record<string, string>>({});

const root = ref<HTMLElement | null>(null);
/** The source named in the address is not on the list (a recording still processing, a stream off air). */
const missing = ref<'live' | 'recording' | null>(null);
const frame = ref<string | null>(null);
const grabbing = ref(false);
const frameSourceUrl = ref<string | null>(null);
let grabTimer: ReturnType<typeof setInterval> | undefined;
let grabRun = 0;

const template = computed(() => templates.value.find((x) => x.key === templateKey.value));

const choice = computed<AnalysisChoice | null>(() => {
    const [kind, ...rest] = sourceKey.value.split(':');
    const value = rest.join(':');
    if (!value) return null;
    if (kind === 'live') return { source: 'live', path: value };
    if (kind === 'recording') return { source: 'recording', recording_id: value };
    return null;
});

const runningId = computed(() => {
    const c = choice.value;
    if (c?.source !== 'live') return null;
    return sources.value.live.find((s) => s.path === c.path)?.analysis ?? null;
});

const drawsOnFrame = computed(() => Object.values(template.value?.params ?? {})
    .some((p) => p.type === 'line' || p.type === 'zone'));

function liveLabel(s: LiveSource): string {
    const parts = [s.path];
    if (s.account) parts.push(s.account);
    if (s.analysis !== null) parts.push(t('videoAnalysis.busy'));
    return parts.join(' · ');
}

function paramLabel(name: string): string {
    const key = `videoAnalysis.param.${name}`;
    return te(key) ? t(key) : name;
}

function numberOk(value: unknown, spec: TemplateParam): boolean {
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    if (spec.min !== undefined && value < spec.min) return false;
    if (spec.max !== undefined && value > spec.max) return false;
    return !spec.integer || Number.isInteger(value);
}

function paramOk(value: unknown, spec: TemplateParam): boolean {
    const list = Array.isArray(value) ? value : [];
    switch (spec.type) {
        case 'line': return spec.required ? list.length === 2 : list.length === 0 || list.length === 2;
        case 'zone': return list.length === 0 || (list.length >= (spec.min ?? 3) && list.length <= (spec.max ?? 20));
        case 'classes': return list.length > 0;
        case 'number': return numberOk(value, spec);
        case 'words': return list.length <= (spec.max ?? MAX_WORDS);
        case 'bool': return typeof value === 'boolean';
    }
    return true;
}

const ready = computed(() => {
    if (!choice.value || !template.value) return false;
    return Object.entries(template.value.params).every(([name, spec]) => paramOk(values[name], spec));
});

function resetValues(): void {
    for (const key of Object.keys(values)) delete values[key];
    for (const key of Object.keys(wordDrafts)) delete wordDrafts[key];
    for (const [name, spec] of Object.entries(template.value?.params ?? {})) {
        const value = spec.default;
        values[name] = Array.isArray(value) ? value.map((v) => Array.isArray(v) ? [...v] : v) : value;
        if (spec.type === 'line' && value === null) values[name] = [];
        if (spec.type === 'words') wordDrafts[name] = '';
    }
}

function addWord(name: string, spec: TemplateParam): void {
    const word = (wordDrafts[name] ?? '').trim();
    wordDrafts[name] = '';
    const words = values[name] as string[];
    if (!word || word.length > MAX_WORD_LEN || words.includes(word)) return;
    if (words.length >= (spec.max ?? MAX_WORDS)) return;
    values[name] = [...words, word];
}

function wordKey(name: string, spec: TemplateParam, event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ',') {
        event.preventDefault();
        addWord(name, spec);
    }
}

function removeWord(name: string, word: string): void {
    values[name] = (values[name] as string[]).filter((w) => w !== word);
}

function toggleClass(name: string, cls: string, on: boolean): void {
    const list = (values[name] as string[]).filter((c) => c !== cls);
    values[name] = on ? [...list, cls] : list;
}

// -- still frame -------------------------------------------------------------------------

function stopGrab(): void {
    grabRun++;
    if (grabTimer !== undefined) clearInterval(grabTimer);
    grabTimer = undefined;
    grabbing.value = false;
    frameSourceUrl.value = null;
}

async function sourceUrl(c: AnalysisChoice): Promise<string | null> {
    if (c.source === 'live') return await liveStreamUrl(c.path);
    const url = stdurl(`/api/recordings/${encodeURIComponent(c.recording_id)}/file`);
    const token = await getRuntimeToken();
    if (token) url.searchParams.set('token', token);
    return url.toString();
}

async function startGrab(): Promise<void> {
    stopGrab();
    frame.value = null;
    const c = choice.value;
    if (!c || !drawsOnFrame.value) return;
    const mine = grabRun;
    grabbing.value = true;
    let url: string | null;
    try {
        url = await sourceUrl(c);
    } catch {
        url = null;
    }
    if (mine !== grabRun) return;
    if (!url) {
        grabbing.value = false;
        return;
    }
    frameSourceUrl.value = url;
    const started = Date.now();
    grabTimer = setInterval(() => {
        const video = root.value?.querySelector<HTMLVideoElement>('.analysis-frame-source video');
        const image = video ? grabFrame(video) : null;
        if (image) frame.value = image;
        if (image || Date.now() - started > GRAB_TIMEOUT_MS) stopGrab();
    }, GRAB_EVERY_MS);
}

watch([sourceKey, drawsOnFrame], () => void startGrab());
// a line or zone belongs to the frame of the old source
watch(sourceKey, (key) => {
    if (key) missing.value = null;
    for (const [name, spec] of Object.entries(template.value?.params ?? {})) {
        if (spec.type === 'line' || spec.type === 'zone') values[name] = [];
    }
});
watch(templateKey, resetValues);

// -- start ---------------------------------------------------------------------------------

function openView(id: number): void {
    void router.push({ name: 'analysis-view', params: { id: String(id) } });
}

async function submit(): Promise<void> {
    const c = choice.value;
    if (!c || !template.value || !ready.value) return;
    if (runningId.value !== null) {
        openView(runningId.value);
        return;
    }
    submitting.value = true;
    error.value = undefined;
    try {
        const params: Record<string, unknown> = {};
        for (const name of Object.keys(template.value.params)) params[name] = values[name];
        const a = await startAnalysis({ ...c, template: template.value.key, params });
        openView(a.id);
    } catch (err) {
        const running = isConflict(err) && c.source === 'live'
            ? await liveAnalysisOf(c.path).catch(() => null)
            : null;
        if (running !== null) openView(running);
        else error.value = err instanceof Error ? err : new Error(String(err));
    } finally {
        submitting.value = false;
    }
}

function firstQuery(value: unknown): string {
    const v = Array.isArray(value) ? value[0] : value;
    return typeof v === 'string' ? v : '';
}

onMounted(async () => {
    try {
        const [tpls, srcs] = await Promise.all([getTemplates(), getSources()]);
        templates.value = tpls;
        sources.value = srcs;

        const path = firstQuery(route.query.path);
        const recording = firstQuery(route.query.recording_id);
        if (path) {
            if (srcs.live.some((s) => s.path === path)) sourceKey.value = `live:${path}`;
            else missing.value = 'live';
        } else if (recording) {
            if (srcs.recordings.some((r) => r.id === recording)) sourceKey.value = `recording:${recording}`;
            else missing.value = 'recording';
        } else if (srcs.live.length) sourceKey.value = `live:${srcs.live[0].path}`;
        else if (srcs.recordings.length) sourceKey.value = `recording:${srcs.recordings[0].id}`;

        const wanted = firstQuery(route.query.template);
        templateKey.value = tpls.find((x) => x.key === wanted)?.key
            ?? tpls.find((x) => x.key === 'identify')?.key
            ?? tpls[0]?.key ?? '';
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    } finally {
        loading.value = false;
    }
});

onUnmounted(stopGrab);
</script>

<style scoped>
.analysis-new {
    max-width: 960px;
}

.analysis-frame-source {
    position: relative;
    width: 320px;
    max-width: 100%;
    aspect-ratio: 16 / 9;
    background: #000;
}

/* the wizard only takes a frame; the live analysis switch belongs to the video wall */
.analysis-frame-source :deep(.live-analysis) {
    display: none;
}

.analysis-frame-wait {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 2px 6px;
    background: rgba(0, 0, 0, 0.6);
    color: #fff;
}

.analysis-word-input {
    outline: none;
    min-width: 8rem;
    background: transparent;
}

.analysis-number {
    max-width: 12rem;
}
</style>
