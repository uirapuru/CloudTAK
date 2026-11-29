import { createApp } from 'vue'
import i18n from '../../i18n.ts';
import * as VueRouter from 'vue-router'
import { createPinia } from 'pinia'
import { initServiceWorker } from '../../utils/service-worker.ts';
import { initGlobalErrorReporting, vueErrorHandler } from '../../lib/reporting/index.ts';
import { analysisPath } from '../../base/video-analysis.ts';

import App from '../../App.vue'

// taklab: video analysis on its own page (/analysis), opened from the map menu in the
// "cloudtak-analysis" tab. The wizard (new) and the watchlist are filled by later work.
initServiceWorker();
initGlobalErrorReporting();

const Placeholder = () => import('../../components/VideoAnalysis/AnalysisPlaceholder.vue');

const router = VueRouter.createRouter({
    history: VueRouter.createWebHistory(),
    routes: [
        {
            path: '/analysis',
            component: () => import('../../components/VideoAnalysis/AnalysisApp.vue'),
            children: [{
                path: '',
                name: 'analysis-list',
                component: Placeholder,
            },{
                // query: path (live stream), recording_id, template
                path: 'new',
                name: 'analysis-new',
                component: Placeholder,
                meta: { soon: true },
            },{
                path: 'watchlist',
                name: 'analysis-watchlist',
                component: Placeholder,
                meta: { soon: true },
            },{
                path: ':id(\\d+)',
                name: 'analysis-view',
                component: () => import('../../components/VideoAnalysis/AnalysisView.vue'),
            }]
        },
        // Old map-menu links (e.g. "open that analysis" over a live stream) land here too.
        { path: '/menu/video-analysis/:id?', redirect: (to) => analysisPath(to.params.id) },
        { path: '/:catchAll(.*)', redirect: '/analysis' },
    ]
});

const app = createApp(App);
app.use(i18n);
const pinia = createPinia()
app.config.errorHandler = vueErrorHandler;
app.use(router);
app.use(pinia);
app.mount('#app');
