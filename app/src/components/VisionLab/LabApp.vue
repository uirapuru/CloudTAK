<template>
    <div class='h-full w-full cloudtak-page d-flex flex-column'>
        <NavHeader :title='t("visionLab.title")' />
        <div
            v-if='access === undefined'
            class='d-flex align-items-center justify-content-center flex-grow-1'
        >
            <TablerLoading />
        </div>
        <div
            v-else-if='!access'
            class='d-flex align-items-center justify-content-center flex-grow-1'
        >
            <TablerNone
                :label='t("visionLab.disabled")'
                :create='false'
            />
        </div>
        <template v-else>
            <nav class='d-flex gap-3 px-3 py-2 border-bottom'>
                <RouterLink to='/lab'>
                    {{ t("visionLab.runs") }}
                </RouterLink>
                <RouterLink to='/lab/new'>
                    {{ t("visionLab.newRun") }}
                </RouterLink>
                <RouterLink to='/lab/templates'>
                    {{ t("visionLab.templates") }}
                </RouterLink>
                <RouterLink to='/lab/snapshots'>
                    {{ t("visionLab.snapshots.tab") }}
                </RouterLink>
            </nav>
            <main class='flex-grow-1 overflow-auto'>
                <RouterView />
            </main>
        </template>
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: the vision lab page (/lab, its own browser tab), kept apart from /analysis:
 * runs, the run wizard and Workflow templates. Gate: GET /api/vision/status says lab.
 */
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { TablerLoading, TablerNone } from '@tak-ps/vue-tabler';
import NavHeader from '../util/NavHeader.vue';
import { labEnabled } from '../../base/vision-lab.ts';

const { t } = useI18n();
const access = ref<boolean | undefined>();

onMounted(async () => {
    access.value = await labEnabled();
});
</script>
