<template>
    <section>
        <TablerAlert
            v-if='error'
            :err='error'
        />
        <TablerLoading v-if='loading' />
        <table
            v-else
            class='table table-sm table-vcenter mb-0 count-table'
            data-testid='analysis-counts'
        >
            <thead>
                <tr>
                    <th v-text='t("videoAnalysis.count.class")' />
                    <th
                        class='text-end'
                        v-text='t("videoAnalysis.count.in")'
                    />
                    <th
                        class='text-end'
                        v-text='t("videoAnalysis.count.out")'
                    />
                </tr>
            </thead>
            <tbody>
                <tr
                    v-for='cls in classes'
                    :key='cls'
                >
                    <td v-text='t(`videoAnalysis.count.${cls}`)' />
                    <td
                        class='text-end fs-3 fw-bold'
                        v-text='counts.total[cls].in'
                    />
                    <td
                        class='text-end fs-3 fw-bold'
                        v-text='counts.total[cls].out'
                    />
                </tr>
            </tbody>
        </table>
    </section>
</template>

<script setup lang='ts'>
/**
 * taklab: people and vehicles that crossed the counting line. "In" and "out" are
 * the directions as supervision counts them relative to the drawn line (left to
 * right line: moving up is in, moving down is out).
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { TablerAlert, TablerLoading } from '@tak-ps/vue-tabler';
import {
    COUNT_CLASSES,
    type Analysis,
    type AnalysisCounts,
    type CountClass,
    getCounts,
} from '../../../base/video-analysis.ts';
import { useResults } from './use-results.ts';

const props = defineProps<{
    analysis: Analysis;
    token: string | undefined;
}>();

const { t } = useI18n();

const EMPTY: AnalysisCounts = { total: { person: { in: 0, out: 0 }, vehicle: { in: 0, out: 0 } }, series: [] };

const { data: counts, error, loading } = useResults<AnalysisCounts>(() => props.analysis, getCounts, EMPTY);

/** Classes the analysis counts (params.classes) or has counted; people when neither says. */
const classes = computed<CountClass[]>(() => {
    const wanted = props.analysis.params.classes;
    const list = COUNT_CLASSES.filter((c) => {
        const total = counts.value.total[c];
        return (Array.isArray(wanted) && wanted.includes(c)) || total.in + total.out > 0;
    });
    return list.length ? list : ['person'];
});
</script>

<style scoped>
.count-table {
    max-width: 480px;
}
</style>
