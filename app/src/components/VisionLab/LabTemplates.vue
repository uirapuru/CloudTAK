<template>
    <div class='p-3'>
        <h3 v-text='t("visionLab.templates")' />
        <table class='table table-sm'>
            <tbody>
                <tr
                    v-for='tpl in templates'
                    :key='tpl.id'
                >
                    <td>
                        <strong v-text='tpl.name' />
                        <span
                            v-if='tpl.builtin'
                            class='badge bg-secondary-lt ms-2'
                            v-text='t("visionLab.builtin")'
                        />
                        <div
                            class='text-secondary small'
                            v-text='tpl.description'
                        />
                    </td>
                    <td class='text-end'>
                        <button
                            v-if='!tpl.builtin'
                            type='button'
                            class='btn btn-sm btn-outline-danger'
                            :data-testid='`lab-template-delete-${tpl.id}`'
                            @click='remove(tpl.id)'
                            v-text='t("visionLab.templateDelete")'
                        />
                    </td>
                </tr>
            </tbody>
        </table>

        <label class='form-label'>{{ t("visionLab.templateName") }}</label>
        <input
            v-model='name'
            class='form-control'
            maxlength='80'
            data-testid='lab-template-name'
        >
        <label class='form-label mt-2'>{{ t("visionLab.templateDescription") }}</label>
        <input
            v-model='description'
            class='form-control'
            maxlength='500'
        >
        <label class='form-label mt-2'>{{ t("visionLab.templateJson") }}</label>
        <textarea
            v-model='json'
            class='form-control font-monospace'
            rows='10'
            data-testid='lab-template-json'
        />
        <label class='form-label mt-2'>{{ t("visionLab.templateFile") }}</label>
        <input
            type='file'
            accept='application/json,.json'
            class='form-control'
            @change='upload'
        >
        <div
            v-if='error'
            class='alert alert-danger mt-3'
            data-testid='lab-template-error'
            v-text='error'
        />
        <button
            type='button'
            class='btn btn-primary mt-3'
            :disabled='!name.trim() || !json.trim() || busy'
            data-testid='lab-template-save'
            @click='save'
            v-text='t("visionLab.templateSave")'
        />
    </div>
</template>

<script setup lang='ts'>
/** taklab: vision lab templates (Workflow JSON for the inference engine); built-in ones stay. */
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { deleteTemplate, listTemplates, saveTemplate, type LabTemplate } from '../../base/vision-lab.ts';

const { t } = useI18n();
const templates = ref<LabTemplate[]>([]);
const name = ref('');
const description = ref('');
const json = ref('');
const error = ref<string | null>(null);
const busy = ref(false);

async function load(): Promise<void> {
    templates.value = (await listTemplates()).templates;
}

async function upload(ev: Event): Promise<void> {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (file) json.value = await file.text();
}

async function save(): Promise<void> {
    let definition: unknown;
    try {
        definition = JSON.parse(json.value);
    } catch {
        error.value = t('visionLab.badJson');
        return;
    }
    if (typeof definition !== 'object' || definition === null || Array.isArray(definition)) {
        error.value = t('visionLab.badJson');
        return;
    }
    busy.value = true;
    error.value = null;
    try {
        await saveTemplate({ name: name.value.trim(), description: description.value, definition: definition as Record<string, unknown>,
            params_schema: {} });
        name.value = '';
        description.value = '';
        json.value = '';
        await load();
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    } finally {
        busy.value = false;
    }
}

async function remove(id: number): Promise<void> {
    try {
        await deleteTemplate(id);
        await load();
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    }
}

onMounted(() => load().catch((err) => { error.value = err instanceof Error ? err.message : String(err); }));
</script>
