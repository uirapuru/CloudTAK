<template>
    <div
        v-if='visible && capabilities'
        class='col-12 px-3 py-2'
        data-test='property-camera-stream'
    >
        <div
            v-if='!capabilities.streaming'
            class='small text-secondary mb-1'
            v-text='t("util.cameraControl.offAir")'
        />
        <CameraStreamButton
            :camera='uid'
            :streaming='capabilities.streaming'
        />
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: „Uruchom nadawanie” / „Zatrzymaj nadawanie” w widoku znacznika kamery
 * stacji (wtyczka ATAK z remote="1"), tylko dla camera_control albo administratora.
 */
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { std } from '../../../std.ts';
import CameraStreamButton from '../util/CameraStreamButton.vue';
import { cameraCapabilities, canStartStop, isCameraMarkerUid } from '../../../base/camera-control.ts';

const props = defineProps<{
    uid: string;
    metadata: unknown;
}>();

const { t } = useI18n();

const capabilities = computed(() => (isCameraMarkerUid(props.uid) ? cameraCapabilities(props.metadata) : null));

// null: uprawnienia jeszcze nie pobrane
const permissions = ref<string[] | null>(null);
let loading = false;

async function loadPermissions(): Promise<void> {
    if (permissions.value !== null || loading) return;
    loading = true;
    try {
        const access = await std('/api/ots/permissions/access') as { permissions?: string[] };
        permissions.value = Array.isArray(access.permissions) ? access.permissions : [];
    } catch (err) {
        console.warn('Camera stream: permissions unavailable', err);
        permissions.value = [];
    } finally {
        loading = false;
    }
}

// Uprawnienia pobieramy dopiero przy znaczniku kamery, która przyjmuje polecenia stream
watch(() => capabilities.value?.remote, (remote) => {
    if (remote) void loadPermissions();
}, { immediate: true });

const visible = computed(() => permissions.value !== null && canStartStop(capabilities.value, permissions.value));
</script>
