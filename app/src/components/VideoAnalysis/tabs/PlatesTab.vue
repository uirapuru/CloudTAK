<template>
    <section
        class='text-muted small'
        data-testid='analysis-plates'
    >
        <!-- The vision service has no per-analysis list of read plates yet (no API route);
             the plate cards and their "Alarmuj" button (Task 16) go here once it has one. -->
        {{ t("videoAnalysis.platesSoon") }}
    </section>
</template>

<script setup lang='ts'>
/** taklab: licence plates read in the analysis (placeholder until the service lists them). */
import { useI18n } from 'vue-i18n';
import type { Analysis } from '../../../base/video-analysis.ts';

defineProps<{
    analysis: Analysis;
    token: string | undefined;
}>();

const { t } = useI18n();
</script>
