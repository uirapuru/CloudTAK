<template>
    <aside class='d-flex flex-column'>
        <div class='d-flex align-items-center gap-2 p-2 border-bottom'>
            <RouterLink
                :to='{ name: "analysis-new" }'
                class='btn btn-primary btn-sm'
                data-testid='analysis-new'
            >
                <IconPlus
                    :size='18'
                    stroke='1.5'
                    class='me-1'
                />
                {{ t("videoAnalysis.new") }}
            </RouterLink>
            <RouterLink
                :to='{ name: "analysis-watchlist" }'
                class='btn btn-outline-secondary btn-sm'
            >
                {{ t("videoAnalysis.watchlist") }}
            </RouterLink>
            <TablerIconButton
                class='ms-auto'
                :title='t("taklab.common.refresh")'
                @click='reload'
            >
                <IconRefresh
                    :size='24'
                    stroke='1'
                />
            </TablerIconButton>
        </div>

        <TablerAlert
            v-if='error'
            :err='error'
        />
        <div
            v-if='notice'
            class='alert m-2 mb-0'
            :class='notice.level === "warning" ? "alert-warning" : "alert-info"'
            role='status'
            data-testid='video-analysis-notice'
            v-text='notice.text'
        />

        <TablerLoading v-if='loading' />
        <TablerNone
            v-else-if='!analyses.length'
            :label='t("videoAnalysis.none")'
            :create='false'
        />
        <nav
            v-else
            class='list-group list-group-flush'
            data-testid='analysis-list'
        >
            <RouterLink
                v-for='a in analyses'
                :key='a.id'
                :to='{ name: "analysis-view", params: { id: a.id } }'
                class='list-group-item list-group-item-action d-flex align-items-center gap-2'
                :class='{ active: a.id === currentId }'
            >
                <component
                    :is='a.source === "live" ? IconBroadcast : IconMovie'
                    :size='24'
                    stroke='1'
                    class='flex-shrink-0'
                />
                <div class='flex-grow-1 d-flex flex-column overflow-hidden'>
                    <span
                        class='fw-semibold text-truncate'
                        v-text='`#${a.id} ${analysisTemplateLabel(a, templates, locale)}`'
                    />
                    <span class='small text-truncate'>
                        {{ a.label }} · {{ a.source === "live" ? t("videoAnalysis.live") : t("videoAnalysis.recording") }}
                    </span>
                    <span class='text-muted small text-truncate'>
                        {{ when(a.created_at, locale) }} · {{ t("videoAnalysis.by", { name: a.created_by }) }}
                    </span>
                </div>
                <span
                    class='badge flex-shrink-0'
                    :class='stateBadge(a.state)'
                >
                    {{ t(`videoAnalysis.state.${a.state}`) }}<template v-if='progressDetail(a)'> · {{ progressDetail(a) }}</template>
                </span>
            </RouterLink>
        </nav>
    </aside>
</template>

<script setup lang='ts'>
/** taklab: list of the environment's analyses (state, template, source, who started it). */
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { IconBroadcast, IconMovie, IconPlus, IconRefresh } from '@tabler/icons-vue';
import { TablerAlert, TablerIconButton, TablerLoading, TablerNone } from '@tak-ps/vue-tabler';
import {
    POLL_MS,
    type Analysis,
    type AnalysisNotice,
    type AnalysisTemplate,
    analysisTemplateLabel,
    getTemplatesOrNone,
    isActive,
    listAnalyses,
    progressDetail,
    stateBadge,
    when,
} from '../../base/video-analysis.ts';

const { t, locale } = useI18n();
const route = useRoute();

const loading = ref(true);
const error = ref<Error | undefined>();
const analyses = ref<Analysis[]>([]);
const notice = ref<AnalysisNotice | null>(null);
const templates = ref<AnalysisTemplate[]>([]);

let timer: ReturnType<typeof setInterval> | undefined;

const currentId = computed(() => route.name === 'analysis-view' ? Number(route.params.id) : null);

function stopPolling(): void {
    if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
    }
}

async function reload(): Promise<void> {
    try {
        const body = await listAnalyses();
        analyses.value = body.analyses;
        notice.value = body.notice;
        error.value = undefined;
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }
    // The list refreshes only while something is queued or running, or the GPU notice is up.
    if (analyses.value.some(isActive) || notice.value !== null) {
        if (timer === undefined) timer = setInterval(reload, POLL_MS);
    } else {
        stopPolling();
    }
}

onMounted(async () => {
    void getTemplatesOrNone().then((list) => { templates.value = list; });
    await reload();
    loading.value = false;
});

// A new analysis opened from the wizard or the video wall shows up at once.
watch(currentId, (id) => {
    if (id !== null && !analyses.value.some((a) => a.id === id)) void reload();
});

onUnmounted(stopPolling);
</script>
