<template>
    <div class='h-full w-full cloudtak-page d-flex flex-column analysis-app'>
        <NavHeader :title='t("videoAnalysis.title")' />

        <div
            v-if='access === undefined'
            class='d-flex align-items-center justify-content-center flex-grow-1'
        >
            <TablerLoading />
        </div>
        <div
            v-else-if='access !== "ok"'
            class='d-flex align-items-center justify-content-center flex-grow-1'
        >
            <TablerNone
                :label='access === "disabled" ? t("videoAnalysis.disabled") : t("videoAnalysis.adminOnly")'
                :create='false'
            />
        </div>
        <div
            v-else
            class='d-flex flex-grow-1 overflow-hidden analysis-layout'
        >
            <AnalysisList class='analysis-sidebar border-end' />
            <main class='flex-grow-1 overflow-auto'>
                <RouterView />
            </main>
        </div>
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: the video analysis screen (/analysis, its own browser tab): the list
 * of analyses on the left, the open analysis (or the wizard, the watchlist) on
 * the right. For the OTS administrator of an environment with video analysis,
 * the same gate as the map menu (videoAnalysisEnabled); OTS decides.
 */
import { ref, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { TablerLoading, TablerNone } from '@tak-ps/vue-tabler';
import NavHeader from '../util/NavHeader.vue';
import AnalysisList from './AnalysisList.vue';
import { listAnalyses, videoAnalysisEnabled } from '../../base/video-analysis.ts';

const { t } = useI18n();

const access = ref<'ok' | 'admin-only' | 'disabled' | undefined>();

/** Why the status said no: the list answers 404 when the environment has no video analysis. */
async function denial(): Promise<'admin-only' | 'disabled'> {
    try {
        await listAnalyses();
    } catch (err) {
        const status = (err as { body?: { status?: unknown } } | null)?.body?.status;
        if (status === 404) return 'disabled';
    }
    return 'admin-only';
}

onMounted(async () => {
    access.value = await videoAnalysisEnabled() ? 'ok' : await denial();
});
</script>

<style scoped>
.analysis-sidebar {
    width: 340px;
    flex-shrink: 0;
    overflow-y: auto;
}

@media (max-width: 768px) {
    .analysis-layout {
        flex-direction: column;
        overflow: auto !important;
    }

    .analysis-sidebar {
        width: 100%;
        max-height: 40vh;
        border-right: 0 !important;
    }
}
</style>
