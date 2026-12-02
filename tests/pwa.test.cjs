const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const pwaSource = fs.readFileSync(path.join(__dirname, '..', 'pwa.js'), 'utf8');

function createPwa(protocol = 'https:') {
  const windowHandlers = {};
  const buttonHandlers = {};
  const button = {
    hidden: true,
    addEventListener(type, handler) { buttonHandlers[type] = handler; },
  };
  const registered = [];
  const window = {
    addEventListener(type, handler) { windowHandlers[type] = handler; },
  };
  const navigator = {
    serviceWorker: {
      register(path) {
        registered.push(path);
        return Promise.resolve({});
      },
    },
  };

  vm.runInNewContext(pwaSource, {
    window,
    navigator,
    location: { protocol },
    document: { getElementById() { return button; } },
  });

  return { button, buttonHandlers, registered, windowHandlers };
}

test('install button follows the browser install prompt lifecycle', async () => {
  const app = createPwa();
  let prevented = false;
  let promptCount = 0;
  app.windowHandlers.beforeinstallprompt({
    preventDefault() { prevented = true; },
    prompt() { promptCount++; },
    userChoice: Promise.resolve({ outcome: 'accepted' }),
  });

  assert.equal(prevented, true);
  assert.equal(app.button.hidden, false);
  await app.buttonHandlers.click();
  assert.equal(promptCount, 1);
  assert.equal(app.button.hidden, true);

  app.windowHandlers.appinstalled();
  await app.buttonHandlers.click();
  assert.equal(promptCount, 1, 'a consumed prompt cannot be reopened');
});

test('service worker registers outside file URLs', async () => {
  const webApp = createPwa('https:');
  webApp.windowHandlers.load();
  await Promise.resolve();
  assert.deepEqual(webApp.registered, ['./sw.js']);

  const fileApp = createPwa('file:');
  assert.equal(fileApp.windowHandlers.load, undefined);
  assert.deepEqual(fileApp.registered, []);
});
