import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";
import "../extension/shared.js";

const source = await readFile(new URL("../extension/content.js", import.meta.url), "utf8");

async function playerFixture() {
  const timers = new Map();
  let sequence = 0;
  let listener;
  let observer;
  const players = Array.from({ length: 2 }, (_, index) => ({
    isConnected: true, shown: true, width: 320, height: 180,
    playbackRate: 1.25, defaultPlaybackRate: 1,
    currentSrc: "clip-" + index, readyState: 1,
    checkVisibility() { return this.shown; },
    getBoundingClientRect() { return { width: this.width, height: this.height }; },
    getAttribute() { return null; },
    addEventListener() {}
  }));
  const document = {
    querySelectorAll(selector) { return selector === "video" ? players : []; }
  };
  const window = { addEventListener() {} };
  window.top = window;
  const chrome = {
    runtime: {
      id: "fixture", getURL: path => "chrome-extension://fixture/" + path,
      sendMessage: async () => ({}),
      onMessage: { addListener(callback) { listener = callback; } }
    },
    storage: {
      sync: { get: async () => ({ playback: { rate: 2 } }) },
      onChanged: { addListener() {} }
    }
  };
  vm.runInNewContext(source, {
    CourseAssistant, document, window, chrome,
    location: { href: "https://www.icourse163.org/course", protocol: "https:" },
    HTMLElement: class {},
    MutationObserver: class {
      constructor(callback) { observer = callback; }
      observe() {}
      disconnect() {}
    },
    setTimeout(callback) { const id = ++sequence; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); }
  });
  await Promise.resolve();
  function refresh() {
    observer();
    for (const [id, callback] of [...timers]) {
      timers.delete(id);
      callback();
    }
  }
  function select(id) {
    listener({ action: "mediaSelect", id },
      { id: "fixture", url: "chrome-extension://fixture/worker.js" }, () => {});
  }
  refresh();
  return { players, refresh, select };
}

for (const [name, hide] of [
  ["隐藏", video => { video.shown = false; }],
  ["尺寸归零", video => { video.width = 0; }],
  ["移除", video => { video.isConnected = false; }]
]) {
  test("播放器" + name + "后恢复原速，切换播放器不会遗留倍速", async () => {
    const { players: [first, second], refresh, select } = await playerFixture();
    select("1");
    assert.equal(first.playbackRate, 2);
    assert.equal(first.defaultPlaybackRate, 2);
    hide(first);
    refresh();
    assert.equal(first.playbackRate, 1.25);
    assert.equal(first.defaultPlaybackRate, 1);
    select("2");
    assert.equal(second.playbackRate, 2);
    first.shown = true;
    first.width = 320;
    first.isConnected = true;
    refresh();
    assert.equal(first.playbackRate, 1.25);
    select("1");
    assert.equal(first.playbackRate, 2);
    assert.equal(second.playbackRate, 1.25);
    select(null);
    assert.equal(first.playbackRate, 1.25);
    assert.equal(first.defaultPlaybackRate, 1);
  });
}
