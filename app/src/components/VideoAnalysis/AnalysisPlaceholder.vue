<template>
    <div class='d-flex align-items-center justify-content-center h-100 p-4'>
        <TablerNone
            :label='t("videoAnalysis.pick")'
            :create='false'
        />
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: right side of /analysis with nothing open yet ("pick an analysis").
 */
import { useI18n } from 'vue-i18n';
import { TablerNone } from '@tak-ps/vue-tabler';

const { t } = useI18n();
</script>
