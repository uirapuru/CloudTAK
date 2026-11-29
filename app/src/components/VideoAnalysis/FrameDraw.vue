<template>
    <div class='frame-draw'>
        <div
            class='frame-draw-surface position-relative rounded overflow-hidden'
            :class='{ "frame-draw-empty": !image }'
            data-testid='frame-draw-surface'
            @click='add'
        >
            <img
                v-if='image'
                :src='image'
                alt=''
                class='d-block w-100'
                draggable='false'
            >
            <svg
                class='frame-draw-layer'
                viewBox='0 0 1 1'
                preserveAspectRatio='none'
            >
                <polygon
                    v-if='closed'
                    :points='svgPoints'
                    class='frame-draw-zone'
                />
                <polyline
                    v-else-if='shown.length > 1'
                    :points='svgPoints'
                    class='frame-draw-line'
                />
            </svg>
            <span
                v-for='(p, i) in shown'
                :key='i'
                class='frame-draw-point'
                :class='{ "frame-draw-first": i === 0 && mode === "zone" && !closed }'
                :style='{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%` }'
            />
        </div>
        <div class='d-flex align-items-center gap-2 mt-1'>
            <span
                class='small text-muted flex-grow-1'
                v-text='mode === "line" ? t("videoAnalysis.draw.line") : t("videoAnalysis.draw.zone")'
            />
            <button
                type='button'
                class='btn btn-sm btn-outline-secondary'
                :disabled='!shown.length'
                data-testid='frame-draw-clear'
                @click='clear'
                v-text='t("videoAnalysis.draw.clear")'
            />
        </div>
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: draw the counting line (2 points) or a zone (3-20 points, closed by
 * clicking the first one) on a still frame. Points are fractions of the frame
 * [x, y]; the model changes only when the shape is complete. Without a frame
 * (no picture or a tainted canvas) it draws over an empty 16:9 box.
 */
import { ref, computed } from 'vue';
import { useI18n } from 'vue-i18n';

type Point = [number, number];

const MIN_ZONE = 3;
const MAX_ZONE = 20;
/** How close (pixels) a click must be to the first point to close the zone. */
const CLOSE_PX = 12;

const props = defineProps<{
    mode: 'line' | 'zone';
    modelValue: number[][];
    image: string | null;
}>();

const emit = defineEmits<{
    'update:modelValue': [value: number[][]];
}>();

const { t } = useI18n();

const draft = ref<Point[]>([]);

const shown = computed<number[][]>(() => draft.value.length ? draft.value : props.modelValue);
const closed = computed(() => props.mode === 'zone' && !draft.value.length && props.modelValue.length >= MIN_ZONE);
const svgPoints = computed(() => shown.value.map((p) => `${p[0]},${p[1]}`).join(' '));

function round(n: number): number {
    return Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;
}

function finish(points: Point[]): void {
    draft.value = [];
    emit('update:modelValue', points.map((p) => [p[0], p[1]]));
}

function add(event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const point: Point = [round((event.clientX - rect.left) / rect.width), round((event.clientY - rect.top) / rect.height)];
    const points = draft.value;

    if (props.mode === 'line') {
        if (points.length === 1) {
            if (points[0][0] === point[0] && points[0][1] === point[1]) return;
            finish([points[0], point]);
        } else {
            draft.value = [point];
        }
        return;
    }

    if (points.length >= MIN_ZONE) {
        const first = points[0];
        const dx = (first[0] - point[0]) * rect.width;
        const dy = (first[1] - point[1]) * rect.height;
        if (Math.hypot(dx, dy) <= CLOSE_PX) {
            finish(points);
            return;
        }
    }
    const next = [...points, point];
    if (next.length >= MAX_ZONE) finish(next);
    else draft.value = next;
}

function clear(): void {
    draft.value = [];
    emit('update:modelValue', []);
}
</script>

<style scoped>
.frame-draw-surface {
    cursor: crosshair;
    background: #1d273b;
    user-select: none;
}

.frame-draw-empty {
    aspect-ratio: 16 / 9;
}

.frame-draw-layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}

.frame-draw-line,
.frame-draw-zone {
    fill: none;
    stroke: #f59f00;
    stroke-width: 3;
    vector-effect: non-scaling-stroke;
}

.frame-draw-zone {
    fill: rgba(245, 159, 0, 0.2);
}

.frame-draw-point {
    position: absolute;
    width: 10px;
    height: 10px;
    margin: -5px 0 0 -5px;
    border-radius: 50%;
    background: #f59f00;
    border: 2px solid #fff;
    pointer-events: none;
}

.frame-draw-first {
    width: 16px;
    height: 16px;
    margin: -8px 0 0 -8px;
}
</style>
