/**
 * taklab: the watchlist loaded once for a view, matched locally by the "Alarmuj" buttons.
 * A failed load leaves the list empty and the error in `error`.
 */
import { ref, shallowRef, onMounted } from 'vue';
import {
    type WatchEntry, type WatchKind, addWatch, deleteWatch, listWatchlist, normalisePlate, patchWatch, watchKey,
} from '../../base/video-analysis.ts';

export function watchValue(entry: WatchEntry): string | number | null {
    if (entry.kind === 'person') return entry.person_id;
    if (entry.kind === 'plate') return entry.plate;
    return entry.word;
}

export function useWatchlist() {
    const items = shallowRef<WatchEntry[]>([]);
    const error = ref<Error | undefined>();
    const busy = ref(false);

    async function load(): Promise<void> {
        try {
            items.value = await listWatchlist();
            error.value = undefined;
        } catch (err) {
            error.value = err instanceof Error ? err : new Error(String(err));
        }
    }

    function find(kind: WatchKind, value: string | number): WatchEntry | null {
        const key = watchKey(kind, value);
        return items.value.find((e) => e.kind === kind && watchKey(kind, watchValue(e)) === key) ?? null;
    }

    /** Watched -> delete the entry, switched off -> switch it on, not watched -> create it. */
    async function toggle(kind: WatchKind, value: string | number, label: string): Promise<void> {
        busy.value = true;
        try {
            const existing = find(kind, value);
            if (existing && !existing.enabled) {
                const updated = await patchWatch(existing.id, { enabled: true });
                items.value = items.value.map((e) => (e.id === existing.id ? updated : e));
            } else if (existing) {
                await deleteWatch(existing.id);
                items.value = items.value.filter((e) => e.id !== existing.id);
            } else {
                const key = kind === 'person' ? 'person_id' : kind === 'plate' ? 'plate' : 'word';
                const created = await addWatch({ kind, [key]: kind === 'plate' ? normalisePlate(String(value)) : value, label });
                items.value = [...items.value.filter((e) => e.id !== created.id), created];
            }
            error.value = undefined;
        } catch (err) {
            error.value = err instanceof Error ? err : new Error(String(err));
        } finally {
            busy.value = false;
        }
    }

    onMounted(load);

    return { items, error, busy, load, find, toggle };
}

export type Watchlist = ReturnType<typeof useWatchlist>;
