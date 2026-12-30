import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('client can start with either DSH namespace separator', () => {
  let plugin;
  const load = entry => { plugin = entry.factory(() => ({})); };
  runInNewContext(read('lib/client.js'), { window: { __ModuleLoader__: { load } } });
  const common = ['slots', 'locale', 'workspaces', 'sessions', 'uiWorkspace', 'layout', 'remote'];
  for (const service of ['remote.schedule', 'remote:schedule']) {
    const services = new Set([...common, service]);
    assert.deepEqual([...plugin.inject].filter(key => !services.has(key)), []);
  }
  const packages = JSON.parse(read('package.json')).dsh.client.inject;
  assert(!packages.includes('@deepseek-ai/dsh-client-ui-context-menu'));
});

test('activation never reads an undeclared session subservice', () => {
  const load = entry => {
    const plugin = entry.factory(() => ({}));
    const list = {};
    let registered;
    const ctx = {
      get uiSession() { throw new Error('undeclared session status'); },
      sessions: { list }, workspaces: { list }, layout: {}, uiWorkspace: {},
      locale: { bind() {} }, effect() {}, inject() {},
      slots: { inject: (_, mount) => mount(), register: def => { registered = def.name; } },
    };
    plugin.apply(ctx);
    assert.equal(registered, 'shell.overlay');
  };
  runInNewContext(read('lib/client.js'), { window: { __ModuleLoader__: { load } } });
});

for (const key of ['remote.schedule', 'remote:schedule']) {
  test(key + ' optional schedule badges recover after reconnect without event forwarding', async () => {
    const sourceFor = runInNewContext(read('src/client.js') + '\nscheduleSourceFor', { react: {}, ui: {}, id: 'test' });
    const remote = { $on() { throw new Error('forwarding disabled'); } };
    let reset;
    let detach;
    const source = sourceFor({
      remote: { $on: remote.$on, get schedule() { throw new Error('undeclared schedule'); } },
      inject: (keys, mount) => { if (keys.includes(key)) detach = mount({ remote }); },
      on: (_, fn) => { reset = fn; return () => { reset = null; }; },
    });
    let changes = 0;
    const stop = source.subscribe(() => changes++);
    assert.equal(source.getSnapshot().records.length, 0);
    remote.schedule = { catalog: async () => ({ ok: true, value: {} }) };
    await reset();
    assert.equal(changes, 0);
    const records = [{ status: 'active', sessionId: 's' }];
    remote.schedule.catalog = async () => ({ ok: true, value: records });
    await reset();
    assert.equal(source.getSnapshot().records, records);
    assert.equal(changes, 1);
    detach();
    assert.equal(source.getSnapshot().records.length, 0);
    stop();
    assert.equal(reset, null);
  });
}
