<template>
    <div class='col-lg-12 border rounded p-3 mt-3'>
        <div
            class='subheader mb-2'
            v-text='t("taklab.permissions.title")'
        />

        <div
            v-if='loadError'
            class='text-danger small mb-2'
            data-test='load-error'
            v-text='loadError'
        />
        <TablerLoading v-if='loading' />

        <div
            v-for='role in roles'
            :key='role.name'
            class='pb-2'
        >
            <label class='form-check mb-0'>
                <input
                    class='form-check-input'
                    type='checkbox'
                    :data-role='role.name'
                    :checked='granted.has(role.name)'
                    :disabled='disabled || busy.has(role.name)'
                    @change='toggleRole(role.name, ($event.target as HTMLInputElement))'
                >
                <span
                    class='form-check-label'
                    v-text='role.name'
                />
            </label>
            <div
                class='text-muted small ms-4'
                v-text='role.description'
            />
            <div
                v-if='errors[role.name]'
                class='text-danger small ms-4'
                :data-error='role.name'
                v-text='errors[role.name]'
            />
        </div>

        <hr v-if='roles.length'>

        <label class='form-check mb-0'>
            <input
                class='form-check-input'
                type='checkbox'
                data-hide='1'
                :checked='hidden'
                :disabled='hideBusy || loading || hideLoadFailed'
                @change='toggleHidden(($event.target as HTMLInputElement))'
            >
            <span
                class='form-check-label'
                v-text='t("taklab.permissions.hide")'
            />
        </label>
        <div
            class='text-muted small ms-4'
            v-text='t("taklab.permissions.hideHint")'
        />
        <div
            v-if='hideError'
            class='text-danger small ms-4'
            data-error='hide'
            v-text='hideError'
        />
    </div>
</template>

<script setup lang='ts'>
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { TablerLoading } from '@tak-ps/vue-tabler';
import { std } from '../../std.ts';
import HiddenAccounts from '../../base/hidden-accounts.ts';
import { useMapStore } from '../../stores/map.ts';

const props = defineProps<{ username: string }>();
const { t } = useI18n();
const mapStore = useMapStore();

type Role = { name: string; description: string };

const roles = ref<Role[]>([]);
const granted = ref<Set<string>>(new Set());
const hidden = ref(false);
const loading = ref(true);
const loadError = ref('');
const hideError = ref('');
const hideBusy = ref(false);
// Without the current list the toggle could only guess its state
const hideLoadFailed = ref(false);
const busy = ref<Set<string>>(new Set());
const errors = reactive<Record<string, string>>({});

const disabled = computed(() => loading.value || !!loadError.value);
const base = computed(() => `/api/ots/permissions/users/${encodeURIComponent(props.username)}`);

function message(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

onMounted(async () => {
    const [rolesRes, accountRes, hiddenRes] = await Promise.allSettled([
        std('/api/ots/permissions/roles') as Promise<{ items: Role[] }>,
        std(base.value) as Promise<{ permissions: string[] }>,
        HiddenAccounts.keys({ refresh: true, throwOnError: true }),
    ]);

    if (rolesRes.status === 'fulfilled') roles.value = rolesRes.value.items;
    else loadError.value = message(rolesRes.reason);

    if (accountRes.status === 'fulfilled') granted.value = new Set(accountRes.value.permissions);
    else loadError.value = message(accountRes.reason);

    // keys() holds lowercased keys: OTS account names are case-insensitive
    if (hiddenRes.status === 'fulfilled') hidden.value = hiddenRes.value.has(props.username.toLowerCase());
    else {
        hideError.value = message(hiddenRes.reason);
        hideLoadFailed.value = true;
    }

    loading.value = false;
});

async function toggleRole(role: string, box: HTMLInputElement): Promise<void> {
    const want = box.checked;
    errors[role] = '';
    busy.value = new Set(busy.value).add(role);

    try {
        const res = await std(`${base.value}/roles/${encodeURIComponent(role)}`, {
            method: want ? 'PUT' : 'DELETE'
        }) as { permissions: string[] };
        granted.value = new Set(res.permissions);
    } catch (err) {
        box.checked = !want;
        errors[role] = message(err);
    } finally {
        const next = new Set(busy.value);
        next.delete(role);
        busy.value = next;
    }
}

async function toggleHidden(box: HTMLInputElement): Promise<void> {
    const want = box.checked;
    hideError.value = '';
    hideBusy.value = true;

    try {
        await std(`/api/hidden-accounts/${encodeURIComponent(props.username)}`, {
            method: want ? 'PUT' : 'DELETE'
        });
        hidden.value = want;
    } catch (err) {
        box.checked = !want;
        hideError.value = message(err);
        hideBusy.value = false;
        return;
    }

    // Map markers update at once; the fresh set is shared through Dexie, so
    // contact lists here and in other tabs re-evaluate as well.
    try {
        await HiddenAccounts.keys({ refresh: true });
        await mapStore.worker.db.refreshHiddenAccounts();
    } catch (err) {
        console.error('Failed to refresh hidden accounts', err);
    }
    hideBusy.value = false;
}
</script>
