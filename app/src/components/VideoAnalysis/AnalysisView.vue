<template>
    <div class='p-3 d-flex flex-column gap-3'>
        <TablerLoading v-if='loading' />
        <TablerAlert
            v-if='error'
            :err='error'
        />
        <template v-if='analysis'>
            <div class='d-flex align-items-center flex-wrap gap-2'>
                <h2
                    class='m-0 me-2'
                    v-text='title'
                />
                <span
                    class='badge'
                    :class='stateBadge(analysis.state)'
                >
                    {{ t(`videoAnalysis.state.${analysis.state}`) }}<template v-if='progressDetail(analysis)'> · {{ progressDetail(analysis) }}</template>
                </span>
                <span
                    class='text-muted small'
                    v-text='t("videoAnalysis.by", { name: analysis.created_by })'
                />
                <button
                    v-if='isActive(analysis)'
                    type='button'
                    class='btn btn-sm btn-outline-danger ms-auto'
                    :disabled='stopping'
                    @click='stop'
                >
                    <IconPlayerStop
                        :size='18'
                        stroke='1.5'
                        class='me-1'
                    />
                    {{ t("videoAnalysis.stop") }}
                </button>
            </div>

            <div
                v-if='notice'
                class='alert mb-0'
                :class='notice.level === "warning" ? "alert-warning" : "alert-info"'
                role='status'
                data-testid='video-analysis-notice'
                v-text='notice.text'
            />
            <div
                v-if='analysis.state === "queued"'
                class='text-muted small'
                v-text='t("videoAnalysis.queuedHint")'
            />
            <div
                v-if='analysis.error'
                class='alert alert-danger mb-0'
                v-text='analysis.error'
            />

            <!-- Preview: the live player with the analysis boxes; a recording shows its progress -->
            <template v-if='analysis.source === "live"'>
                <div
                    v-if='isActive(analysis)'
                    class='analysis-preview rounded overflow-hidden'
                    data-testid='analysis-preview'
                >
                    <TablerLoading v-if='streamLoading' />
                    <VideoPlayer
                        v-else-if='streamUrl'
                        :url='streamUrl'
                        :live-path='analysis.label'
                    />
                    <div
                        v-else
                        class='d-flex align-items-center justify-content-center h-100 text-muted'
                        v-text='t("videoAnalysis.noStream")'
                    />
                </div>
                <div
                    v-else
                    class='text-muted small'
                    v-text='t("videoAnalysis.previewEnded")'
                />
            </template>
            <div
                v-else-if='analysis.state === "running" && analysis.percent !== null'
                class='progress'
                style='height: 6px;'
            >
                <div
                    class='progress-bar'
                    :style='{ width: `${Math.min(100, Math.max(0, analysis.percent))}%` }'
                />
            </div>

            <ul
                class='nav nav-tabs'
                role='tablist'
            >
                <li
                    v-for='key in tabs'
                    :key='key'
                    class='nav-item'
                    role='presentation'
                >
                    <button
                        type='button'
                        role='tab'
                        class='nav-link'
                        :class='{ active: key === tab }'
                        :aria-selected='key === tab'
                        :data-testid='`analysis-tab-${key}`'
                        @click='tab = key'
                        v-text='t(`videoAnalysis.tabs.${key}`)'
                    />
                </li>
            </ul>
            <component
                :is='TAB_COMPONENTS[tab]'
                v-if='tab'
                :key='`${analysis.id}-${tab}`'
                :analysis='analysis'
                :token='token'
            />
        </template>
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: one analysis on the /analysis screen: state, stop, the live preview with
 * boxes (VideoPlayer + LiveAnalysisOverlay) and result tabs chosen by its template.
 * Tabs reload whenever the analysis is refreshed (every POLL_MS while it runs).
 */
import { ref, computed, watch, onMounted, onUnmounted, defineAsyncComponent, type Component } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { IconPlayerStop } from '@tabler/icons-vue';
import { TablerAlert, TablerLoading } from '@tak-ps/vue-tabler';
import { getRuntimeToken } from '../../std.ts';
import {
    POLL_MS,
    type Analysis,
    type AnalysisNotice,
    type TabKey,
    type AnalysisTemplate,
    analysisTemplateLabel,
    getAnalysis,
    getTemplatesOrNone,
    isActive,
    liveStreamUrl,
    progressDetail,
    stateBadge,
    stopAnalysis,
    tabsFor,
} from '../../base/video-analysis.ts';
import FacesTab from './tabs/FacesTab.vue';
import PlatesTab from './tabs/PlatesTab.vue';
import ObjectsTab from './tabs/ObjectsTab.vue';
import CountTab from './tabs/CountTab.vue';
import MotionTab from './tabs/MotionTab.vue';
import AlertsTab from './tabs/AlertsTab.vue';

// The player pulls in video.js and hls.js: loaded only when a live preview is shown.
const VideoPlayer = defineAsyncComponent(() => import('../util/VideoPlayer.vue'));

const TAB_COMPONENTS: Record<TabKey, Component> = {
    faces: FacesTab,
    plates: PlatesTab,
    objects: ObjectsTab,
    count: CountTab,
    motion: MotionTab,
    alerts: AlertsTab,
};

const { t, locale } = useI18n();
const route = useRoute();

const id = computed(() => Number(route.params.id));
const loading = ref(true);
const error = ref<Error | undefined>();
const analysis = ref<Analysis | null>(null);
const notice = ref<AnalysisNotice | null>(null);
const stopping = ref(false);
const token = ref<string | undefined>();
/** Open tab; null until the analysis is loaded, then its first tab. */
const tab = ref<TabKey | null>(null);
const streamUrl = ref<string | null>(null);
const streamLoading = ref(false);

let timer: ReturnType<typeof setInterval> | undefined;
/** Bumped on every id change and unmount, so a late answer for another analysis is dropped. */
let run = 0;

const templates = ref<AnalysisTemplate[]>([]);

const tabs = computed(() => analysis.value ? tabsFor(analysis.value.template, analysis.value.params) : []);

const title = computed(() => {
    const a = analysis.value;
    if (!a) return t('videoAnalysis.title');
    const values = { id: a.id, template: analysisTemplateLabel(a, templates.value, locale.value), label: a.label };
    return a.source === 'live' ? t('videoAnalysis.headLive', values) : t('videoAnalysis.headRecording', values);
});

watch(tabs, (list) => {
    if (tab.value === null || !list.includes(tab.value)) tab.value = list[0] ?? null;
});

function asError(err: unknown): Error {
    return err instanceof Error ? err : new Error(String(err));
}

function stopPolling(): void {
    if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
    }
}

async function refresh(mine: number): Promise<void> {
    try {
        const { notice: n, ...rest } = await getAnalysis(id.value);
        if (mine !== run) return;
        analysis.value = rest;
        notice.value = n ?? null;
        error.value = undefined;
        if (!isActive(rest)) stopPolling();
    } catch (err) {
        if (mine === run) error.value = asError(err);
    }
}

async function loadStream(mine: number): Promise<void> {
    const a = analysis.value;
    if (!a || a.source !== 'live' || !isActive(a)) return;
    streamLoading.value = true;
    try {
        const url = await liveStreamUrl(a.label);
        if (mine === run) streamUrl.value = url;
    } catch {
        if (mine === run) streamUrl.value = null;
    } finally {
        if (mine === run) streamLoading.value = false;
    }
}

async function open(): Promise<void> {
    stopPolling();
    const mine = ++run;
    analysis.value = null;
    tab.value = null;
    notice.value = null;
    streamUrl.value = null;
    error.value = undefined;
    if (!Number.isInteger(id.value) || id.value < 0) {
        loading.value = false;
        return;
    }
    loading.value = true;
    await refresh(mine);
    if (mine !== run) return;
    loading.value = false;
    if (analysis.value && isActive(analysis.value)) {
        timer = setInterval(() => refresh(mine), POLL_MS);
    }
    await loadStream(mine);
}

async function stop(): Promise<void> {
    if (!analysis.value) return;
    stopping.value = true;
    try {
        analysis.value = await stopAnalysis(analysis.value.id);
        if (!isActive(analysis.value)) {
            notice.value = null;
            stopPolling();
        }
    } catch (err) {
        error.value = asError(err);
    } finally {
        stopping.value = false;
    }
}

onMounted(async () => {
    void getTemplatesOrNone().then((list) => { templates.value = list; });
    token.value = await getRuntimeToken();
    await open();
});

watch(id, open);

onUnmounted(() => {
    run++;
    stopPolling();
});
</script>

<style scoped>
.analysis-preview {
    height: min(56vh, 540px);
    background: #000;
}
</style>
