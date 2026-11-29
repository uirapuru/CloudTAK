<template>
    <div>
        <div class='d-flex align-items-center gap-2 mb-1'>
            <strong v-text='sideLabel(run)' />
            <span
                class='badge'
                :class='run.state === "done" ? "bg-green-lt" : run.state === "running" ? "bg-blue-lt" : "bg-secondary-lt"'
                v-text='t(`visionLab.states.${run.state}`)'
            />
        </div>
        <div
            v-if='run.error'
            class='text-danger small mb-1'
            v-text='run.error'
        />
        <table
            v-if='hasNumbers'
            class='table table-sm mb-0'
        >
            <tbody>
                <tr
                    v-for='(n, cls) in m.classes ?? {}'
                    :key='cls'
                >
                    <td v-text='cls' />
                    <td
                        class='text-end'
                        v-text='n'
                    />
                </tr>
                <tr class='text-secondary small'>
                    <td colspan='2'>
                        {{ m.count_kind === 'detections' ? t('visionLab.metrics.detections') : t('visionLab.metrics.tracks') }}
                    </td>
                </tr>
                <tr>
                    <td>
                        {{ t('visionLab.metrics.msPerFrame') }}
                        <span
                            v-if='m.engine_ms_kind === "roundtrip"'
                            class='text-warning small'
                        >({{ t('visionLab.metrics.roundtrip') }})</span>
                    </td>
                    <td
                        class='text-end'
                        v-text='`${num(m.engine_ms_p50)} / ${num(m.engine_ms_p95)}`'
                    />
                </tr>
                <tr>
                    <td>
                        {{ t('visionLab.metrics.gpu') }}
                        <span
                            v-if='m.shared_gpu'
                            class='text-warning small'
                        >({{ t('visionLab.metrics.sharedGpu') }})</span>
                    </td>
                    <td
                        class='text-end'
                        v-text='`${pct(m.gpu_util_avg)} / ${pct(m.gpu_util_max)}`'
                    />
                </tr>
                <tr>
                    <td v-text='t("visionLab.metrics.frames")' />
                    <td
                        class='text-end'
                        v-text='m.frames ?? "–"'
                    />
                </tr>
                <tr>
                    <td v-text='t("visionLab.metrics.cost")' />
                    <td
                        class='text-end'
                        v-text='m.cost_usd === undefined ? "–" : `${m.cost_usd.toFixed(2)} USD`'
                    />
                </tr>
            </tbody>
        </table>
    </div>
</template>

<script setup lang='ts'>
/** taklab: the numbers of one vision lab run (classes, ms per frame, GPU, cost) or its state. */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { sideLabel, type LabRun } from '../../base/vision-lab.ts';

const props = defineProps<{ run: Pick<LabRun, 'engine' | 'template' | 'state' | 'error' | 'metrics'> }>();
const { t } = useI18n();

const m = computed(() => props.run.metrics ?? {});
const hasNumbers = computed(() => typeof m.value.frames === 'number');

function num(value: number | null | undefined): string {
    return typeof value === 'number' ? String(Math.round(value * 10) / 10) : '–';
}

function pct(value: number | null | undefined): string {
    return typeof value === 'number' ? `${Math.round(value)}%` : '–';
}
</script>
