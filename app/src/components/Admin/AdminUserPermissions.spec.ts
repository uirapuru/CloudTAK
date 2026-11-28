import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n.ts';

const std = vi.fn();
const refreshHiddenAccounts = vi.fn();
const keys = vi.fn();

vi.mock('../../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));
vi.mock('../../stores/map.ts', () => ({
    useMapStore: () => ({ worker: { db: { refreshHiddenAccounts: (...a: unknown[]) => refreshHiddenAccounts(...a) } } })
}));
vi.mock('../../base/hidden-accounts.ts', () => ({
    default: { keys: (...args: unknown[]) => keys(...args) }
}));
vi.mock('@tak-ps/vue-tabler', async () => {
    const { defineComponent, h } = await import('vue');
    return { TablerLoading: defineComponent({ setup: () => () => h('div') }) };
});

import AdminUserPermissions from './AdminUserPermissions.vue';

const NAMES = ['camera_control', 'video_analysis', 'gpu_control', 'bot_chat', 'bot_control',
    'stream_publish', 'recordings', 'voice_listen_all', 'mission_report', 'role_admin'];
const ROLES = NAMES.map((name) => ({ name, description: `Opis ${name}` }));

function setup(permissions: string[] = [], hiddenKeys: string[] = []) {
    std.mockImplementation(async (url: string) => {
        if (url === '/api/ots/permissions/roles') return { items: ROLES };
        if (url === '/api/ots/permissions/users/jan') return { permissions };
        throw new Error('unexpected ' + url);
    });
    keys.mockResolvedValue(new Set(hiddenKeys));
}

async function mountIt() {
    const wrapper = mount(AdminUserPermissions, { props: { username: 'jan' }, global: { plugins: [i18n] } });
    await flushPromises();
    return wrapper;
}

beforeEach(() => {
    std.mockReset();
    keys.mockReset();
    refreshHiddenAccounts.mockReset();
    i18n.global.locale.value = 'pl';
});

describe('Admin/AdminUserPermissions', () => {
    it('renders every role with its Polish description in OTS order', async () => {
        setup();
        const wrapper = await mountIt();
        const boxes = wrapper.findAll('input[data-role]');

        expect(boxes).toHaveLength(10);
        expect(boxes.map((b) => b.attributes('data-role'))).toEqual(NAMES);
        expect(wrapper.findAll('.form-check-label')[0].text()).toBe('camera_control');
        expect(wrapper.text()).toContain('Opis camera_control');
        expect(wrapper.text()).toContain('Uprawnienia');
    });

    it('checked state follows account permissions', async () => {
        setup(['recordings']);
        const wrapper = await mountIt();
        const checked = wrapper.findAll('input[data-role]').filter((b) => (b.element as HTMLInputElement).checked);

        expect(checked.map((b) => b.attributes('data-role'))).toEqual(['recordings']);
    });

    it('checking a role sends PUT, unchecking sends DELETE', async () => {
        setup();
        const wrapper = await mountIt();
        const box = wrapper.find('input[data-role="camera_control"]');
        const url = '/api/ots/permissions/users/jan/roles/camera_control';

        std.mockResolvedValueOnce({ permissions: ['camera_control'] });
        await box.setValue(true);
        await flushPromises();
        expect(std).toHaveBeenLastCalledWith(url, { method: 'PUT' });

        std.mockResolvedValueOnce({ permissions: [] });
        await box.setValue(false);
        await flushPromises();
        expect(std).toHaveBeenLastCalledWith(url, { method: 'DELETE' });
    });

    it('server error reverts the box and shows the message next to it', async () => {
        setup();
        const wrapper = await mountIt();
        const box = wrapper.find('input[data-role="bot_chat"]');

        std.mockRejectedValueOnce(new Error('Rola x nie jest uprawnieniem'));
        await box.setValue(true);
        await flushPromises();

        expect((box.element as HTMLInputElement).checked).toBe(false);
        expect(wrapper.find('[data-error="bot_chat"]').text()).toBe('Rola x nie jest uprawnieniem');
        expect(wrapper.find('[data-error="camera_control"]').exists()).toBe(false);
    });

    it('hide toggle sends PUT and DELETE on /api/hidden-accounts/jan and refreshes the map', async () => {
        setup();
        const wrapper = await mountIt();
        const box = wrapper.find('input[data-hide]');

        std.mockResolvedValueOnce({});
        await box.setValue(true);
        await flushPromises();
        expect(std).toHaveBeenLastCalledWith('/api/hidden-accounts/jan', { method: 'PUT' });
        expect(keys).toHaveBeenLastCalledWith({ refresh: true });
        expect(refreshHiddenAccounts).toHaveBeenCalledTimes(1);

        std.mockResolvedValueOnce({});
        await box.setValue(false);
        await flushPromises();
        expect(std).toHaveBeenLastCalledWith('/api/hidden-accounts/jan', { method: 'DELETE' });
        expect(refreshHiddenAccounts).toHaveBeenCalledTimes(2);
    });

    it('hide toggle error reverts and shows the message under the toggle', async () => {
        setup();
        const wrapper = await mountIt();
        const box = wrapper.find('input[data-hide]');

        std.mockRejectedValueOnce(new Error('Brak uprawnień'));
        await box.setValue(true);
        await flushPromises();

        expect((box.element as HTMLInputElement).checked).toBe(false);
        expect(wrapper.find('[data-error="hide"]').text()).toBe('Brak uprawnień');
    });

    it('load error (LDAP) shows the message and disables the boxes', async () => {
        std.mockImplementation(async (url: string) => {
            if (url === '/api/ots/permissions/roles') return { items: ROLES };
            throw new Error('LDAP is enabled, please use your LDAP server to assign roles');
        });
        keys.mockResolvedValue(new Set());
        const wrapper = await mountIt();

        expect(wrapper.find('[data-test="load-error"]').text()).toContain('LDAP is enabled');
        for (const box of wrapper.findAll('input[data-role]')) {
            expect(box.attributes('disabled')).toBeDefined();
        }
    });

    it('failed hidden list load disables the hide toggle, a toggle error does not', async () => {
        setup();
        keys.mockRejectedValue(new Error('Brak sieci'));
        const wrapper = await mountIt();
        const box = wrapper.find('input[data-hide]');
        expect(wrapper.find('[data-error="hide"]').text()).toBe('Brak sieci');
        expect(box.attributes('disabled')).toBeDefined();

        setup();
        const ok = await mountIt();
        const okBox = ok.find('input[data-hide]');
        std.mockRejectedValueOnce(new Error('Brak uprawnień'));
        await okBox.setValue(true);
        await flushPromises();
        expect(okBox.attributes('disabled')).toBeUndefined();
    });

    it('hide toggle is disabled while loading', async () => {
        setup();
        keys.mockReturnValue(new Promise(() => undefined));
        const wrapper = mount(AdminUserPermissions, { props: { username: 'jan' }, global: { plugins: [i18n] } });
        await flushPromises();
        expect(wrapper.find('input[data-hide]').attributes('disabled')).toBeDefined();
    });

    it('hidden state matches the account name case-insensitively', async () => {
        std.mockImplementation(async (url: string) => {
            if (url === '/api/ots/permissions/roles') return { items: ROLES };
            return { permissions: [] };
        });
        keys.mockResolvedValue(new Set(['jan']));
        const wrapper = mount(AdminUserPermissions, { props: { username: 'Jan' }, global: { plugins: [i18n] } });
        await flushPromises();
        expect((wrapper.find('input[data-hide]').element as HTMLInputElement).checked).toBe(true);
    });

    it('requests roles, account and hidden accounts in parallel', async () => {
        setup();
        mount(AdminUserPermissions, { props: { username: 'jan' }, global: { plugins: [i18n] } });
        expect(std).toHaveBeenCalledTimes(2);
        expect(keys).toHaveBeenCalledTimes(1);
    });
});
