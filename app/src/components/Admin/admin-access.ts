export type AdminAccess = 'admin' | 'roles' | 'none';

export function adminAccess(a: { system_admin?: unknown; manage?: unknown }): AdminAccess {
    if (a.system_admin === true) return 'admin';
    if (a.manage === true) return 'roles';
    return 'none';
}

// Screens a role_admin may open: the user list and the user card.
export const ROLE_ADMIN_ROUTES: ReadonlySet<string> = new Set(['admin-users', 'admin-user']);

export function routeAllowed(access: AdminAccess, routeName: string): boolean {
    if (access === 'admin') return true;
    if (access === 'roles') return ROLE_ADMIN_ROUTES.has(routeName);
    return false;
}

export function sectionsFor<T extends { items: Array<{ match: string }> }>(access: AdminAccess, sections: T[]): T[] {
    if (access === 'admin') return sections;
    if (access === 'none') return [];
    return sections
        .map((s) => ({ ...s, items: s.items.filter((i) => i.match === 'admin-user') }))
        .filter((s) => s.items.length > 0);
}
