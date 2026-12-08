<template>
    <MenuTemplate :name='t("taklab.calls.title")'>
        <template #buttons>
            <TablerIconButton
                :title='t("taklab.common.refresh")'
                @click='refresh'
            >
                <IconRefresh
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>
        </template>
        <template #default>
            <div class='px-3 py-2'>
                <TablerAlert
                    v-if='rtc.started && !rtc.leader'
                    :title='t("taklab.calls.otherTab")'
                />
                <TablerAlert
                    v-if='rtc.endMessage && rtc.phase === "idle"'
                    :title='rtc.endMessage'
                />
                <div class='text-secondary small mb-2'>
                    {{ t('taklab.calls.counter', { direct: rtc.counts.direct, relay: rtc.counts.relay }) }}
                </div>

                <label class='subheader'>{{ t('taklab.calls.available') }}</label>
                <TablerNone
                    v-if='!rtc.contacts.length'
                    :label='t("taklab.calls.noneAvailable")'
                    :create='false'
                    :compact='true'
                />
                <div
                    v-for='c of rtc.contacts'
                    :key='c.uid'
                    class='d-flex align-items-center py-1'
                >
                    <span class='flex-grow-1 text-truncate'>{{ c.callsign }}</span>
                    <button
                        class='btn btn-sm btn-primary'
                        :disabled='rtc.phase !== "idle" || !rtc.leader'
                        @click='rtc.dial(c)'
                    >
                        <IconVideo
                            :size='18'
                            stroke='1'
                            class='me-1'
                        />{{ t('taklab.calls.call') }}
                    </button>
                </div>

                <label class='subheader mt-3'>{{ t('taklab.calls.groups') }}</label>
                <div
                    v-if='active'
                    class='card card-sm my-2'
                >
                    <div class='card-body'>
                        <div class='fw-bold'>
                            {{ active.name }}
                        </div>
                        <div class='small text-secondary'>
                            {{ rtc.talking ? t('taklab.calls.talkingNow') : rtc.talker ? t('taklab.calls.talker', { callsign: rtc.talker }) : '' }}
                        </div>
                        <TablerAlert
                            v-if='rtc.groupStale'
                            :title='t("taklab.calls.stale")'
                        />
                        <TablerAlert
                            v-if='rtc.groupNotice'
                            :title='rtc.groupNotice'
                        />
                        <button
                            class='btn w-100 my-2 ptt'
                            :class='rtc.talking ? "btn-danger" : "btn-outline-primary"'
                            @pointerdown.prevent='rtc.pttDown()'
                            @pointerup.prevent='rtc.pttUp()'
                            @pointerleave='rtc.pttUp()'
                            @pointercancel='rtc.pttUp()'
                        >
                            <IconMicrophone
                                :size='24'
                                stroke='1'
                                class='me-1'
                            />{{ t('taklab.calls.ptt') }}
                        </button>
                        <button
                            class='btn btn-sm w-100'
                            @click='rtc.deactivateGroup()'
                        >
                            {{ t('taklab.calls.deactivate') }}
                        </button>
                    </div>
                </div>

                <div class='d-flex gap-2 my-2'>
                    <TablerInput
                        v-model='newName'
                        class='flex-grow-1'
                        :placeholder='t("taklab.calls.groupName")'
                    />
                    <button
                        class='btn btn-sm'
                        :disabled='!rtc.leader'
                        @click='create'
                    >
                        {{ t('taklab.calls.newGroup') }}
                    </button>
                </div>
                <TablerNone
                    v-if='!rtc.groups.length'
                    :label='t("taklab.calls.noGroups")'
                    :create='false'
                    :compact='true'
                />
                <div
                    v-for='g of rtc.groups'
                    :key='g.id'
                    class='card card-sm my-2'
                >
                    <div class='card-body'>
                        <div class='fw-bold'>
                            {{ g.id === rtc.activeGroupId ? '● ' : '' }}{{ g.name }}
                            <span
                                v-if='rtc.isFounder(g)'
                                class='text-secondary small'
                            >({{ t('taklab.calls.yours') }})</span>
                        </div>
                        <div
                            v-for='m of g.members'
                            :key='m.uid'
                            class='d-flex align-items-center small'
                        >
                            <span class='flex-grow-1 text-truncate'>{{ m.callsign }} · {{ status(g, m.uid) }}</span>
                            <button
                                v-if='rtc.isFounder(g) && m.uid !== rtc.selfUid'
                                class='btn btn-sm btn-ghost-danger'
                                @click='confirmThen(t("taklab.calls.confirmRemove", { callsign: m.callsign, group: g.name }), () => rtc.removeMember(g.id, m.uid))'
                            >
                                {{ t('taklab.calls.remove') }}
                            </button>
                        </div>
                        <div class='d-flex flex-wrap gap-1 mt-2'>
                            <button
                                v-if='g.id !== rtc.activeGroupId'
                                class='btn btn-sm btn-primary'
                                :disabled='!rtc.leader'
                                @click='rtc.activateGroup(g.id)'
                            >
                                {{ t('taklab.calls.activate') }}
                            </button>
                            <template v-if='rtc.isFounder(g)'>
                                <select
                                    v-if='g.members.length < 8 && candidates(g).length'
                                    class='form-select form-select-sm w-auto'
                                    @change='add(g, $event)'
                                >
                                    <option value=''>
                                        {{ t('taklab.calls.addMember') }}
                                    </option>
                                    <option
                                        v-for='c of candidates(g)'
                                        :key='c.uid'
                                        :value='c.uid'
                                    >
                                        {{ c.callsign }}
                                    </option>
                                </select>
                                <button
                                    class='btn btn-sm btn-ghost-danger'
                                    @click='confirmThen(t("taklab.calls.confirmDelete", { group: g.name }), () => rtc.deleteGroup(g.id))'
                                >
                                    {{ t('taklab.calls.deleteGroup') }}
                                </button>
                            </template>
                            <button
                                v-else
                                class='btn btn-sm btn-ghost-danger'
                                @click='confirmThen(t("taklab.calls.confirmLeave", { group: g.name }), () => rtc.leaveGroup(g.id))'
                            >
                                {{ t('taklab.calls.leave') }}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </template>
    </MenuTemplate>
</template>

<script setup lang='ts'>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { IconMicrophone, IconRefresh, IconVideo } from '@tabler/icons-vue';
import { TablerAlert, TablerIconButton, TablerInput, TablerNone } from '@tak-ps/vue-tabler';
import MenuTemplate from '../util/MenuTemplate.vue';
import { useRtcStore } from '../../../stores/rtc.ts';
import type { PrivateGroup } from '../../../base/rtc/groups.ts';

const { t } = useI18n();
const rtc = useRtcStore();
const newName = ref('');
let timer: ReturnType<typeof setInterval> | undefined;

const active = computed(() => rtc.groups.find((g) => g.id === rtc.activeGroupId) || null);

function refresh(): void {
    void rtc.refreshContacts();
}

function status(g: PrivateGroup, uid: string): string {
    if (uid === rtc.selfUid) return t('taklab.calls.you');
    if (g.id === rtc.activeGroupId && rtc.connectedPeers.includes(uid)) return t('taklab.calls.connected');
    if (rtc.contacts.some((c) => c.uid === uid)) return t('taklab.calls.reachable');
    return t('taklab.calls.unreachable');
}

function candidates(g: PrivateGroup) {
    return rtc.contacts.filter((c) => !g.members.some((m) => m.uid === c.uid));
}

function add(g: PrivateGroup, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const c = rtc.contacts.find((x) => x.uid === select.value);
    select.value = '';
    if (c) rtc.addMember(g.id, { uid: c.uid, callsign: c.callsign });
}

function create(): void {
    rtc.createGroup(newName.value);
    newName.value = '';
}

function confirmThen(question: string, yes: () => void): void {
    if (window.confirm(question)) yes();
}

onMounted(async () => {
    await rtc.start();
    refresh();
    timer = setInterval(refresh, 5000);
});

onUnmounted(() => {
    if (timer) clearInterval(timer);
});
</script>

<style scoped>
.ptt {
    min-height: 64px;
    touch-action: none;
    user-select: none;
}
</style>
