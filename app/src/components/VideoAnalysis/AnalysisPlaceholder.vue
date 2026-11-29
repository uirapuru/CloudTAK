<template>
    <div class='d-flex align-items-center justify-content-center h-100 p-4'>
        <TablerNone
            :label='label'
            :create='false'
        />
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: right side of /analysis with nothing open yet ("pick an analysis"), and the
 * stub of a screen still being built (the wizard and the watchlist, route meta "soon").
 */
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { TablerNone } from '@tak-ps/vue-tabler';

const { t } = useI18n();
const route = useRoute();

const label = computed(() => route.meta.soon ? t('videoAnalysis.soon') : t('videoAnalysis.pick'));
</script>
