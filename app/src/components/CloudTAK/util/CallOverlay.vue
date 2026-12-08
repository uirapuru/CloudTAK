<template>
    <div
        v-if='rtc.phase !== "idle"'
        class='call-overlay card shadow'
    >
        <div class='card-body p-2'>
            <template v-if='rtc.phase === "ringing"'>
                <div class='fw-bold mb-2'>
                    {{ t('taklab.calls.incoming', { callsign: rtc.peerCallsign }) }}
                </div>
                <div class='d-flex gap-2'>
                    <button
                        class='btn btn-success flex-grow-1'
                        @click='rtc.accept()'
                    >
                        {{ t('taklab.calls.answer') }}
                    </button>
                    <button
                        class='btn btn-danger flex-grow-1'
                        @click='rtc.decline()'
                    >
                        {{ t('taklab.calls.decline') }}
                    </button>
                </div>
            </template>
            <template v-else>
                <div class='small mb-1'>
                    {{ title }}
                    <span
                        v-if='rtc.phase === "active"'
                        class='text-secondary'
                    >· {{ rtc.relayed ? t('taklab.calls.viaRelay') : t('taklab.calls.direct') }}</span>
                </div>
                <div class='video-box'>
                    <video
                        ref='remoteEl'
                        class='remote'
                        autoplay
                        playsinline
                    />
                    <video
                        ref='localEl'
                        class='local'
                        autoplay
                        playsinline
                        muted
                    />
                </div>
                <div class='d-flex gap-2 mt-2'>
                    <button
                        class='btn btn-sm flex-grow-1'
                        @click='rtc.setMic(!rtc.micOn)'
                    >
                        {{ rtc.micOn ? t('taklab.calls.muteMic') : t('taklab.calls.unmuteMic') }}
                    </button>
                    <button
                        class='btn btn-sm btn-danger flex-grow-1'
                        @click='rtc.hangup()'
                    >
                        {{ t('taklab.calls.hangup') }}
                    </button>
                </div>
            </template>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRtcStore } from '../../../stores/rtc.ts';

const { t } = useI18n();
const rtc = useRtcStore();
const remoteEl = ref<HTMLVideoElement | null>(null);
const localEl = ref<HTMLVideoElement | null>(null);

const title = computed(() => {
    if (rtc.phase === 'calling') return t('taklab.calls.calling', { callsign: rtc.peerCallsign });
    if (rtc.phase === 'connecting') return t('taklab.calls.connecting', { callsign: rtc.peerCallsign });
    return t('taklab.calls.active', { callsign: rtc.peerCallsign });
});

watch([() => rtc.remoteStream, remoteEl], () => {
    if (remoteEl.value) remoteEl.value.srcObject = rtc.remoteStream;
});

watch([() => rtc.localStream, localEl], () => {
    if (localEl.value) localEl.value.srcObject = rtc.localStream;
});

// Rozmowy działają, gdy karta jest otwarta, także bez otwartego menu „Rozmowy”
onMounted(() => {
    void rtc.start();
});
</script>

<style scoped>
.call-overlay {
    position: absolute;
    right: 12px;
    bottom: 60px;
    width: 340px;
    z-index: 20;
}

.video-box {
    position: relative;
    background: #000;
    aspect-ratio: 4 / 3;
}

.remote {
    width: 100%;
    height: 100%;
    object-fit: contain;
}

.local {
    position: absolute;
    right: 6px;
    bottom: 6px;
    width: 30%;
    border: 1px solid #fff;
}
</style>
