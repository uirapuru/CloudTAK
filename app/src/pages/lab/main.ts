import { createApp } from 'vue'
import i18n from '../../i18n.ts';
import * as VueRouter from 'vue-router'
import { createPinia } from 'pinia'
import { initServiceWorker } from '../../utils/service-worker.ts';
import { initGlobalErrorReporting, vueErrorHandler } from '../../lib/reporting/index.ts';

import App from '../../App.vue'

// taklab: vision lab on its own page (/lab), opened from the map menu in the "cloudtak-lab" tab.
// Kept apart from /analysis: no component from components/VideoAnalysis is used here.
initServiceWorker();
initGlobalErrorReporting();

const router = VueRouter.createRouter({
    history: VueRouter.createWebHistory(),
    routes: [
        {
            path: '/lab',
            component: () => import('../../components/VisionLab/LabApp.vue'),
            children: [{
                path: '',
                name: 'lab-runs',
                component: () => import('../../components/VisionLab/LabRuns.vue'),
            },{
                path: 'new',
                name: 'lab-new',
                component: () => import('../../components/VisionLab/LabNew.vue'),
            },{
                path: 'templates',
                name: 'lab-templates',
                component: () => import('../../components/VisionLab/LabTemplates.vue'),
            },{
                path: 'snapshots',
                name: 'lab-snapshots',
                component: () => import('../../components/VisionLab/LabSnapshots.vue'),
            },
            {
                path: 'snapshots/:id(\\d+)',
                name: 'lab-snapshot',
                component: () => import('../../components/VisionLab/LabSnapshot.vue'),
            },
            {
                // query: a, b (run ids); before :id so "compare" is not read as a number
                path: 'compare',
                name: 'lab-compare',
                component: () => import('../../components/VisionLab/LabCompare.vue'),
            },{
                path: ':id(\\d+)',
                name: 'lab-run',
                component: () => import('../../components/VisionLab/LabRun.vue'),
            }]
        },
        { path: '/:catchAll(.*)', redirect: '/lab' },
    ]
});

const app = createApp(App);
app.use(i18n);
const pinia = createPinia()
app.config.errorHandler = vueErrorHandler;
app.use(router);
app.use(pinia);
app.mount('#app');
