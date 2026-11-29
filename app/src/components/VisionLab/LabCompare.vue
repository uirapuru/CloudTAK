<template>
    <div class='p-3'>
        <h3 v-text='t("visionLab.compare")' />
        <div
            v-if='error'
            class='alert alert-danger'
            data-testid='lab-compare-error'
            v-text='error'
        />
        <template v-else-if='data'>
            <div class='row'>
                <div class='col'>
                    <h4>#{{ data.a.id }}</h4>
                    <LabMetrics :run='asRun(data.a)' />
                </div>
                <div class='col'>
                    <h4>#{{ data.b.id }}</h4>
                    <LabMetrics :run='asRun(data.b)' />
                </div>
            </div>
            <table class='table table-sm mt-3'>
                <thead>
                    <tr>
                        <th v-text='t("visionLab.metrics.class")' />
                        <th class='text-end'>
                            #{{ data.a.id }}
                        </th>
                        <th class='text-end'>
                            #{{ data.b.id }}
                        </th>
                        <th class='text-end'>
                            Δ
                        </th>
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for='(c, cls) in data.classes'
                        :key='cls'
                        data-testid='lab-diff-row'
                    >
                        <td v-text='cls' />
                        <td
                            class='text-end'
                            v-text='c.a'
                        />
                        <td
                            class='text-end'
                            v-text='c.b'
                        />
                        <td
                            class='text-end'
                            v-text='diff(c.b - c.a)'
                        />
                    </tr>
                </tbody>
            </table>
        </template>
    </div>
</template>

<script setup lang='ts'>
/** taklab: two saved vision lab runs of the same source side by side, with the difference per class. */
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import LabMetrics from './LabMetrics.vue';
import { compare, type LabCompareSide, type LabRun } from '../../base/vision-lab.ts';

const { t } = useI18n();
const route = useRoute();
const data = ref<Awaited<ReturnType<typeof compare>> | null>(null);
const error = ref<string | null>(null);

function asRun(s: LabCompareSide): Pick<LabRun, 'engine' | 'template' | 'state' | 'error' | 'metrics'> {
    return { engine: s.engine as LabRun['engine'], template: { name: s.template_name ?? undefined }, state: s.state,
        error: s.error, metrics: s.metrics };
}

function diff(n: number): string {
    return n > 0 ? `+${n}` : String(n);
}

onMounted(async () => {
    const a = Number(route.query.a), b = Number(route.query.b);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a <= 0 || b <= 0) {
        error.value = t('visionLab.chooseTwo');
        return;
    }
    try {
        data.value = await compare(a, b);
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    }
});
</script>
