<template>
    <div
        v-if='visible'
        class='snapshot'
    >
        <button
            type='button'
            class='btn btn-sm btn-dark snapshot-take'
            :disabled='busy'
            :title='t("visionLab.snapshot.take")'
            :aria-label='t("visionLab.snapshot.take")'
            data-testid='snapshot-take'
            @click='take'
        >
            <IconCamera
                :size='16'
                stroke='1.5'
            />
        </button>
        <div
            v-if='message'
            class='snapshot-message small'
            data-testid='snapshot-message'
        >
            <span v-text='message' />
            <a
                v-if='savedId !== null'
                class='ms-1'
                :href='`${LAB_PATH}/snapshots/${savedId}`'
                :target='LAB_WINDOW'
                data-testid='snapshot-link'
                v-text='t("visionLab.snapshot.open")'
            />
        </div>
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: "Frame snapshot" button of a video player. OTS administrators of an environment with
 * the vision lab only (the same check as the /lab menu entry); the snapshot goes to the lab gallery.
 */
import { onMounted, onBeforeUnmount, ref, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { IconCamera } from '@tabler/icons-vue';
import { labEnabled, LAB_PATH, LAB_WINDOW } from '../../../base/vision-lab.ts';
import { takeSnapshot, NoFrame, type SnapshotSource } from '../../../base/vision-snapshot.ts';

const MESSAGE_MS = 8000;

const props = defineProps<{
    video?: HTMLVideoElement | null;
    source: SnapshotSource | null;
}>();

const { t } = useI18n();
const enabled = ref(false);
const busy = ref(false);
const message = ref('');
const savedId = ref<number | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

const visible = computed(() => enabled.value && props.source !== null);

onMounted(async () => {
    enabled.value = await labEnabled();
});

onBeforeUnmount(() => clearTimeout(timer));

function show(text: string, id: number | null): void {
    message.value = text;
    savedId.value = id;
    clearTimeout(timer);
    timer = setTimeout(() => {
        message.value = '';
        savedId.value = null;
    }, MESSAGE_MS);
}

async function take(): Promise<void> {
    if (!props.video || !props.source || busy.value) return;
    busy.value = true;
    try {
        const out = await takeSnapshot(props.video, props.source);
        show(t('visionLab.snapshot.saved'), out.id);
    } catch (err) {
        show(err instanceof NoFrame ? t('visionLab.snapshot.noFrame') : t('visionLab.snapshot.failed'), null);
    } finally {
        busy.value = false;
    }
}
</script>

<style scoped>
.snapshot {
    position: absolute;
    top: 8px;
    right: 8px;
    flex-direction: row-reverse;
    z-index: 6;
    display: flex;
    align-items: center;
    gap: 6px;
}

.snapshot-message {
    background: rgba(0, 0, 0, 0.7);
    color: #fff;
    padding: 2px 8px;
    border-radius: 4px;
}

.snapshot-message a {
    color: #9ecbff;
}
</style>
