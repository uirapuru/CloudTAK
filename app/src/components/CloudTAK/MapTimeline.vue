<template>
    <div
        class='map-timeline bg-dark text-white rounded shadow px-3 py-2'
        role='region'
        :aria-label='t("timeline.title")'
    >
        <div class='d-flex align-items-center gap-2 flex-wrap'>
            <IconHistory
                :size='20'
                stroke='1.5'
                class='text-success'
            />
            <span
                class='fw-bold text-success me-1'
                v-text='t("timeline.title")'
            />
            <input
                class='form-control form-control-sm map-timeline-time'
                type='datetime-local'
                step='1'
                :value='cursorText'
                :disabled='!body'
                :aria-label='t("timeline.time")'
                @change='onTime'
            >
            <span
                class='text-white-50 small'
                v-text='zoneName'
            />
            <div class='ms-auto d-flex align-items-center gap-2'>
                <select
                    v-model.number='speed'
                    class='form-select form-select-sm map-timeline-select'
                    :aria-label='t("timeline.speed")'
                >
                    <option
                        v-for='s in SPEEDS'
                        :key='s'
                        :value='s'
                        v-text='`${s}×`'
                    />
                </select>
                <select
                    v-model.number='windowHours'
                    class='form-select form-select-sm map-timeline-select'
                    :aria-label='t("timeline.window")'
                    @change='load(false)'
                >
                    <option
                        v-for='h in WINDOW_HOURS'
                        :key='h'
                        :value='h'
                        v-text='h >= 168 ? t("timeline.days", { n: h / 24 }) : t("timeline.hours", { n: h })'
                    />
                </select>
                <button
                    class='btn btn-sm btn-outline-light d-flex align-items-center gap-1'
                    :title='t("timeline.liveHint")'
                    @click='close'
                >
                    <IconBroadcast
                        :size='16'
                        stroke='1.5'
                    />
                    {{ t('timeline.live') }}
                </button>
                <button
                    class='btn btn-sm btn-ghost-light'
                    :aria-label='t("timeline.close")'
                    :title='t("timeline.close")'
                    @click='close'
                >
                    <IconX
                        :size='16'
                        stroke='1.5'
                    />
                </button>
            </div>
        </div>
        <div class='d-flex align-items-center gap-2 mt-2'>
            <button
                class='btn btn-sm btn-outline-light'
                :disabled='!body'
                :aria-label='playing ? t("timeline.pause") : t("timeline.play")'
                :title='playing ? t("timeline.pause") : t("timeline.play")'
                @click='togglePlay'
            >
                <IconPlayerPause
                    v-if='playing'
                    :size='16'
                    stroke='1.5'
                />
                <IconPlayerPlay
                    v-else
                    :size='16'
                    stroke='1.5'
                />
            </button>
            <span
                class='small text-white-50 text-nowrap'
                v-text='edge(range.since)'
            />
            <input
                class='form-range flex-grow-1'
                type='range'
                :min='range.since'
                :max='range.until'
                :step='1000'
                :value='cursor'
                :disabled='!body'
                :aria-label='t("timeline.slider")'
                @input='onSlider'
            >
            <span
                class='small text-white-50 text-nowrap'
                v-text='edge(range.until)'
            />
        </div>
        <div
            v-if='message'
            class='small mt-1 d-flex align-items-center gap-1'
            :class='messageWarn ? "text-warning" : "text-white-50"'
        >
            <IconAlertTriangle
                v-if='messageWarn'
                :size='14'
                stroke='1.5'
            />
            <span v-text='message' />
        </div>
    </div>
</template>

<script setup lang='ts'>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import type { GeoJSONSource, LayerSpecification } from 'maplibre-gl';
import {
    IconAlertTriangle, IconBroadcast, IconHistory, IconPlayerPause, IconPlayerPlay, IconX,
} from '@tabler/icons-vue';
import { std } from '../../std.ts';
import { useMapStore } from '../../stores/map.ts';
import COT from '../../base/cot.ts';
import cotStyles from '../../utils/styles.ts';
import {
    DEFAULT_WINDOW_HOURS, SPEEDS, TIMELINE_SOURCE, WINDOW_HOURS, clamp, frameFeatures, incomplete,
    stateAt, timelineOpen,
} from '../../base/map-timeline.ts';
import type { TimelineBody } from '../../base/map-timeline.ts';

const { t, locale } = useI18n();
const mapStore = useMapStore();

const TICK_MS = 250;
const LIVE_SOURCE = '-1';

const body = shallowRef<TimelineBody | null>(null);
const range = ref({ since: Date.now() - DEFAULT_WINDOW_HOURS * 3_600_000, until: Date.now() });
const cursor = ref(range.value.until);
const playing = ref(false);
const speed = ref(SPEEDS[0]);
const windowHours = ref(DEFAULT_WINDOW_HOURS);
const message = ref('');
const messageWarn = ref(false);
let timer: ReturnType<typeof setInterval> | undefined;
let generation = 0;
const hidden: string[] = [];
const added: string[] = [];

const zoneName = computed(() => {
    const part = new Intl.DateTimeFormat(locale.value, { timeZoneName: 'short' })
        .formatToParts(new Date()).find((p) => p.type === 'timeZoneName');
    return part ? part.value : '';
});

function pad(n: number): string {
    return String(n).padStart(2, '0');
}

/** Local time for datetime-local: YYYY-MM-DDTHH:MM:SS. */
function localText(ms: number): string {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const cursorText = computed(() => localText(cursor.value));

function edge(ms: number): string {
    return new Date(ms).toLocaleString(locale.value, {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
}

function say(text: string, warn = false): void {
    message.value = text;
    messageWarn.value = warn;
}

function map() {
    return mapStore.map;
}

function setupLayers(): void {
    const m = map();
    for (const layer of m.getStyle().layers) {
        if ('source' in layer && layer.source === LIVE_SOURCE && m.getLayoutProperty(layer.id, 'visibility') !== 'none') {
            m.setLayoutProperty(layer.id, 'visibility', 'none');
            hidden.push(layer.id);
        }
    }
    if (!m.getSource(TIMELINE_SOURCE)) {
        m.addSource(TIMELINE_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    }
    const layers: LayerSpecification[] = cotStyles(TIMELINE_SOURCE, {
        group: true, icons: true, course: true, labels: { size: 8 },
    });
    for (const layer of layers) {
        if (!m.getLayer(layer.id)) {
            m.addLayer(layer);
            added.push(layer.id);
        }
    }
}

function teardownLayers(): void {
    const m = map();
    if (!m) return;
    for (const id of added.splice(0)) {
        if (m.getLayer(id)) m.removeLayer(id);
    }
    if (m.getSource(TIMELINE_SOURCE)) m.removeSource(TIMELINE_SOURCE);
    for (const id of hidden.splice(0)) {
        if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', 'visible');
    }
}

function render(): void {
    const b = body.value;
    const source = map()?.getSource(TIMELINE_SOURCE) as GeoJSONSource | undefined;
    if (!b || !source) return;
    const features = frameFeatures(stateAt(b, cursor.value), cursor.value).map((f) => COT.as_rendered(f));
    source.setData({ type: 'FeatureCollection', features });
}

async function load(toEnd: boolean): Promise<void> {
    const gen = ++generation;
    stop();
    const until = Date.now();
    const since = until - windowHours.value * 3_600_000;
    range.value = { since, until };
    if (toEnd) cursor.value = until;
    say(t('timeline.loading'));
    try {
        const query = new URLSearchParams({ since: new Date(since).toISOString(), until: new Date(until).toISOString() });
        const result = await std(`/api/timeline?${query}`) as TimelineBody;
        if (gen !== generation) return;
        body.value = result;
        range.value = { since: result.since, until: result.until };
        cursor.value = toEnd ? result.until : clamp(cursor.value, result);
        if (!result.tracks.length && !result.objects.length) say(t('timeline.empty'));
        else if (incomplete(result)) say(t('timeline.incomplete'), true);
        else say('');
        render();
    } catch (err) {
        if (gen !== generation) return;
        say(err instanceof Error ? err.message : String(err), true);
    }
}

function stop(): void {
    playing.value = false;
    if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
    }
}

function togglePlay(): void {
    const b = body.value;
    if (!b) return;
    if (playing.value) {
        stop();
        return;
    }
    if (cursor.value >= b.until) cursor.value = b.since;
    playing.value = true;
    timer = setInterval(() => {
        cursor.value = Math.min(b.until, cursor.value + TICK_MS * speed.value);
        render();
        if (cursor.value >= b.until) stop();
    }, TICK_MS);
}

function seek(ms: number): void {
    const b = body.value;
    if (!b) return;
    cursor.value = clamp(ms, b);
    render();
}

function onSlider(event: Event): void {
    seek(Number((event.target as HTMLInputElement).value));
}

function onTime(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    const ms = new Date(value).getTime();
    const b = body.value;
    if (!b || !Number.isFinite(ms) || ms < b.since || ms > b.until) {
        say(t('timeline.badTime'), true);
        return;
    }
    seek(ms);
}

function close(): void {
    timelineOpen.value = false;
}

onMounted(() => {
    setupLayers();
    void load(true);
});

onBeforeUnmount(() => {
    generation++;
    stop();
    teardownLayers();
});
</script>

<style scoped>
.map-timeline {
    position: absolute;
    left: 50%;
    bottom: 24px;
    transform: translateX(-50%);
    width: min(820px, calc(100% - 32px));
    z-index: 5;
    background-color: rgba(24, 28, 34, 0.94) !important;
}

.map-timeline-time {
    width: 13.5rem;
    color-scheme: dark;
}

.map-timeline-select {
    width: auto;
}
</style>
