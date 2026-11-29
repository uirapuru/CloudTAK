import type { Router } from 'vue-router';

// Osobne wejścia Vite (własne strony, nie trasy aplikacji mapy) - zgodne z
// rollupOptions.input w vite.config.ts i lokalizacjami w api/nginx.conf.js
export const STANDALONE_PAGES = ['/analysis', '/lab', '/video', '/admin', '/connection', '/docs', '/board', '/forms', '/setup'];

/**
 * Czy ścieżka należy do osobnej strony (poza routerem mapy)
 */
export function isStandalonePage(pathname: string): boolean {
    const path = pathname.split(/[?#]/)[0];
    return STANDALONE_PAGES.some((page) => path === page || path.startsWith(`${page}/`));
}

/**
 * Przejście po zalogowaniu: osobne strony wymagają pełnego przeładowania,
 * bo router mapy ma catch-all i wylądowałby na mapie
 */
export function navigateAfterLogin(redirect: string | undefined, router: Router): void {
    if (!redirect || redirect.includes('/login')) {
        router.replace('/');
        return;
    }

    let url: URL | undefined;
    try {
        url = new URL(redirect, window.location.origin);
    } catch {
        url = undefined;
    }
    const isSafeRedirect = !!url
        && url.origin === window.location.origin
        && (url.protocol === 'http:' || url.protocol === 'https:');

    if (isSafeRedirect && isStandalonePage(url!.pathname)) {
        window.location.href = redirect;
    } else if (router.resolve(redirect).matched.length > 0) {
        router.replace(redirect);
    } else if (isSafeRedirect) {
        window.location.href = redirect;
    } else {
        router.replace('/');
    }
}
