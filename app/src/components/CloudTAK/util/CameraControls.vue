<template>
    <div class='camera-controls d-flex flex-wrap align-items-center gap-2 p-2'>
        <TablerAlert
            v-if='refusal'
            class='w-100 mb-0'
            :title='t("util.cameraControl.refused")'
            :compact='true'
            :err='refusal'
        />

        <div
            v-if='capabilities.pan || capabilities.tilt'
            class='camera-arrows'
        >
            <button
                v-if='capabilities.tilt'
                type='button'
                class='btn btn-icon'
                data-test='camera-up'
                :title='t("util.cameraControl.up")'
                :aria-label='t("util.cameraControl.up")'
                v-on='holdEvents("up")'
            >
                <IconArrowUp
                    :size='24'
                    stroke='1'
                />
            </button>
            <button
                v-if='capabilities.tilt'
                type='button'
                class='btn btn-icon'
                data-test='camera-down'
                :title='t("util.cameraControl.down")'
                :aria-label='t("util.cameraControl.down")'
                v-on='holdEvents("down")'
            >
                <IconArrowDown
                    :size='24'
                    stroke='1'
                />
            </button>
            <button
                v-if='capabilities.pan'
                type='button'
                class='btn btn-icon'
                data-test='camera-left'
                :title='t("util.cameraControl.left")'
                :aria-label='t("util.cameraControl.left")'
                v-on='holdEvents("left")'
            >
                <IconArrowLeft
                    :size='24'
                    stroke='1'
                />
            </button>
            <button
                v-if='capabilities.pan'
                type='button'
                class='btn btn-icon'
                data-test='camera-right'
                :title='t("util.cameraControl.right")'
                :aria-label='t("util.cameraControl.right")'
                v-on='holdEvents("right")'
            >
                <IconArrowRight
                    :size='24'
                    stroke='1'
                />
            </button>
        </div>

        <div
            v-if='capabilities.zoom'
            class='d-flex gap-1'
        >
            <button
                type='button'
                class='btn btn-icon'
                data-test='camera-zoom-in'
                :title='t("util.cameraControl.zoomIn")'
                :aria-label='t("util.cameraControl.zoomIn")'
                v-on='holdEvents("zoomIn")'
            >
                <IconZoomIn
                    :size='24'
                    stroke='1'
                />
            </button>
            <button
                type='button'
                class='btn btn-icon'
                data-test='camera-zoom-out'
                :title='t("util.cameraControl.zoomOut")'
                :aria-label='t("util.cameraControl.zoomOut")'
                v-on='holdEvents("zoomOut")'
            >
                <IconZoomOut
                    :size='24'
                    stroke='1'
                />
            </button>
        </div>

        <select
            v-if='capabilities.resolutions.length >= 2'
            class='form-select form-select-sm w-auto'
            data-test='camera-resolution'
            :title='t("util.cameraControl.resolution")'
            :aria-label='t("util.cameraControl.resolution")'
            :value='resolution'
            @change='chooseResolution(($event.target as HTMLSelectElement).value)'
        >
            <option
                v-for='item in capabilities.resolutions'
                :key='item.name'
                :value='item.name'
                v-text='resolutionLabel(item.name)'
            />
        </select>

        <button
            v-if='capabilities.audio'
            type='button'
            class='btn btn-icon'
            data-test='camera-audio'
            :title='audioOn ? t("util.cameraControl.audioOff") : t("util.cameraControl.audioOn")'
            :aria-label='audioOn ? t("util.cameraControl.audioOff") : t("util.cameraControl.audioOn")'
            @click='toggleAudio'
        >
            <IconVolume
                v-if='audioOn'
                :size='24'
                stroke='1'
            />
            <IconVolumeOff
                v-else
                :size='24'
                stroke='1'
            />
        </button>

        <CameraStreamButton
            v-if='capabilities.remote && capabilities.streaming'
            :camera='camera'
            :streaming='true'
            :allow-start='false'
        />
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: przyciski sterowania kamerą stacji (wtyczka ATAK) w odtwarzaczu.
 * Kliknięcie to jeden krótki ruch, przytrzymanie powtarza ruchy i kończy się stop.
 */
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import {
    IconArrowUp,
    IconArrowDown,
    IconArrowLeft,
    IconArrowRight,
    IconZoomIn,
    IconZoomOut,
    IconVolume,
    IconVolumeOff,
} from '@tabler/icons-vue';
import { TablerAlert } from '@tak-ps/vue-tabler';
import CameraStreamButton from './CameraStreamButton.vue';
import { useMapStore } from '../../../stores/map.ts';
import { WorkerMessageType } from '../../../utils/events.ts';
import type { WorkerMessage } from '../../../utils/events.ts';
import {
    HoldRepeater,
    newCommandId,
    sendCameraCommand,
} from '../../../base/camera-control.ts';
import type { CameraCapabilities, CameraCommand } from '../../../base/camera-control.ts';

type Control = 'up' | 'down' | 'left' | 'right' | 'zoomIn' | 'zoomOut';

const REFUSAL_VISIBLE_MS = 5000;

const props = defineProps<{
    /** uid znacznika kamery */
    camera: string;
    capabilities: CameraCapabilities;
}>();

const emit = defineEmits<{
    audio: [on: boolean];
}>();

const { t } = useI18n();
const mapStore = useMapStore();

const resolution = ref<string | null>(props.capabilities.resolution);
const audioOn = ref(props.capabilities.audioOn);
const refusal = ref<Error | undefined>();
let refusalTimer: ReturnType<typeof setTimeout> | undefined;

// Wyniki może podrobić każdy klient TAK - reagujemy tylko na id wysłane z tego okna
const ownIds = new Set<string>();

// Przełącznik dźwięku i wybór rozdzielczości zmieniają się od razu; gdy telefon
// odmówi albo polecenie nie wyjdzie, wracają do poprzedniej wartości
type Undo = () => void;
const undos = new Map<string, Undo>();

function post(command: Omit<CameraCommand, 'id'>, undo?: Undo): void {
    const full: CameraCommand = { ...command, id: newCommandId() };
    ownIds.add(full.id);
    if (undo) undos.set(full.id, undo);

    const failed = () => {
        ownIds.delete(full.id);
        takeUndo(full.id)?.();
    };
    sendCameraCommand(mapStore.worker, props.camera, full).then((sent) => {
        if (!sent) failed();
    }).catch((err) => {
        console.error('Camera command failed:', err);
        failed();
    });
}

function takeUndo(id: string): Undo | undefined {
    const undo = undos.get(id);
    undos.delete(id);
    return undo;
}

function setAudio(on: boolean): void {
    if (audioOn.value === on) return;
    audioOn.value = on;
    emit('audio', on);
}

function moveCommand(control: Control, duration: number): Omit<CameraCommand, 'id'> {
    switch (control) {
        case 'up': return { action: 'move', tilt: 1, duration };
        case 'down': return { action: 'move', tilt: -1, duration };
        case 'left': return { action: 'move', pan: -1, duration };
        case 'right': return { action: 'move', pan: 1, duration };
        case 'zoomIn': return { action: 'zoom', zoom: 1, duration };
        default: return { action: 'zoom', zoom: -1, duration };
    }
}

const repeaters = new Map<Control, HoldRepeater>();

function repeater(control: Control): HoldRepeater {
    let found = repeaters.get(control);
    if (!found) {
        found = new HoldRepeater(
            (duration) => post(moveCommand(control, duration)),
            () => post({ action: 'stop' }),
        );
        repeaters.set(control, found);
    }
    return found;
}

function holdEvents(control: Control) {
    return {
        pointerdown: () => repeater(control).press(),
        pointerup: () => repeater(control).release(),
        pointerleave: () => repeater(control).cancel(),
        pointercancel: () => repeater(control).cancel(),
        lostpointercapture: () => repeater(control).cancel(),
    };
}

function cancelAll(): void {
    for (const item of repeaters.values()) item.cancel();
}

function onVisibility(): void {
    if (document.visibilityState === 'hidden') cancelAll();
}

function resolutionLabel(name: string): string {
    if (name === 'low') return t('util.cameraControl.low');
    if (name === 'high') return t('util.cameraControl.high');
    return name;
}

function chooseResolution(name: string): void {
    const previous = resolution.value;
    resolution.value = name;
    post({ action: 'resolution', name }, () => {
        // Późniejszy wybór operatora wygrywa z cofnięciem starszego polecenia
        if (resolution.value === name) resolution.value = previous;
    });
}

function toggleAudio(): void {
    const previous = audioOn.value;
    const next = !previous;
    setAudio(next);
    post({ action: 'audio', on: next }, () => {
        if (audioOn.value === next) setAudio(previous);
    });
}

// Znacznik kamery mówi, jak jest naprawdę; jego stan zastępuje lokalny
watch(() => props.capabilities.audioOn, (on) => setAudio(on));
watch(() => props.capabilities.resolution, (name) => {
    resolution.value = name;
});

const channel = new BroadcastChannel('cloudtak');

channel.onmessage = (event: MessageEvent<WorkerMessage>) => {
    const msg = event.data;
    if (!msg || msg.type !== WorkerMessageType.Camera_Result) return;

    const result = msg.body;
    if (!ownIds.has(result.id)) return;
    ownIds.delete(result.id);
    const undo = takeUndo(result.id);
    if (result.result !== 'refused') return;
    undo?.();

    refusal.value = new Error(result.reason);
    if (refusalTimer) clearTimeout(refusalTimer);
    refusalTimer = setTimeout(() => {
        refusal.value = undefined;
    }, REFUSAL_VISIBLE_MS);
};

onMounted(() => {
    window.addEventListener('blur', cancelAll);
    document.addEventListener('visibilitychange', onVisibility);
});

onBeforeUnmount(() => {
    window.removeEventListener('blur', cancelAll);
    document.removeEventListener('visibilitychange', onVisibility);
    for (const item of repeaters.values()) item.dispose();
    if (refusalTimer) clearTimeout(refusalTimer);
    channel.close();
});
</script>
