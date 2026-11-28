import { describe, it, expect } from 'vitest';
import { adminAccess, routeAllowed, sectionsFor, ROLE_ADMIN_ROUTES } from './admin-access.ts';

describe('adminAccess', () => {
    it('maps the access answer to a level', () => {
        expect(adminAccess({ system_admin: true, manage: false })).toBe('admin');
        expect(adminAccess({ system_admin: true, manage: true })).toBe('admin');
        expect(adminAccess({ system_admin: false, manage: true })).toBe('roles');
        expect(adminAccess({ system_admin: false, manage: false })).toBe('none');
        expect(adminAccess({ manage: 'yes' })).toBe('none');
    });
});

describe('routeAllowed', () => {
    it('lets role_admin reach only the Users screens', () => {
        expect(ROLE_ADMIN_ROUTES.has('admin-users')).toBe(true);
        expect(routeAllowed('roles', 'admin-user')).toBe(true);
        expect(routeAllowed('roles', 'admin-users')).toBe(true);
        expect(routeAllowed('roles', 'admin-server-connection')).toBe(false);
        expect(routeAllowed('admin', 'admin-server-connection')).toBe(true);
        expect(routeAllowed('none', 'admin-user')).toBe(false);
    });
});

describe('sectionsFor', () => {
    const sections = [
        { title: 'A', items: [{ match: 'admin-overview' }] },
        { title: 'B', items: [{ match: 'admin-user' }, { match: 'admin-import' }] },
    ];

    it('keeps only the Users item for roles', () => {
        const out = sectionsFor('roles', sections);
        expect(out).toHaveLength(1);
        expect(out[0].items).toEqual([{ match: 'admin-user' }]);
    });

    it('keeps everything for admin and nothing for none', () => {
        expect(sectionsFor('admin', sections)).toEqual(sections);
        expect(sectionsFor('none', sections)).toEqual([]);
    });
});
