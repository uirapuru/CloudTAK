/**
 * taklab: results of one analysis tab, loaded again whenever the open analysis
 * is refreshed (the view replaces it every POLL_MS while it runs). A late answer
 * after a newer one or after unmount is dropped.
 */
import { ref, shallowRef, watch, onUnmounted, type Ref, type ShallowRef } from 'vue';
import type { Analysis } from '../../../base/video-analysis.ts';

export function useResults<T>(
    analysis: () => Analysis,
    load: (id: number) => Promise<T>,
    empty: T,
): { data: ShallowRef<T>; error: Ref<Error | undefined>; loading: Ref<boolean> } {
    const data = shallowRef<T>(empty);
    const error = ref<Error | undefined>();
    const loading = ref(true);
    let run = 0;

    watch(analysis, async (a) => {
        const mine = ++run;
        try {
            const value = await load(a.id);
            if (mine !== run) return;
            data.value = value;
            error.value = undefined;
        } catch (err) {
            if (mine === run) error.value = err instanceof Error ? err : new Error(String(err));
        } finally {
            if (mine === run) loading.value = false;
        }
    }, { immediate: true });

    onUnmounted(() => { run++; });

    return { data, error, loading };
}
