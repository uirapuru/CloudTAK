<template>
    <div
        class='p-3 d-flex flex-column gap-3'
        data-testid='watchlist'
    >
        <h3
            class='m-0'
            v-text='t("videoAnalysis.watchlist")'
        />

        <TablerAlert
            v-if='error'
            :err='error'
        />
        <TablerLoading v-if='loading' />
        <div
            v-else-if='!items.length'
            class='text-muted small'
            v-text='t("videoAnalysis.watch.empty")'
        />
        <div
            v-else
            class='list-group'
        >
            <div
                v-for='e in items'
                :key='e.id'
                class='list-group-item d-flex align-items-center gap-2'
                data-testid='watch-entry'
            >
                <img
                    v-if='e.thumb_url'
                    :src='watchThumbSrc(e, token)'
                    :alt='e.label'
                    class='rounded flex-shrink-0 watch-thumb'
                >
                <div class='flex-grow-1 overflow-hidden'>
                    <div
                        class='fw-semibold text-truncate'
                        v-text='e.label'
                    />
                    <div
                        class='small text-muted'
                        v-text='`${t(`videoAnalysis.watch.kind.${e.kind}`)}${detail(e)}`'
                    />
                    <div
                        v-if='e.photo?.state === "pending"'
                        class='small text-muted'
                        data-testid='watch-photo-state'
                        v-text='t("videoAnalysis.watch.pending")'
                    />
                    <div
                        v-else-if='e.photo?.state === "error"'
                        class='small text-danger'
                        data-testid='watch-photo-state'
                        v-text='e.photo.error || t("videoAnalysis.watch.photoError")'
                    />
                </div>
                <label class='form-check form-switch m-0'>
                    <input
                        class='form-check-input'
                        type='checkbox'
                        :checked='e.enabled'
                        :title='t("videoAnalysis.watch.enabled")'
                        data-testid='watch-enabled'
                        @change='setEnabled(e, ($event.target as HTMLInputElement).checked)'
                    >
                </label>
                <TablerIconButton
                    :title='t("videoAnalysis.watch.delete")'
                    data-testid='watch-delete'
                    @click='remove(e)'
                >
                    <IconTrash
                        :size='20'
                        stroke='1.5'
                    />
                </TablerIconButton>
            </div>
        </div>

        <form
            class='d-flex flex-column gap-2 border rounded p-2'
            data-testid='watch-photo-form'
            @submit.prevent='submitPhoto'
        >
            <div
                class='fw-semibold'
                v-text='t("videoAnalysis.watch.addPhoto")'
            />
            <input
                class='form-control'
                type='file'
                accept='image/jpeg,image/png'
                data-testid='watch-photo-file'
                @change='pickFile'
            >
            <input
                v-model='photoLabel'
                class='form-control'
                type='text'
                maxlength='120'
                :placeholder='t("videoAnalysis.watch.name")'
                data-testid='watch-photo-label'
            >
            <div
                v-if='photoError'
                class='small text-danger'
                data-testid='watch-photo-error'
                v-text='photoError'
            />
            <div>
                <button
                    type='submit'
                    class='btn btn-primary btn-sm'
                    :disabled='sending'
                    v-text='t("videoAnalysis.watch.add")'
                />
            </div>
        </form>

        <form
            class='d-flex gap-2 border rounded p-2'
            data-testid='watch-plate-form'
            @submit.prevent='submitPlate'
        >
            <input
                v-model='plate'
                class='form-control'
                type='text'
                maxlength='32'
                :placeholder='t("videoAnalysis.watch.plateNumber")'
                data-testid='watch-plate-input'
            >
            <button
                type='submit'
                class='btn btn-primary btn-sm'
                :disabled='!plate.trim()'
                v-text='t("videoAnalysis.watch.addPlate")'
            />
        </form>

        <form
            class='d-flex gap-2 border rounded p-2'
            data-testid='watch-word-form'
            @submit.prevent='submitWord'
        >
            <input
                v-model='word'
                class='form-control'
                type='text'
                maxlength='64'
                :placeholder='t("videoAnalysis.watch.objectWord")'
                data-testid='watch-word-input'
            >
            <button
                type='submit'
                class='btn btn-primary btn-sm'
                :disabled='!word.trim()'
                v-text='t("videoAnalysis.watch.addWord")'
            />
        </form>
        <div
            class='small text-muted'
            data-testid='watch-word-hint'
            v-text='t("videoAnalysis.watch.objectHint")'
        />
    </div>
</template>

<script setup lang='ts'>
/**
 * taklab: the watchlist screen (/analysis/watchlist): people, plates and objects that raise
 * an alert when seen again, with a switch, delete, the photo state and forms to add more.
 */
import { ref, onMounted, onUnmounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { TablerAlert, TablerIconButton, TablerLoading } from '@tak-ps/vue-tabler';
import { IconTrash } from '@tabler/icons-vue';
import { getRuntimeToken } from '../../std.ts';
import {
    type WatchEntry, WATCH_PHOTO_MAX_BYTES, addWatch, addWatchPhoto, deleteWatch, listWatchlist, normalisePlate, patchWatch, watchThumbSrc,
} from '../../base/video-analysis.ts';

const { t } = useI18n();

const items = ref<WatchEntry[]>([]);
const error = ref<Error | undefined>();
const loading = ref(true);
const token = ref<string | undefined>();

const photoLabel = ref('');
const photoFile = ref<File | null>(null);
const photoError = ref('');
const sending = ref(false);
const plate = ref('');
const word = ref('');

/** Photo entries are read by the service in the background, so the list is refreshed while any waits. */
const POLL_MS = 10000;
let timer: ReturnType<typeof setTimeout> | undefined;
let gone = false;

function detail(e: WatchEntry): string {
    const value = e.kind === 'plate' ? e.plate : e.kind === 'object' ? e.word : null;
    return value && value !== e.label ? ` · ${value}` : '';
}

function schedule(): void {
    if (gone) return;
    if (timer) clearTimeout(timer);
    timer = items.value.some((e) => e.photo?.state === 'pending')
        ? setTimeout(() => { void load(); }, POLL_MS)
        : undefined;
}

async function load(): Promise<void> {
    try {
        items.value = await listWatchlist();
        error.value = undefined;
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    } finally {
        loading.value = false;
    }
    schedule();
}

async function run(action: () => Promise<void>): Promise<void> {
    try {
        await action();
        error.value = undefined;
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }
}

async function setEnabled(e: WatchEntry, enabled: boolean): Promise<void> {
    await run(async () => {
        const updated = await patchWatch(e.id, { enabled });
        items.value = items.value.map((x) => x.id === e.id ? updated : x);
    });
}

async function remove(e: WatchEntry): Promise<void> {
    await run(async () => {
        await deleteWatch(e.id);
        items.value = items.value.filter((x) => x.id !== e.id);
    });
}

function pickFile(ev: Event): void {
    photoFile.value = (ev.target as HTMLInputElement).files?.[0] ?? null;
    photoError.value = '';
}

function addToList(created: WatchEntry): void {
    items.value = [...items.value.filter((x) => x.id !== created.id), created];
    schedule();
}

async function submitPhoto(): Promise<void> {
    const file = photoFile.value;
    const label = photoLabel.value.trim();
    if (!file) { photoError.value = t('videoAnalysis.watch.noFile'); return; }
    if (!label) { photoError.value = t('videoAnalysis.watch.noName'); return; }
    if (file.type !== 'image/jpeg' && file.type !== 'image/png') { photoError.value = t('videoAnalysis.watch.badType'); return; }
    if (file.size > WATCH_PHOTO_MAX_BYTES) { photoError.value = t('videoAnalysis.watch.tooLarge'); return; }
    sending.value = true;
    photoError.value = '';
    await run(async () => {
        addToList(await addWatchPhoto(file, label));
        photoLabel.value = '';
        photoFile.value = null;
    });
    sending.value = false;
}

async function submitPlate(): Promise<void> {
    const value = normalisePlate(plate.value);
    if (!value) return;
    await run(async () => {
        addToList(await addWatch({ kind: 'plate', plate: value }));
        plate.value = '';
    });
}

async function submitWord(): Promise<void> {
    const value = word.value.trim();
    if (!value) return;
    await run(async () => {
        addToList(await addWatch({ kind: 'object', word: value }));
        word.value = '';
    });
}

onMounted(async () => {
    token.value = await getRuntimeToken();
    await load();
});

onUnmounted(() => {
    gone = true;
    if (timer) clearTimeout(timer);
});
</script>

<style scoped>
.watch-thumb {
    width: 48px;
    height: 48px;
    object-fit: cover;
}
</style>
