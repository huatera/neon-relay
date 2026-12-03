const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const gameSource = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');

function createGame() {
  let clock = 0;
  const frames = [];
  const windowHandlers = {};
  const documentHandlers = {};
  const context = new Proxy({
    createLinearGradient() { return { addColorStop() {} }; },
  }, {
    get(target, key) {
      if (!(key in target)) target[key] = () => {};
      return target[key];
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });

  function element() {
    const item = {
      textContent: '', innerHTML: '', style: {}, dataset: {}, handlers: {},
      classes: new Set(), attributes: {},
      addEventListener(type, handler) { this.handlers[type] = handler; },
      setAttribute(name, value) { this.attributes[name] = value; },
      getBoundingClientRect() { return { width: 800, height: 500 }; },
      getContext() { return context; },
    };
    item.classList = {
      add(name) { item.classes.add(name); },
      remove(name) { item.classes.delete(name); },
    };
    return item;
  }

  const ids = {};
  for (const id of [
    'game', 'canvas-wrap', 'overlay', 'start-button', 'button-label',
    'overlay-title', 'overlay-eyebrow', 'overlay-description', 'score',
    'cores', 'best-score', 'status', 'pause-button', 'sound-button',
  ]) ids[id] = element();
  ids['pause-button'].attributes['aria-label'] = '暂停游戏';

  const document = {
    hidden: false,
    addEventListener(type, handler) { documentHandlers[type] = handler; },
    querySelector(selector) { return ids[selector.slice(1)]; },
    querySelectorAll() { return []; },
  };
  const window = {
    devicePixelRatio: 1,
    addEventListener(type, handler) { windowHandlers[type] = handler; },
  };
  const instrumentedSource = gameSource.replace(
    '  let lastFrame = 0;',
    '  window.__gameTest = { state, asteroids, keys, particles, player };\n  let lastFrame = 0;',
  );

  vm.runInNewContext(instrumentedSource, {
    window,
    document,
    localStorage: { getItem() { return '0'; }, setItem() {} },
    performance: { now() { return clock; } },
    requestAnimationFrame(callback) { frames.push(callback); },
    Math,
    Number,
    Set,
    String,
  });

  function step(now) {
    clock = now;
    const frame = frames.shift();
    assert.ok(frame, 'animation frame was scheduled');
    frame(now);
  }

  return {
    document,
    documentHandlers,
    ids,
    step,
    windowHandlers,
    game: window.__gameTest,
  };
}

test('background pause preserves the run and clears held controls', () => {
  const app = createGame();
  app.step(16);
  app.ids['start-button'].handlers.click();
  for (let time = 32; time <= 1032; time += 16) app.step(time);

  const { state, asteroids, keys, player } = app.game;
  assert.equal(state.mode, 'playing');
  assert.ok(state.score > 0);
  assert.ok(asteroids.length > 0);

  app.windowHandlers.keydown({ key: 'ArrowRight', repeat: false, preventDefault() {} });
  const playerX = player.x;
  app.document.hidden = true;
  app.documentHandlers.visibilitychange();

  assert.equal(state.mode, 'paused');
  assert.equal(keys.size, 0);
  const pausedScore = state.score;
  const pausedScene = asteroids.map(({ x, y, r }) => ({ x, y, r }));

  for (let time = 1048; time <= 2040; time += 16) app.step(time);
  assert.equal(state.score, pausedScore);
  assert.deepEqual(asteroids.map(({ x, y, r }) => ({ x, y, r })), pausedScene);

  app.document.hidden = false;
  app.documentHandlers.visibilitychange();
  assert.equal(state.mode, 'paused', 'becoming visible does not auto-resume');
  app.ids['start-button'].handlers.click();
  app.step(2056);

  assert.equal(state.mode, 'playing');
  assert.ok(state.score > pausedScore);
  assert.equal(player.x, playerX, 'a lost keyup does not leave movement stuck');
  assert.ok(asteroids.some((asteroid, index) => asteroid.y !== pausedScene[index]?.y));
});

test('holding P or Escape does not repeatedly toggle pause', () => {
  const app = createGame();
  app.ids['start-button'].handlers.click();

  app.windowHandlers.keydown({ key: 'p', repeat: false, preventDefault() {} });
  assert.equal(app.game.state.mode, 'paused');
  app.windowHandlers.keydown({ key: 'p', repeat: true, preventDefault() {} });
  app.windowHandlers.keydown({ key: 'Escape', repeat: true, preventDefault() {} });
  assert.equal(app.game.state.mode, 'paused');

  app.windowHandlers.keydown({ key: 'Escape', repeat: false, preventDefault() {} });
  assert.equal(app.game.state.mode, 'playing');
});

test('holding Enter does not restart a finished run repeatedly', () => {
  const app = createGame();
  const { state, asteroids } = app.game;
  state.mode = 'over';
  state.score = 4321;
  state.cores = 4;
  asteroids.push({ x: 20, y: 30, r: 8 });

  app.windowHandlers.keydown({ key: 'Enter', repeat: true, preventDefault() {} });
  assert.equal(state.mode, 'over');
  assert.equal(state.score, 4321);
  assert.equal(state.cores, 4);
  assert.equal(asteroids.length, 1);

  app.windowHandlers.keydown({ key: 'Enter', repeat: false, preventDefault() {} });
  assert.equal(state.mode, 'playing');
  assert.equal(state.score, 0);
  assert.equal(asteroids.length, 0);
});

test('pause button label follows its current action', () => {
  const app = createGame();
  const button = app.ids['pause-button'];
  assert.equal(button.attributes['aria-label'], '暂停游戏');

  app.ids['start-button'].handlers.click();
  button.handlers.click();
  assert.equal(app.game.state.mode, 'paused');
  assert.equal(button.attributes['aria-label'], '继续游戏');

  button.handlers.click();
  assert.equal(app.game.state.mode, 'playing');
  assert.equal(button.attributes['aria-label'], '暂停游戏');
});

test('game-over effects finish while the scene and score stay frozen', () => {
  const app = createGame();
  app.step(16);
  app.ids['start-button'].handlers.click();
  const { state, asteroids, particles, player } = app.game;
  state.score = 123;
  asteroids.push({ x: player.x, y: player.y, r: 20, rot: 0, spin: 0, extra: 0 });

  app.step(32);
  assert.equal(state.mode, 'over');
  const finalScore = state.score;
  assert.ok(finalScore >= 123);
  assert.ok(particles.length > 0);
  const particlePosition = { x: particles[0].x, y: particles[0].y };
  const asteroidY = asteroids[0].y;
  const shake = state.shake;

  app.step(48);

  assert.notDeepEqual({ x: particles[0].x, y: particles[0].y }, particlePosition);
  assert.equal(asteroids[0].y, asteroidY);
  assert.equal(state.score, finalScore);
  assert.ok(state.shake < shake);
});
