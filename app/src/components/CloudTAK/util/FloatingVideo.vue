<template>
    <FloatingPane
        :uid='uid'
        :padded='false'
        class='video-container'
        @close='emit("close")'
    >
        <template #header>
            <StatusDot
                v-if='metadata'
                :status='metadata.active ? "success" : "unknown"'
                :dark='true'
                :title='metadata.active ? t("util.floatingVideo.streaming") : t("util.common.unknown")'
                :size='24'
            />

            <VideoLeaseSourceType
                v-if='metadata && metadata.source_type'
                :source-type='metadata.source_type'
                :size='24'
            />

            <div
                class='mx-2'
                style='max-width: calc(100% - 100px);'
            >
                <div
                    class='text-sm text-truncate'
                    v-text='title || t("util.floatingVideo.title")'
                />
                <div
                    v-if='metadata && metadata.source_model'
                    class='subheader'
                    v-text='metadata.source_model'
                />
            </div>
        </template>

        <template #actions>
            <span
                v-if='metadata'
                class='watchers-info'
            >
                <IconUsersGroup
                    :size='24'
                    stroke='1'
                />
                <span v-text='metadata.watchers + 1' />
                <span
                    class='ms-1 watcher-text'
                    v-text='metadata.watchers + 1 > 1 ? t("util.floatingVideo.watchers") : t("util.floatingVideo.watcher")'
                />
            </span>

            <template v-if='!isNativePlatform()'>
                <TablerIconButton
                    v-if='!pushing'
                    :title='t("util.floatingVideo.push")'
                    @click='pushToWall'
                >
                    <IconCast
                        :size='24'
                        stroke='1'
                    />
                </TablerIconButton>
                <TablerLoading
                    v-else
                    :inline='true'
                    :desc='t("util.floatingVideo.pushing")'
                />
            </template>
        </template>

        <div class='h-100 w-100 d-flex flex-column'>
            <TablerAlert
                v-if='pushError'
                class='w-100 mb-0'
                :title='t("util.floatingVideo.wallError")'
                :compact='true'
                :err='pushError'
            />
            <VideoPlayer
                class='flex-grow-1'
                :url='video.config.url'
                :lease='video.config.lease'
                :live-path='video.config.livePath'
                :audio='audioOn'
                @metadata='metadata = $event'
            />
            <CameraControls
                v-if='cameraCaps'
                :camera='cameraId'
                :capabilities='cameraCaps'
                @audio='audioOn = $event'
            />
        </div>
    </FloatingPane>
</template>

<script setup lang='ts'>
import { useI18n } from 'vue-i18n';
/**
 * FloatingVideo - draggable, resizable pane wrapping the unified VideoPlayer
 * with stream metadata and push-to-Video-Wall support.
 */

import { ref, computed, watch, onMounted } from 'vue'
import { server, std } from '../../../std.ts';
import StatusDot from './../../util/StatusDot.vue';
import VideoLeaseSourceType from './VideoLeaseSourceType.vue';
import FloatingPane from './FloatingPane.vue';
import CameraControls from './CameraControls.vue';
import { useLiveVideoStore } from '../../../stores/live-video.ts';
import { cameraCapabilities, canControl, canStartStop } from '../../../base/camera-control.ts';
import type { CameraCapabilities } from '../../../base/camera-control.ts';
import VideoPlayer from '../../util/VideoPlayer.vue';
import type { VideoPlayerMetadata } from '../../util/VideoPlayer.vue';
import { notifyVideoWall } from '../../../lib/video-wall.ts';
import { isNativePlatform } from '../../../utils/capacitor.ts';
import { useFloatStore } from '../../../stores/float.ts';
import type { Pane, PaneVideoConfig } from '../../../stores/float.ts';
import {
    IconCast,
    IconUsersGroup,
} from '@tabler/icons-vue';
import {
    TablerAlert,
    TablerLoading,
    TablerIconButton,
} from '@tak-ps/vue-tabler';

const { t } = useI18n();

const floatStore = useFloatStore();

const props = defineProps({
    title: {
        type: String,
        default: ''
    },
    uid: {
        type: String,
        required: true
    }
});

const emit = defineEmits(['close']);

const video = ref(floatStore.panes.get(props.uid) as Pane<PaneVideoConfig>);

const metadata = ref<VideoPlayerMetadata | undefined>();

// taklab: sterowanie kamerą stacji (ruch albo zatrzymanie nadawania), tylko dla strumienia ze znacznikiem kamery i uprawnieniem
const liveVideo = useLiveVideoStore();
const cameraId = ref('');
const cameraCaps = ref<CameraCapabilities | undefined>();
const audioOn = ref(false);

onMounted(async () => {
    const livePath = video.value.config.livePath;
    if (!livePath) return;

    const camera = liveVideo.liveCameras.get(livePath);
    const caps = camera ? cameraCapabilities(camera.metadata) : null;
    if (!camera || !caps) return;

    let permissions: string[] = [];
    try {
        const access = await std('/api/ots/permissions/access') as { permissions?: string[] };
        permissions = Array.isArray(access.permissions) ? access.permissions : [];
    } catch (err) {
        console.warn('Camera control: permissions unavailable', err);
    }

    if (!canControl(caps, permissions) && !canStartStop(caps, permissions)) return;

    cameraId.value = camera.id;
    audioOn.value = caps.audioOn;
    cameraCaps.value = caps;
});

// Nowy stan znacznika (dźwięk, rozdzielczość) trafia do przycisków
watch(() => {
    const livePath = video.value.config.livePath;
    return livePath ? liveVideo.liveCameras.get(livePath)?.metadata : undefined;
}, (metadata) => {
    if (!cameraCaps.value || metadata === undefined) return;
    const caps = cameraCapabilities(metadata);
    if (caps) cameraCaps.value = caps;
});

const pushing = ref(false);
const pushError = ref<Error | undefined>();

const title = computed(() => {
    if (metadata.value) {
        return metadata.value.name;
    } else {
        return video.value.name || props.title;
    }
});

/**
 * Save the stream to the user's Video Wall & focus the wall - opening
 * a new tab if no wall is currently open
 */
async function pushToWall(): Promise<void> {
    if (pushing.value) return;

    pushing.value = true;
    pushError.value = undefined;

    try {
        const { error } = await server.POST('/api/profile/video', {
            body: video.value.config.lease !== undefined ? {
                lease: video.value.config.lease,
                name: title.value
            } : {
                url: video.value.config.url,
                name: title.value
            }
        });

        if (error) throw new Error(error.message);

        await notifyVideoWall();

        emit('close');
    } catch (err) {
        pushError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
        pushing.value = false;
    }
}
</script>

<style>
.video-container {
    container-type: inline-size;
}

@container (max-width: 500px) {
    .watchers-info .watcher-text {
        display: none;
    }
}

@container (max-width: 450px) {
    .watchers-info {
        display: none !important;
    }
}
</style>
