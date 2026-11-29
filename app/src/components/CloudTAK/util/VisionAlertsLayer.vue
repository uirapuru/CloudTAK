<template>
    <span class='d-none' />
</template>

<script setup lang='ts'>
/**
 * taklab: video analysis alerts on the map - polls the environment's alerts while the map is
 * shown and raises each new one as an in-app notification (with a toast) that opens the analysis.
 */
import { onMounted, onUnmounted } from 'vue';
import { useI18n } from 'vue-i18n';
import TAKNotification, { NotificationType } from '../../../base/notification.ts';
import { startVisionAlerts, alertText, alertUrl } from '../../../base/vision-alerts.ts';

const { t } = useI18n();

let stop: (() => void) | undefined;

onMounted(() => {
    stop = startVisionAlerts((alert) => {
        const text = alertText(alert, t);
        TAKNotification.create(NotificationType.Video, text.title, text.body, alertUrl(alert), true)
            .catch((err: unknown) => console.error('Failed to save the vision alert notification', err));
    });
});

onUnmounted(() => {
    stop?.();
    stop = undefined;
});
</script>
