<template>
    <div class='p-3'>
        <h3 v-text='t("visionLab.newRun")' />
        <label class='form-label mt-2'>{{ t("visionLab.source") }}</label>
        <select
            v-model='source'
            class='form-select'
            data-testid='lab-source'
        >
            <option
                value=''
                disabled
                v-text='t("visionLab.chooseSource")'
            />
            <optgroup
                v-if='sources.live.length'
                :label='t("visionLab.live")'
            >
                <option
                    v-for='s in sources.live'
                    :key='s.path'
                    :value='`live:${s.path}`'
                    v-text='s.path'
                />
            </optgroup>
            <optgroup
                v-if='sources.recordings.length'
                :label='t("visionLab.recordings")'
            >
                <option
                    v-for='r in sources.recordings'
                    :key='r.id'
                    :value='`recording:${r.id}`'
                    v-text='r.name'
                />
            </optgroup>
        </select>

        <template
            v-for='side in sides'
            :key='side.key'
        >
            <label class='form-label mt-3'>{{ side.label }}</label>
            <select
                v-model='side.choice.value'
                class='form-select'
                :data-testid='`lab-${side.key}`'
            >
                <option
                    v-if='side.key === "b"'
                    value=''
                    v-text='t("visionLab.none")'
                />
                <option
                    v-else
                    value=''
                    disabled
                    v-text='t("visionLab.chooseTemplate")'
                />
                <optgroup :label='t("visionLab.worker")'>
                    <option
                        v-for='w in labWorkerTemplates(workerTemplates)'
                        :key='w.key'
                        :value='`worker:${w.key}`'
                        v-text='locale === "en" ? w.label_en : w.label'
                    />
                </optgroup>
                <optgroup :label='t("visionLab.inference")'>
                    <option
                        v-for='tpl in labTemplates'
                        :key='tpl.id'
                        :value='`inference:${tpl.id}`'
                        v-text='tpl.description ? `${tpl.name} — ${tpl.description}` : tpl.name'
                    />
                </optgroup>
            </select>
            <input
                v-if='needsClasses(side.choice.value)'
                v-model='side.classes.value'
                class='form-control mt-1'
                :placeholder='t("visionLab.classes")'
                :data-testid='`lab-${side.key}-classes`'
            >
        </template>

        <template v-if='isLive'>
            <label class='form-label mt-3'>{{ t("visionLab.duration") }}</label>
            <input
                v-model.number='minutes'
                type='number'
                min='1'
                :max='LIVE_MAX_MIN'
                class='form-control'
                data-testid='lab-duration'
            >
            <div
                v-if='b'
                class='text-warning mt-1'
                v-text='t("visionLab.sharedGpu")'
            />
        </template>

        <div
            v-if='error'
            class='alert alert-danger mt-3'
            data-testid='lab-error'
            v-text='error'
        />
        <button
            type='button'
            class='btn btn-primary mt-3'
            :disabled='!ready || busy'
            data-testid='lab-start'
            @click='start'
            v-text='t("visionLab.start")'
        />
    </div>
</template>

<script setup lang='ts'>
/** taklab: vision lab wizard: source, template A, optional template B, parameters, start. */
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import {
    LIVE_DEFAULT_MIN, LIVE_MAX_MIN, buildRunBody, getLabSources, labPath, labWorkerTemplates, listTemplates, startRun,
    type LabSide, type LabSources, type LabTemplate, type WorkerTemplate,
} from '../../base/vision-lab.ts';

const { t, locale } = useI18n();
const router = useRouter();

const sources = ref<LabSources>({ live: [], recordings: [] });
const workerTemplates = ref<WorkerTemplate[]>([]);
const labTemplates = ref<LabTemplate[]>([]);
const source = ref('');
const a = ref('');
const b = ref('');
const aClasses = ref('');
const bClasses = ref('');
const minutes = ref(LIVE_DEFAULT_MIN);
const error = ref<string | null>(null);
const busy = ref(false);

const sides = [
    { key: 'a', label: t('visionLab.templateA'), choice: a, classes: aClasses },
    { key: 'b', label: t('visionLab.templateB'), choice: b, classes: bClasses },
];

const isLive = computed(() => source.value.startsWith('live:'));
const ready = computed(() => source.value !== '' && a.value !== '');

function templateOf(choice: string): LabTemplate | undefined {
    if (!choice.startsWith('inference:')) return undefined;
    return labTemplates.value.find((x) => String(x.id) === choice.slice('inference:'.length));
}

function workerOf(choice: string): WorkerTemplate | undefined {
    if (!choice.startsWith('worker:')) return undefined;
    return workerTemplates.value.find((x) => x.key === choice.slice('worker:'.length));
}

/** Words input: `classes` of an inference template or `objects` (YOLOE) of a worker template. */
function needsClasses(choice: string): boolean {
    if (workerOf(choice)) return workerOf(choice)?.params?.objects?.type === 'words';
    return templateOf(choice)?.params_schema?.classes?.type === 'list[str]';
}

function words(text: string): string[] {
    return text.split(',').map((w) => w.trim()).filter(Boolean);
}

function sideOf(choice: string, classes: string): LabSide | null {
    if (!choice) return null;
    if (choice.startsWith('worker:')) {
        const params: Record<string, unknown> = {};
        if (needsClasses(choice) && words(classes).length) params.objects = words(classes);
        return { engine: 'worker', template: choice.slice('worker:'.length), params };
    }
    const tpl = templateOf(choice);
    if (!tpl) return null;
    const params: Record<string, unknown> = {};
    if (needsClasses(choice) && words(classes).length) params.classes = words(classes);
    return { engine: 'inference', template_id: tpl.id, params };
}

async function start(): Promise<void> {
    const sideA = sideOf(a.value, aClasses.value);
    if (!sideA) return;
    const [kind, ...rest] = source.value.split(':');
    busy.value = true;
    error.value = null;
    try {
        const runs = await startRun(buildRunBody({ kind: kind as 'recording' | 'live', id: rest.join(':') }, sideA,
            sideOf(b.value, bClasses.value), isLive.value ? minutes.value : null));
        if (runs.length) await router.push(labPath(runs[0].id));
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    } finally {
        busy.value = false;
    }
}

onMounted(async () => {
    try {
        const [src, tpl] = await Promise.all([getLabSources(), listTemplates()]);
        sources.value = src;
        workerTemplates.value = tpl.worker_templates;
        labTemplates.value = tpl.templates;
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    }
});
</script>
