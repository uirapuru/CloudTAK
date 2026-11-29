import { describe, it, expect, vi, beforeEach } from 'vitest';

const isNativePlatform = vi.fn(() => false);

vi.mock('../../utils/capacitor.ts', () => ({
    isNativePlatform: () => isNativePlatform()
}));

vi.mock('../../base/profile.ts', () => ({ default: { get: vi.fn() } }));
vi.mock('../../base/contact.ts', () => ({ default: {} }));
vi.mock('../../base/chatroom.ts', () => ({ default: {} }));

import MenuManager from './menu.ts';

describe('MenuManager.items', () => {
    beforeEach(() => {
        isNativePlatform.mockReturnValue(false);
    });

    it('includes external routes on the web', () => {
        const menu = new MenuManager({});
        menu.isSystemAdmin.value = true;

        expect(menu.items.value.map((i) => i.key)).toContain('server');
    });

    it('opens video analysis in its own tab, one tab for all analyses', () => {
        const menu = new MenuManager({});
        menu.canSeeVideoAnalysis.value = true;

        const item = menu.items.value.find((i) => i.key === 'video-analysis');
        expect(item?.route).toBe('/analysis');
        expect(item?.routeExternal).toBe(true);
        expect(item?.routeWindow).toBe('cloudtak-analysis');
    });

    it('opens the vision lab in its own tab only when the lab is on', () => {
        const menu = new MenuManager({});
        expect(menu.items.value.map((i) => i.key)).not.toContain('vision-lab');
        menu.canSeeVisionLab.value = true;
        const item = menu.items.value.find((i) => i.key === 'vision-lab');
        expect(item?.route).toBe('/lab');
        expect(item?.routeExternal).toBe(true);
        expect(item?.routeWindow).toBe('cloudtak-lab');
    });

    it('lists a single features entry and ignores a stale devices preference', () => {
        const menu = new MenuManager({});
        menu.preferenceOrder.value = [
            { key: 'devices', visibility: 'full' },
            { key: 'features', visibility: 'full' },
        ];

        const keys = menu.items.value.map((i) => i.key);
        expect(keys).not.toContain('devices');
        expect(keys[0]).toBe('features');
        expect(menu.items.value[0].route).toBe('/menu/features');
    });

    it('hides external routes on native platforms', () => {
        isNativePlatform.mockReturnValue(true);

        const menu = new MenuManager({});
        menu.isSystemAdmin.value = true;
        menu.addMenuItem({
            key: 'plugin-external',
            label: 'Plugin',
            route: '/plugin',
            routeExternal: true,
            tooltip: 'Plugin',
            icon: { render: () => null }
        });

        const keys = menu.items.value.map((i) => i.key);
        expect(keys).not.toContain('server');
        expect(keys).not.toContain('plugin-external');
        expect(keys).toContain('settings');
    });
});
