<template>
    <div class='camera-stream d-flex flex-column gap-1'>
        <button
            v-if='streaming || allowStart'
            type='button'
            class='btn btn-sm'
            :class='streaming ? "btn-outline-danger" : "btn-outline-success"'
            data-test='camera-stream'
            :disabled='pending !== null'
            @click='toggle'
        >
            <span
                v-if='pending !== null'
                class='spinner-border spinner-border-sm me-1'
                role='status'
            />
            <IconPlayerStop
                v-else-if='streaming'
                :size='16'
                stroke='1'
                class='me-1'
            />
            <IconPlayerPlay
                v-else
                :size='16'
                stroke='1'
                class='me-1'
            />
            {{ label }}
        </button>

        <div
            v-if='done'
            class='small text-secondary'
            data-test='camera-stream-done'
            v-text='done'
        />

        <TablerAlert
            v-if='refusal'
            class='w-100 mb-0'
            :title='t("util.cameraControl.refused")'
            :compact='true'
            :err='refusal'
        />
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: uruchomienie i zatrzymanie nadawania kamery stacji (wtyczka ATAK, action="stream").
 * Uruchomienie może trwać do 20 s: wtyczka odpowiada „ok” dopiero, gdy nadawanie ruszy.
 */
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons-vue';
import { TablerAlert } from '@tak-ps/vue-tabler';
import { useMapStore } from '../../../stores/map.ts';
import { WorkerMessageType } from '../../../utils/events.ts';
import type { WorkerMessage } from '../../../utils/events.ts';
import {
    STREAM_RESULT_TIMEOUT_MS,
    newCommandId,
    sendCameraCommand,
} from '../../../base/camera-control.ts';

const DONE_VISIBLE_MS = 5000;

const props = withDefaults(defineProps<{
    /** uid znacznika kamery */
    camera: string;
    /** czy kamera teraz nadaje (atrybut streaming znacznika) */
    streaming: boolean;
    /** false: tylko „Zatrzymaj nadawanie” (odtwarzacz) */
    allowStart?: boolean;
}>(), { allowStart: true });

const { t } = useI18n();
const mapStore = useMapStore();

const pending = ref<'start' | 'stop' | null>(null);
const refusal = ref<Error | undefined>();
const done = ref('');

// Wyniki może podrobić każdy klient TAK - reagujemy tylko na id wysłane z tego przycisku
let pendingId: string | null = null;
let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
let doneTimer: ReturnType<typeof setTimeout> | undefined;

const label = computed(() => {
    if (pending.value === 'start') return t('util.cameraControl.streamStarting');
    if (pending.value === 'stop') return t('util.cameraControl.streamStopping');
    return props.streaming ? t('util.cameraControl.streamStop') : t('util.cameraControl.streamStart');
});

function finish(): void {
    pending.value = null;
    pendingId = null;
    if (timeoutTimer) clearTimeout(timeoutTimer);
    timeoutTimer = undefined;
}

function refuse(reason: string): void {
    finish();
    refusal.value = new Error(reason);
}

function toggle(): void {
    if (pending.value !== null) return;
    const on = !props.streaming;
    const id = newCommandId();

    refusal.value = undefined;
    done.value = '';
    pending.value = on ? 'start' : 'stop';
    pendingId = id;
    timeoutTimer = setTimeout(() => {
        if (pendingId === id) refuse(t('util.cameraControl.streamNoAnswer'));
    }, STREAM_RESULT_TIMEOUT_MS);

    const failed = () => {
        if (pendingId === id) refuse(t('util.cameraControl.streamNotSent'));
    };
    sendCameraCommand(mapStore.worker, props.camera, { id, action: 'stream', on }).then(sent => {
        if (!sent) failed();
    }).catch(err => {
        console.error('Camera stream command failed:', err);
        failed();
    });
}

// Nowy stan znacznika zmienia przycisk; komunikat o wyniku jest już zbędny
watch(() => props.streaming, () => {
    done.value = '';
});

const channel = new BroadcastChannel('cloudtak');

channel.onmessage = (event: MessageEvent<WorkerMessage>) => {
    const msg = event.data;
    if (!msg || msg.type !== WorkerMessageType.Camera_Result) return;

    const result = msg.body;
    if (!pendingId || result.id !== pendingId) return;

    if (result.result === 'refused') {
        refuse(result.reason);
        return;
    }

    const started = pending.value === 'start';
    finish();
    done.value = started ? t('util.cameraControl.streamStarted') : t('util.cameraControl.streamStopped');
    if (doneTimer) clearTimeout(doneTimer);
    doneTimer = setTimeout(() => {
        done.value = '';
    }, DONE_VISIBLE_MS);
};

onBeforeUnmount(() => {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    if (doneTimer) clearTimeout(doneTimer);
    channel.close();
});
</script>
