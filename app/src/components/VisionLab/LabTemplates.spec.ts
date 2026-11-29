import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const std = vi.fn();
vi.mock('../../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));

import LabTemplates from './LabTemplates.vue';
import i18n from '../../i18n.ts';

describe('LabTemplates', () => {
    beforeEach(() => {
        std.mockReset();
        (i18n.global.locale as unknown as { value: string }).value = "pl";
    });

    it('adds a template from pasted JSON and shows the refused block by name', async () => {
        std.mockImplementation(async (url: string, init?: { method?: string }) => {
            if (url === '/api/vision/lab/templates' && !init?.method) return { templates: [], worker_templates: [] };
            throw new Error('Szablon odrzucony. krok „hook”: blok roboflow_core/webhook_sink niedozwolony');
        });
        const w = mount(LabTemplates, { global: { plugins: [i18n] } });
        await flushPromises();
        await w.get('[data-testid="lab-template-name"]').setValue('zly');
        await w.get('[data-testid="lab-template-json"]').setValue('{"steps":[{"type":"roboflow_core/webhook_sink@v1","name":"hook"}]}');
        await w.get('[data-testid="lab-template-save"]').trigger('click');
        await flushPromises();
        expect(std).toHaveBeenLastCalledWith('/api/vision/lab/templates', { method: 'POST', body: {
            name: 'zly', description: '', definition: { steps: [{ type: 'roboflow_core/webhook_sink@v1', name: 'hook' }] },
            params_schema: {} } });
        expect(w.text()).toContain('webhook_sink');
    });

    it('refuses JSON that does not parse without calling the API', async () => {
        std.mockResolvedValue({ templates: [], worker_templates: [] });
        const w = mount(LabTemplates, { global: { plugins: [i18n] } });
        await flushPromises();
        await w.get('[data-testid="lab-template-name"]').setValue('x');
        await w.get('[data-testid="lab-template-json"]').setValue('{nie json');
        await w.get('[data-testid="lab-template-save"]').trigger('click');
        await flushPromises();
        expect(std).toHaveBeenCalledTimes(1);
        expect(w.text()).toContain('JSON');
    });

    it('built-in templates cannot be deleted', async () => {
        std.mockResolvedValue({ templates: [{ id: 2, engine: 'inference', name: 'rfdetr', description: '', definition: {},
            params_schema: {}, builtin: true, created_by: 'system', created_at: null }], worker_templates: [] });
        const w = mount(LabTemplates, { global: { plugins: [i18n] } });
        await flushPromises();
        expect(w.find('[data-testid="lab-template-delete-2"]').exists()).toBe(false);
    });
});

describe('vision lab stays apart from /analysis', () => {
    it('imports nothing from components/VideoAnalysis', () => {
        const dir = join(__dirname);
        for (const f of readdirSync(dir).filter((n) => n.endsWith('.vue') || n.endsWith('.ts'))) {
            expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(/VideoAnalysis\//);
        }
    });
});
