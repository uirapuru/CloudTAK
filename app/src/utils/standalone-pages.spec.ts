import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const router = vi.hoisted(() => ({ hasRoute: vi.fn(() => true), replace: vi.fn(async () => undefined), resolve: vi.fn(() => ({ matched: [{}] })) }));
vi.mock('../router.ts', () => ({ default: router }));
vi.mock('../std.ts', () => ({ server: {}, std: vi.fn(), setSessionRefresher: vi.fn() }));

import { isStandalonePage, navigateAfterLogin } from './standalone-pages.ts';
import { useAppStore } from '../stores/app.ts';

function setLocation(pathname: string, search = ''): { href: string } {
    const loc = { pathname, search, href: '', origin: 'http://localhost:3000' };
    Object.defineProperty(window, 'location', { value: loc, writable: true, configurable: true });
    return loc;
}

describe('isStandalonePage', () => {
    it.each(['/analysis', '/analysis/12', '/lab', '/lab/7', '/lab/compare', '/video', '/admin/users', '/connection', '/docs/x', '/board', '/forms', '/setup'])('%s jest osobna stroną', (p) => {
        expect(isStandalonePage(p)).toBe(true);
    });

    it.each(['/', '/login', '/menu/settings', '/analysisfoo', '/administrator', '/laboratory', '/labx'])('%s należy do mapy', (p) => {
        expect(isStandalonePage(p)).toBe(false);
    });
});

describe('routeLogin', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        router.replace.mockClear();
    });

    it('na osobnej stronie robi pełną nawigację z query', async () => {
        const loc = setLocation('/analysis/new', '?path=cam1');
        await useAppStore().routeLogin();
        expect(loc.href).toBe('/login?redirect=' + encodeURIComponent('/analysis/new?path=cam1'));
        expect(router.replace).not.toHaveBeenCalled();
    });

    it('/analysis/12 koduje ścieżkę', async () => {
        const loc = setLocation('/analysis/12');
        await useAppStore().routeLogin();
        expect(loc.href).toBe('/login?redirect=%2Fanalysis%2F12');
        expect(router.replace).not.toHaveBeenCalled();
    });

    it('na mapie zostaje routerem', async () => {
        const loc = setLocation('/');
        await useAppStore().routeLogin();
        expect(router.replace).toHaveBeenCalledWith('/login?redirect=%2F');
        expect(loc.href).toBe('');
    });
});

describe('navigateAfterLogin', () => {
    beforeEach(() => {
        router.replace.mockClear();
        router.resolve.mockReturnValue({ matched: [{}] });
    });

    it('osobna strona: pełna nawigacja', () => {
        const loc = setLocation('/login');
        navigateAfterLogin('/analysis/12', router as never);
        expect(loc.href).toBe('/analysis/12');
        expect(router.replace).not.toHaveBeenCalled();
    });

    it('trasa mapy: router', () => {
        const loc = setLocation('/login');
        navigateAfterLogin('/menu/settings', router as never);
        expect(router.replace).toHaveBeenCalledWith('/menu/settings');
        expect(loc.href).toBe('');
    });

    it('obcy origin: na /', () => {
        const loc = setLocation('/login');
        router.resolve.mockReturnValue({ matched: [] });
        navigateAfterLogin('https://evil.example/analysis', router as never);
        expect(router.replace).toHaveBeenCalledWith('/');
        expect(loc.href).toBe('');
    });

    it('brak redirectu: na /', () => {
        setLocation('/login');
        navigateAfterLogin(undefined, router as never);
        expect(router.replace).toHaveBeenCalledWith('/');
    });
});
