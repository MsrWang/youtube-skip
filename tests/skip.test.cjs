// Exercise the actual content script. Requests are not real input or proof of a skip.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const script = readFileSync(join(__dirname, '..', 'skip.js'), 'utf8');

function page(path = '/watch?v=one', paused = false) {
  const location = new URL(path, 'https://www.youtube.com');
  const visible = { isConnected: true, offsetWidth: 50, offsetHeight: 20, checkVisibility: () => true };
  const video = { ...visible, paused, currentSrc: 'blob:ad', currentTime: 5, duration: 31, readyState: 4 };
  const button = {
    ...visible, innerText: '跳过',
    closest: selector => selector.includes('.ytp-ad-module') ? button : null,
    matches: selector => selector === 'button' || (selector === ':disabled' && button.disabled),
    focus() { document.activeElement = button; },
    blur() { document.activeElement = document.body; },
    getBoundingClientRect: () => ({ left: 15, top: 10, width: 50, height: 20 }),
    contains: node => node === button
  };
  const player = {
    isConnected: true, ad: true, matches: () => player.ad,
    contains: node => node === button,
    querySelectorAll: selector => selector === 'video' ? [video] : [button]
  };
  const listeners = new Map(), capture = new Map();
  const window = {
    addEventListener(event, fn) { capture.set(event, fn); },
    removeEventListener(event, fn) { if (capture.get(event) === fn) capture.delete(event); }
  };
  const body = { matches: () => false };
  const document = {
    body, activeElement: body,
    getElementById: id => id === 'movie_player' ? player : null,
    elementFromPoint: () => button, hasFocus: () => false,
    addEventListener: (event, fn) => listeners.set(event, fn)
  };
  const requests = [], reports = [];
  let now = 0, poll, interval, receive, reply;
  const runtime = {
    id: 'test', onMessage: { addListener(fn) { receive = fn; } },
    async sendMessage(msg) {
      if (msg.kind === 'result') { reports.push(msg); return; }
      requests.push(msg);
      return new Promise((resolve, reject) => {
        reply = value => value instanceof Error ? reject(value) : resolve(value);
      });
    }
  };
  runInNewContext(script, {
    chrome: { runtime }, document, window,
    location, URLSearchParams, innerWidth: 900, innerHeight: 600, getComputedStyle: () => ({}),
    performance: { now: () => now },
    setInterval(fn, ms) { poll = fn; interval = ms; },
    setTimeout(fn, ms) { now += ms; video.currentTime += ms / 1000; fn(); }
  });
  return {
    button, video, player, location, reports, requests, document,
    tick(n = 1) { for (let i = 0; i < n; i++) { now += interval; poll(); } },
    measure(arm = false) {
      let point;
      receive({ kind: 'measure', arm, job: requests.at(-1).job }, { id: runtime.id }, value => { point = value; });
      return point;
    },
    async finish(result) {
      reply(result);
      // Drain the response and its finally handler before advancing the virtual clock.
      await new Promise(setImmediate);
    },
    enter(type = 'keydown', target = document.activeElement) {
      let blocked = false;
      capture.get(type)?.({ type, key: 'Enter', target, isTrusted: true,
        preventDefault() { blocked = true; }, stopImmediatePropagation() {} });
      return !blocked;
    },
    click(isTrusted = true, target = button, path = [target, player], detail = 1) {
      const event = { isTrusted, detail, composedPath: () => path };
      capture.get('click')?.(event);
      listeners.get('click')(event);
    }
  };
}

const cancelled = { status: 'changed', retryable: true };

function betweenChecks() {
  const p = page('/');
  p.location.href = 'https://www.youtube.com/watch?v=one';
  p.button.innerText = '5 秒后跳过';
  p.tick();
  p.button.innerText = '跳过';
  return p;
}

test('a manual skip before the first eligible poll consumes this ad even across a watch ID change', () => {
  const p = betweenChecks();
  p.click();
  p.tick();
  p.location.search = '?v=two';
  p.tick(5);
  assert.equal(p.requests.length, 0);
  assert.equal(p.reports.length, 0);
  p.video.currentSrc = 'blob:next-ad';
  p.tick();
  assert.deepEqual(p.requests.map(m => m.videoId), ['two']);
});

for (const paused of [false, true]) {
  test('navigation before the first manual click keeps the old ad identity, paused=' + paused, () => {
    const p = betweenChecks();
    p.location.search = '?v=two';
    p.video.paused = paused;
    p.click();
    p.video.paused = false;
    p.tick(5);
    assert.equal(p.requests.length, 0);
    p.video.currentSrc = 'blob:next-ad';
    p.tick(4);
    assert.deepEqual(p.requests.map(m => m.videoId), ['two']);
    assert.ok(p.measure());
  });
}

for (const [name, change] of [
  ['not ready', v => { v.readyState = 0; }],
  ['temporarily hidden', v => { v.offsetWidth = 0; }],
  ['hidden and paused', v => { v.offsetWidth = 0; v.paused = true; }],
  ['source missing', v => { v.currentSrc = ''; }]
]) {
  test('recovering a media sample after a manual skip does not rearm the ad: ' + name, () => {
    const p = betweenChecks();
    change(p.video);
    p.click();
    p.button.disabled = true;
    p.tick();
    p.button.disabled = false;
    Object.assign(p.video, { readyState: 4, offsetWidth: 50, paused: false, currentSrc: 'blob:ad' });
    p.tick(5);
    assert.equal(p.requests.length, 0);
    p.video.currentSrc = 'blob:next-ad';
    p.tick();
    assert.equal(p.requests.length, 1);
  });
}

test('with no sample at all, the first readable source must not cause another click', () => {
  const p = page('/');
  p.location.href = 'https://www.youtube.com/watch?v=one';
  p.video.readyState = 0;
  p.click();
  p.button.disabled = true;
  p.tick();
  p.video.readyState = 4;
  p.button.disabled = false;
  p.tick(5);
  assert.equal(p.requests.length, 0);
  p.video.currentSrc = 'blob:next-ad';
  p.tick();
  assert.equal(p.requests.length, 1);
});

test('a paused ad keeps its identity before the first request', () => {
  const p = page('/watch?v=one', true);
  assert.equal(p.requests.length, 0);
  p.location.search = '?v=two';
  p.click();
  p.video.paused = false;
  p.tick(3);
  assert.equal(p.requests.length, 0);
  p.video.currentSrc = 'blob:second-ad';
  p.tick();
  assert.deepEqual(p.requests.map(m => m.videoId), ['two']);
});

test('use the second countdown when the second manual click has no live sample', () => {
  const p = betweenChecks();
  p.click();
  p.button.disabled = true;
  p.video.currentSrc = 'blob:second-ad';
  p.tick(4);
  p.button.disabled = false;
  p.video.readyState = 0;
  p.click();
  p.video.readyState = 4;
  p.tick(4);
  assert.equal(p.requests.length, 0);
});

test('a countdown that ended off the watch page cannot identify another manual click', () => {
  const p = betweenChecks();
  p.location.href = 'https://www.youtube.com/';
  p.player.ad = false;
  p.tick(3);
  p.location.href = 'https://www.youtube.com/watch?v=next';
  p.player.ad = true;
  p.video.currentSrc = 'blob:second-ad';
  p.video.readyState = 0;
  p.click();
  p.video.readyState = 4;
  p.tick(4);
  assert.equal(p.requests.length, 0);
});

test('clicking a child of Skip counts, and leaving ad mode clears that manual skip', () => {
  const p = betweenChecks();
  const icon = {};
  p.click(true, icon, [icon, p.button, p.player]);
  p.tick(4);
  assert.equal(p.requests.length, 0);
  p.player.ad = false;
  p.tick();
  p.player.ad = true;
  p.tick();
  assert.equal(p.requests.length, 1);
});

for (const [name, click] of [
  ['synthetic click', p => p.click(false)],
  ['video click', p => p.click(true, p.video)],
  ['disabled button', p => { p.button.disabled = true; p.click(); p.button.disabled = false; }],
  ['countdown', p => { p.button.innerText = '1 秒后跳过'; p.click(); p.button.innerText = '跳过'; }],
  ['non-ad player', p => { p.player.ad = false; p.click(); p.player.ad = true; }]
]) {
  test('before polling, do not suppress a real skip after a ' + name, () => {
    const p = betweenChecks();
    click(p);
    p.tick(3);
    assert.equal(p.requests.length, 1);
    assert.ok(p.measure());
  });
}

for (const inFlight of [false, true]) {
  test('manual skip while paused survives a disabled button, in-flight=' + inFlight, async () => {
    const p = inFlight ? page() : betweenChecks();
    p.video.paused = true;
    p.click();
    if (inFlight) await p.finish(cancelled);
    p.button.disabled = true;
    p.tick();
    p.button.disabled = p.video.paused = false;
    p.tick(5);
    assert.equal(p.requests.length, inFlight ? 1 : 0);
  });
}

test('a click on the lingering ad must not consume the incoming video', async () => {
  const p = page();
  p.location.search = '?v=two';
  p.click();
  await p.finish(cancelled);
  p.tick();
  assert.equal(p.requests.length, 1);
  p.video.currentSrc = 'blob:second-ad';
  p.tick();
  assert.deepEqual(p.requests.map(m => m.videoId), ['one', 'two']);
});

test('a trusted click without a timing sample cannot prove an early end', async () => {
  const p = page('/');
  p.video.duration = NaN;
  p.location.href = 'https://www.youtube.com/watch?v=one';
  p.tick();
  assert.ok(p.measure(true)?.armed);
  assert.ok(p.enter());
  p.click(true, p.button, [p.button, p.player], 0);
  p.player.ad = false;
  p.button.isConnected = false;
  p.video.paused = false;
  await p.finish({ status: 'sent' });
  assert.match(p.reports[0].text, /未取得广告计时 · 未确认提前结束/);
  assert.doesNotMatch(p.reports[0].text, /已自动跳过/);
});

test('home to watch, then leave the page while a request is pending', async () => {
  const p = page('/');
  p.tick();
  assert.equal(p.requests.length, 0);
  p.location.href = 'https://www.youtube.com/watch?v=one';
  p.tick();
  assert.equal(p.requests[0].videoId, 'one');
  assert.ok(p.measure());
  p.location.href = 'https://www.youtube.com/';
  assert.equal(p.measure(), null);
  await p.finish(cancelled);
  p.tick(6);
  assert.equal(p.requests.length, 1);
  assert.equal(p.reports.length, 0);
});

test('switching videos invalidates the old job and allows a new one', async () => {
  const p = page();
  p.location.search = '?v=two';
  assert.equal(p.measure(), null);
  await p.finish(cancelled);
  p.video.currentSrc = 'blob:next-ad';
  p.tick();
  assert.deepEqual(p.requests.map(m => m.videoId), ['one', 'two']);
  assert.ok(p.measure());
});

for (const [name, reply] of [
  ['sent', { status: 'sent' }],
  ['unknown delivery', undefined],
  ['pre-input failure', cancelled]
]) {
  test('a different watch ID must not rearm a lingering ad after ' + name, async () => {
    const p = page();
    await p.finish(reply);
    p.location.search = '?v=two';
    p.video.currentTime += 0.4;
    p.tick(5);
    assert.equal(p.requests.length, 1);
    p.video.currentSrc = 'blob:next-ad';
    p.tick();
    assert.deepEqual(p.requests.map(m => m.videoId), ['one', 'two']);
    assert.ok(p.measure());
  });
}

test('switching IDs with no initial media sample is not evidence of a new ad', () => {
  const p = page('/');
  p.location.href = 'https://www.youtube.com/watch?v=one';
  p.video.readyState = 0;
  p.click();
  p.location.search = '?v=two';
  p.video.readyState = 4;
  p.tick(5);
  assert.equal(p.requests.length, 0);
});

test('an ad without a manual click can be armed after playback resumes', () => {
  const p = page('/watch?v=one', true);
  assert.equal(p.requests.length, 0);
  p.video.paused = false;
  p.tick();
  assert.equal(p.requests.length, 1);
  assert.ok(p.measure(true)?.armed);
});

for (const retry of [false, true]) {
  test('manual click cancels in-flight ' + (retry ? 'retry' : 'first request'), async () => {
    const p = page();
    if (retry) {
      await p.finish(cancelled);
      p.tick(3);
    }
    const expected = retry ? 2 : 1;
    assert.equal(p.requests.length, expected);
    assert.ok(p.measure());
    p.click(); // The player may leave the same button visible for a short time.
    assert.equal(p.measure(), null);
    await p.finish(cancelled);
    p.tick(6);
    assert.equal(p.requests.length, expected);
  });
}

test('a late pre-input failure cannot rearm a manually clicked button', async () => {
  const p = page();
  p.click(true, p.video);
  await p.finish({ status: 'unavailable', retryable: true });
  p.tick(6);
  assert.equal(p.requests.length, 1);
});

for (const trusted of [true, false]) {
  test('only a trusted click followed by content progress confirms a skip, trusted=' + trusted, async () => {
    const p = page();
    assert.ok(p.measure(true)?.armed);
    assert.ok(p.enter());
    p.click(trusted, p.button, [p.button, p.player], 0);
    p.player.ad = false;
    p.button.isConnected = false;
    p.video.currentTime = 0;
    p.video.duration = 240;
    await p.finish({ status: 'sent' });
    assert.equal(p.reports.length, 1);
    assert.equal(p.reports[0].text.includes('已自动跳过'), trusted);
    assert.equal(p.requests.length, 1);
  });
}

for (const observe of ['poll', 'measure']) {
  test('leaving and returning cannot revive an in-flight job observed by ' + observe, async () => {
    const p = page();
    const watch = p.location.href;
    p.location.href = 'https://www.youtube.com/';
    if (observe === 'poll') p.tick();
    else assert.equal(p.measure(), null);
    p.location.href = watch;
    assert.equal(p.measure(), null);
    await p.finish(cancelled);
    p.tick(5);
    assert.equal(p.requests.length, 1);
  });
}

test('leaving watch cancels an already scheduled retry, even on return', async () => {
  const p = page();
  await p.finish(cancelled);
  const watch = p.location.href;
  p.location.href = 'https://www.youtube.com/';
  p.tick();
  p.location.href = watch;
  p.tick(5);
  assert.equal(p.requests.length, 1);
});

for (const status of ['changed', 'unavailable']) {
  test('one delayed retry after explicit pre-input failure: ' + status, async () => {
    const p = page();
    await p.finish({ status, retryable: true });
    p.tick(2); // 700 ms, before the 750 ms retry delay.
    assert.equal(p.requests.length, 1);
    p.tick();
    assert.equal(p.requests.length, 2);
    assert.notEqual(p.requests[0].job, p.requests[1].job);
    await p.finish(cancelled);
    p.tick(6);
    assert.equal(p.requests.length, 2);
  });
}

test('playlist URL change cancels stale coordinates but permits a fresh check for the same video', async () => {
  const p = page();
  p.location.searchParams.set('list', 'mix');
  assert.equal(p.measure(), null);
  await p.finish(cancelled);
  p.tick(3);
  assert.equal(p.requests.length, 2);
  assert.ok(p.measure());
  await p.finish({ status: 'sent' });
  p.location.searchParams.set('index', '1');
  p.tick(6);
  assert.equal(p.requests.length, 2);
});

for (const [name, result] of [
  ['sent', { status: 'sent', retryable: true }],
  ['partial input', { status: 'changed', retryable: false }],
  ['no retry flag', { status: 'unavailable' }],
  ['unknown status', { status: 'unknown', retryable: true }],
  ['missing response', undefined],
  ['lost connection', new Error('disconnected')]
]) {
  test('no repeat after ' + name, async () => {
    const p = page();
    await p.finish(result);
    p.tick(6);
    assert.equal(p.requests.length, 1);
  });
}

for (const [name, change] of [
  ['manual click', p => p.click()],
  ['disabled button', p => { p.button.disabled = true; }],
  ['media replacement', p => { p.video.currentSrc = 'blob:other'; }],
  ['paused playback', p => { p.video.paused = true; }]
]) {
  test('cancel retry after ' + name, async () => {
    const p = page();
    await p.finish(cancelled);
    change(p);
    p.tick(6);
    assert.equal(p.requests.length, 1);
  });
}

test('ignore normal content and countdown, then request only the available button', () => {
  const p = page('/');
  p.location.href = 'https://www.youtube.com/watch?v=one';
  p.player.ad = false;
  p.tick();
  p.player.ad = true;
  p.button.innerText = '5 秒后跳过';
  p.tick();
  assert.equal(p.requests.length, 0);
  p.button.innerText = '跳过';
  p.tick(5);
  assert.equal(p.requests.length, 1);
  assert.equal(p.requests[0].kind, 'activate');
});

for (const [name, change] of [
  ['manual click', p => p.click()],
  ['button removed', p => { p.click(); p.button.isConnected = false; }],
  ['button disabled', p => { p.click(); p.button.disabled = true; }],
  ['focus moved', p => { p.document.activeElement = p.document.body; }],
  ['media changed', p => { p.video.currentSrc = 'blob:other'; }],
  ['paused', p => { p.video.paused = true; }],
  ['navigated', p => { p.location.search = '?v=other'; }]
]) {
  test('cancel at delivery after final authorization: ' + name, async () => {
    const p = page();
    assert.ok(p.measure(true)?.armed);
    change(p);
    assert.equal(p.enter(), false);
    assert.equal(p.enter('keypress'), false);
    assert.equal(p.enter('keyup'), false);
    p.player.ad = false;
    p.button.isConnected = false;
    p.video.paused = false;
    await p.finish({ status: 'sent' });
    assert.ok(p.reports.every(r => !r.text.includes('已自动跳过')));
    assert.equal(p.requests.length, 1);
    assert.equal(p.enter(), true); // No guard remains after the reply.
    assert.equal(p.enter('keyup'), true);
  });
}

for (const key of [true, false]) {
  test('a pointer click is not an automatic result, Enter seen=' + key, async () => {
    const p = page();
    assert.ok(p.measure(true)?.armed);
    if (key) assert.ok(p.enter());
    p.click();
    p.player.ad = false;
    p.button.isConnected = false;
    await p.finish({ status: 'sent' });
    assert.doesNotMatch(p.reports[0].text, /已自动跳过/);
  });
}

test('do not arm while the user is typing or focus a non-native control', () => {
  const p = page();
  const field = { matches: () => true };
  p.document.activeElement = field;
  assert.equal(p.measure(true), null);
  assert.equal(p.document.activeElement, field);
  p.document.activeElement = p.document.body;
  p.button.matches = () => false;
  assert.equal(p.measure(true), null);
  assert.equal(p.document.activeElement, p.document.body);
});

test('defer while editing without consuming the next safe opportunity', () => {
  const p = betweenChecks();
  p.document.activeElement = { isContentEditable: true };
  p.tick(5);
  assert.equal(p.requests.length, 0);
  p.document.activeElement = p.document.body;
  p.tick();
  assert.equal(p.requests.length, 1);
});

test('do not release Enter in a field selected by the page on activation', async () => {
  const p = page();
  assert.ok(p.measure(true)?.armed);
  assert.ok(p.enter());
  p.click(true, p.button, [p.button, p.player], 0);
  const field = { isContentEditable: true };
  p.document.activeElement = field;
  assert.equal(p.enter('keyup'), false);
  await p.finish({ status: 'sent' });
  assert.equal(p.document.activeElement, field);
  assert.ok(p.enter('keyup'));
});
