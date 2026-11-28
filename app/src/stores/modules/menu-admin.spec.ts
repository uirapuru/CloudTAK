import { describe, it, expect, vi, beforeEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';

const std = vi.fn();

vi.mock('../../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));
vi.mock('../../utils/capacitor.ts', () => ({ isNativePlatform: () => false }));
vi.mock('../../base/profile.ts', () => ({ default: { get: vi.fn(async () => undefined) } }));
vi.mock('../../base/contact.ts', () => ({ default: { liveCount: () => ({ subscribe: () => undefined }) } }));
vi.mock('../../base/chatroom.ts', () => ({ default: { liveUnreadCount: () => ({ subscribe: () => undefined }) } }));

import MenuManager from './menu.ts';

function answer(access: () => unknown) {
    std.mockImplementation(async (url: string) => {
        if (url === '/api/ots/permissions/access') return access();
        return {};
    });
}

async function keys() {
    const menu = new MenuManager({});
    await menu.init();
    await flushPromises();
    return menu.items.value.map((i) => i.key);
}

describe('MenuManager: Admin dla role_admin', () => {
    beforeEach(() => {
        std.mockReset();
    });

    it('Admin is shown to role_admin', async () => {
        answer(() => ({ system_admin: false, manage: true }));
        expect(await keys()).toContain('server');
    });

    it('Admin is hidden for a plain account and on error', async () => {
        answer(() => ({ system_admin: false, manage: false }));
        expect(await keys()).not.toContain('server');
        answer(() => { throw new Error('500'); });
        expect(await keys()).not.toContain('server');
    });

    it('Debugger stays system-admin only', async () => {
        answer(() => ({ system_admin: false, manage: true }));
        expect(await keys()).not.toContain('debugger');
    });
});
