<template>
    <div
        class='template-picker'
        data-testid='template-picker'
    >
        <div
            class='d-flex flex-wrap gap-1'
            role='radiogroup'
            :aria-label='t("videoAnalysis.template")'
        >
            <label
                v-for='tpl in templates'
                :key='tpl.key'
                class='btn btn-sm'
                :class='tpl.key === modelValue ? "btn-primary" : "btn-outline-secondary"'
            >
                <input
                    type='radio'
                    class='visually-hidden'
                    :value='tpl.key'
                    :checked='tpl.key === modelValue'
                    :data-testid='`analysis-template-${tpl.key}`'
                    @change='emit("update:modelValue", tpl.key)'
                >
                {{ templateText(tpl, locale).label }}
            </label>
        </div>
        <div
            v-if='hint'
            class='small text-muted mt-1'
            data-testid='template-hint'
            v-text='hint'
        />
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: choice of what an analysis looks for (templates from the vision
 * service), with the hint of the chosen one under it (count and motion say
 * they need a fixed camera). Used by the wizard and on the video wall.
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { templateText, type AnalysisTemplate } from '../../base/video-analysis.ts';

const props = defineProps<{
    templates: AnalysisTemplate[];
    modelValue: string;
}>();

const emit = defineEmits<{
    'update:modelValue': [key: string];
}>();

const { t, locale } = useI18n();

const hint = computed(() => {
    const tpl = props.templates.find((x) => x.key === props.modelValue);
    return tpl ? templateText(tpl, locale.value).hint : '';
});
</script>
