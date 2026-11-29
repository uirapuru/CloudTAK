<template>
    <div class='lab-boxes'>
        <div
            v-for='(b, i) in boxes'
            :key='i'
            class='lab-box'
            data-testid='lab-box'
            :style='{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }'
        >
            <span class='lab-box-label'>{{ b.class }} {{ Math.round(b.confidence * 100) }}%</span>
        </div>
    </div>
</template>

<script setup lang='ts'>
/** taklab: vision lab boxes over a video (fractions of the frame; the video fills the width). */
import type { LabBox } from '../../base/vision-lab.ts';

defineProps<{ boxes: LabBox[] }>();
</script>

<style scoped>
.lab-boxes { position: absolute; inset: 0; pointer-events: none; }
.lab-box { position: absolute; border: 2px solid #f76707; }
.lab-box-label { position: absolute; top: -1.3em; left: 0; background: #f76707; color: #fff; font-size: 0.7rem; padding: 0 0.25em; white-space: nowrap; }
</style>
