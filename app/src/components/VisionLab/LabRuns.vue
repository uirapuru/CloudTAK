<template>
    <div class='p-3'>
        <div
            v-if='notice'
            class='alert m-0 mb-2'
            :class='notice.level === "warning" ? "alert-warning" : "alert-info"'
            data-testid='lab-notice'
            v-text='notice.text'
        />
        <div
            v-if='error'
            class='alert alert-danger'
            v-text='error'
        />
        <div class='d-flex align-items-center mb-2'>
            <h3
                class='m-0 flex-grow-1'
                v-text='t("visionLab.runs")'
            />
            <button
                type='button'
                class='btn btn-outline-primary btn-sm'
                :disabled='selected.length !== 2'
                data-testid='lab-compare'
                @click='compare'
                v-text='t("visionLab.compare")'
            />
        </div>
        <div
            v-if='!runs.length'
            class='text-secondary'
            v-text='t("visionLab.noRuns")'
        />
        <table
            v-else
            class='table table-sm table-hover'
        >
            <tbody>
                <tr
                    v-for='r in runs'
                    :key='r.id'
                >
                    <td>
                        <input
                            v-model='selected'
                            type='checkbox'
                            class='form-check-input'
                            :value='r.id'
                            :data-testid='`lab-select-${r.id}`'
                        >
                    </td>
                    <td>
                        <RouterLink :to='labPath(r.id)'>
                            #{{ r.id }}<span v-if='r.side'> ({{ r.side }})</span>
                        </RouterLink>
                    </td>
                    <td v-text='r.source.label || r.source.path || r.source.recording_id' />
                    <td v-text='sideLabel(r)' />
                    <td v-text='t(`visionLab.states.${r.state}`)' />
                    <td
                        class='text-secondary small'
                        v-text='r.created_at'
                    />
                </tr>
            </tbody>
        </table>
    </div>
</template>

<script setup lang='ts'>
/** taklab: vision lab runs, newest first; two selected runs open the comparison. */
import { onMounted, onUnmounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { isActive, labPath, listRuns, sideLabel, type LabNotice, type LabRun } from '../../base/vision-lab.ts';

const REFRESH_MS = 5000;

const { t } = useI18n();
const router = useRouter();
const runs = ref<LabRun[]>([]);
const notice = ref<LabNotice>(null);
const selected = ref<number[]>([]);
const error = ref<string | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

async function load(): Promise<void> {
    try {
        const body = await listRuns();
        runs.value = body.runs;
        notice.value = body.notice;
        error.value = null;
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    }
    if (runs.value.some(isActive)) timer = setTimeout(load, REFRESH_MS);
}

async function compare(): Promise<void> {
    const [a, b] = selected.value;
    await router.push({ path: '/lab/compare', query: { a: String(a), b: String(b) } });
}

onMounted(load);
onUnmounted(() => clearTimeout(timer));
</script>
