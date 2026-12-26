import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  actionIndex,
  addEntry,
  addRow,
  applyAction,
  boot,
  changeAction,
  createRow,
  createState,
  formatClock,
  implementAction,
  loadState,
  nextAction,
  padTime,
  pageStorage,
  paint,
  parseMainEventTime,
  registerWorker,
  rowButtons,
  saveState,
  scheduleRows,
  startTime,
  STORAGE_KEY,
} from "../itinerary.js";

/**
 * @param {string} [tag]
 * @returns {any}
 */
function createElement(tag = "div") {
  /** @type {any} */
  const node = {
    value: "",
    innerText: "",
    textContent: "",
    id: "",
    className: "",
    type: "",
    style: { visibility: "" },
    children: [],
    parent: null,
    attributes: {},
    listeners: {},
    /**
     * @param {any} child
     */
    appendChild(child) {
      child.parent = node;
      node.children.push(child);
      node.textContent = "";
      return child;
    },
    /**
     * @param {...any} nodes
     */
    replaceChildren(...nodes) {
      node.children = [];
      node.textContent = "";
      for (const child of nodes) {
        node.appendChild(child);
      }
    },
    /**
     * @param {string} name
     * @param {string} value
     */
    setAttribute(name, value) {
      node.attributes[name] = value;
      if (name === "id") {
        node.id = value;
      }
    },
    /**
     * @param {string} name
     */
    getAttribute(name) {
      if (name === "id" && node.id) {
        return node.id;
      }
      return Object.hasOwn(node.attributes, name) ? node.attributes[name] : null;
    },
    /**
     * @param {string} type
     * @param {(event: { target: any }) => void} listener
     */
    addEventListener(type, listener) {
      (node.listeners[type] ??= []).push(listener);
    },
    /**
     * @param {string} selector
     */
    closest(selector) {
      if (selector === "[data-index]" && node.getAttribute("data-index") !== null) {
        return node;
      }
      return node.parent ? node.parent.closest(selector) : null;
    },
  };
  node.setAttribute("data-tag", tag);
  return node;
}

/**
 * @param {Record<string, string>} [values]
 */
function createDocument(values = {}) {
  /** @type {Record<string, any>} */
  const fields = {};
  for (const id of [
    "eventName",
    "eventTime",
    "addEventButton",
    "promtTime",
    "changeActionButton",
    "time",
    "timeTable",
  ]) {
    fields[id] = createElement(id === "timeTable" ? "table" : "div");
    fields[id].id = id;
    fields[id].value = values[id] ?? "";
  }
  fields.addEventButton.innerText = "Add Event";
  fields.promtTime.innerText = "When is your event?";
  fields.changeActionButton.innerText = "remove";
  return {
    fields,
    /**
     * @param {string} id
     */
    getElementById(id) {
      return fields[id];
    },
    /**
     * @param {string} tag
     */
    createElement,
  };
}

/**
 * @param {any} node
 * @returns {string}
 */
function collectText(node) {
  if (node.children.length === 0) {
    return node.textContent;
  }
  return node.children.map((/** @type {any} */ child) => collectText(child)).join(" ");
}

/**
 * @param {any} node
 * @param {any} [target]
 */
function click(node, target = node) {
  for (const listener of node.listeners.click ?? []) {
    listener({ target });
  }
}

/**
 * @returns {{ store: Map<string, string>, storage: { getItem: (key: string) => string | null, setItem: (key: string, value: string) => void } }}
 */
function memoryStorage() {
  /** @type {Map<string, string>} */
  const store = new Map();
  return {
    store,
    storage: {
      getItem(key) {
        return store.has(key) ? /** @type {string} */ (store.get(key)) : null;
      },
      setItem(key, value) {
        store.set(key, value);
      },
    },
  };
}

/**
 * @param {Date} date
 * @param {number} hour
 * @param {number} minute
 */
function assertHourMinute(date, hour, minute) {
  assert.equal(date.getHours(), hour);
  assert.equal(date.getMinutes(), minute);
  assert.equal(date.getSeconds(), 0);
}

test("padTime and the clock leave hours unpadded", () => {
  assert.equal(padTime(3), "03");
  assert.equal(padTime(10), 10);
  assert.equal(formatClock(new Date(2026, 0, 1, 9, 5, 3)), "9:05:03");
  assert.equal(formatClock(new Date(2026, 0, 1, 0, 0, 0)), "0:00:00");
  assert.equal(formatClock(new Date(2026, 0, 1, 13, 41, 50)), "13:41:50");
});

test("parseMainEventTime keeps the historical hour rules", () => {
  /** @type {string[]} */
  const alerts = [];
  /**
   * @param {string} message
   */
  const notify = (message) => alerts.push(message);

  assertHourMinute(
    /** @type {Date} */ (parseMainEventTime("6:30 pm", notify)),
    18,
    30,
  );
  assertHourMinute(
    /** @type {Date} */ (parseMainEventTime("6:30PM", notify)),
    18,
    30,
  );
  assertHourMinute(
    /** @type {Date} */ (parseMainEventTime("  7:05 am ", notify)),
    7,
    5,
  );
  assertHourMinute(
    /** @type {Date} */ (parseMainEventTime("7:05", notify)),
    7,
    5,
  );
  assertHourMinute(
    /** @type {Date} */ (parseMainEventTime("7:05:30pm", notify)),
    19,
    5,
  );
  assertHourMinute(
    /** @type {Date} */ (parseMainEventTime("6:30 p.m.", notify)),
    6,
    30,
  );

  // 12am is stored as noon, and 12pm rolls to the next midnight.
  assertHourMinute(
    /** @type {Date} */ (parseMainEventTime("12:00 am", notify)),
    12,
    0,
  );
  const noonPm = /** @type {Date} */ (parseMainEventTime("12:30 pm", notify));
  assert.equal(noonPm.getHours(), 0);
  assert.equal(noonPm.getMinutes(), 30);

  assert.equal(parseMainEventTime("dinner", notify), false);
  assert.deepEqual(alerts, ["incorrect time format"]);
  assert.equal(parseMainEventTime("6:", notify), false);
  assert.equal(alerts.length, 1);

  const invalid = /** @type {Date} */ (parseMainEventTime(":30", notify));
  assert.equal(Number.isNaN(invalid.getTime()), true);
});

test("a main event and later tasks count backwards from the event", () => {
  const state = createState();
  /** @type {string[]} */
  const alerts = [];
  assert.equal(
    addEntry(state, "Dinner", "6:30 pm", (message) => alerts.push(message)),
    true,
  );
  assert.equal(state.mainEventName, "Dinner");
  assert.equal(alerts.length, 0);

  assert.equal(
    addEntry(state, "Travel", "45", () => {}),
    true,
  );
  assert.equal(
    addEntry(state, "Brush Teeth", "5", () => {}),
    true,
  );
  assert.equal(
    addEntry(state, "Oops", "soon", () => {}),
    true,
  );
  assert.equal(Number.isNaN(state.taskMinutes[2]), true);

  const main = /** @type {Date} */ (state.mainEventTime);
  const rows = scheduleRows(state);
  assert.ok(rows);
  const travel = new Date(main.getTime() - 45 * 60 * 1000);
  const brush = new Date(main.getTime() - 50 * 60 * 1000);
  assert.equal(rows[0].name, "Travel");
  assert.equal(rows[0].dateTime.getTime(), travel.getTime());
  assert.equal(rows[1].name, "Brush Teeth");
  assert.equal(rows[1].dateTime.getTime(), brush.getTime());
  assert.equal(rows[3].name, "Dinner");
  assert.equal(rows[3].index, 103);

  const doc = createDocument();
  paint(doc, state);
  const buttons = rowButtons(doc.fields.timeTable);
  assert.equal(buttons[0].id, "row0");
  assert.equal(buttons[1].id, "row1");
  assert.equal(buttons[3].id, "row103");
  assert.equal(buttons[0].textContent, "remove");
  assert.equal(buttons[0].style.visibility, "visible");
  assert.match(collectText(doc.fields.timeTable), /Travel/);
  assert.match(collectText(doc.fields.timeTable), /Brush Teeth/);
});

test("failed main-event times do not change the form", () => {
  const doc = createDocument({ eventName: "Dinner", eventTime: "tomorrow" });
  const state = createState();
  /** @type {string[]} */
  const alerts = [];
  addRow(doc, state, (message) => alerts.push(message));
  assert.deepEqual(alerts, ["incorrect time format"]);
  assert.equal(state.mainEventName, "");
  assert.equal(doc.fields.eventName.value, "Dinner");
  assert.equal(doc.fields.eventTime.value, "tomorrow");
  assert.equal(collectText(doc.fields.timeTable), "");
});

test("adding an event clears the inputs and rewrites the prompts", () => {
  const doc = createDocument({ eventName: "Dinner", eventTime: "6:30 pm" });
  const state = createState();
  addRow(doc, state, () => {});
  assert.equal(doc.fields.eventName.value, "");
  assert.equal(doc.fields.eventTime.value, "");
  assert.equal(doc.fields.addEventButton.innerText, "Add Time");
  assert.equal(doc.fields.promtTime.innerText, "How long will it take (min)?");
  assert.match(collectText(doc.fields.timeTable), /Dinner/);
  assert.equal(rowButtons(doc.fields.timeTable)[0].style.visibility, "visible");

  doc.fields.eventName.value = "<b>Travel</b>";
  doc.fields.eventTime.value = "45";
  addRow(doc, state, () => {});
  assert.match(collectText(doc.fields.timeTable), /<b>Travel<\/b>/);
  assert.equal(
    doc.fields.timeTable.children[0].children[0].children[0].textContent,
    "<b>Travel</b>",
  );
});

test("user-typed names stay text and never become HTML", () => {
  const doc = createDocument({
    eventName: '<img src=x onerror=alert(1)>',
    eventTime: "6:30 pm",
  });
  const state = createState();
  addRow(doc, state, () => {});
  const heading = doc.fields.timeTable.children[0].children[0].children[0];
  assert.equal(heading.textContent, '<img src=x onerror=alert(1)>');
  assert.equal(heading.getAttribute("data-tag"), "h2");
  assert.equal(collectText(doc.fields.timeTable).includes("<img"), true);

  const row = createRow(
    doc,
    '"><script>alert(1)</script>',
    new Date(2026, 0, 1, 18, 30, 0),
    0,
    "remove",
    false,
  );
  assert.equal(row.children[0].children[0].textContent, '"><script>alert(1)</script>');
  assert.equal(row.children[2].children[0].getAttribute("data-index"), "0");
});

test("actions cycle remove, down, up, and the main-event button hides", () => {
  assert.equal(nextAction("remove"), "down");
  assert.equal(nextAction("down"), "up");
  assert.equal(nextAction("up"), "remove");

  const doc = createDocument({ eventName: "Dinner", eventTime: "6:30 pm" });
  const state = createState();
  addRow(doc, state, () => {});
  doc.fields.eventName.value = "Travel";
  doc.fields.eventTime.value = "10";
  addRow(doc, state, () => {});

  changeAction(doc, state);
  assert.equal(state.action, "down");
  assert.equal(doc.fields.changeActionButton.innerText, "down");
  const hidden = rowButtons(doc.fields.timeTable).find(
    (/** @type {any} */ button) => button.id === "row101",
  );
  assert.equal(hidden?.style.visibility, "hidden");

  changeAction(doc, state);
  assert.equal(doc.fields.changeActionButton.innerText, "up");
  changeAction(doc, state);
  assert.equal(state.action, "remove");
  const shown = rowButtons(doc.fields.timeTable).find(
    (/** @type {any} */ button) => button.id === "row101",
  );
  assert.equal(shown?.style.visibility, "visible");
});

test("rows move until an edge, and the main event does not move", () => {
  const state = createState();
  addEntry(state, "Dinner", "6:30 pm", () => {});
  addEntry(state, "Travel", "45", () => {});
  addEntry(state, "Brush Teeth", "5", () => {});

  state.action = "down";
  assert.equal(applyAction(state, 0), true);
  assert.deepEqual(state.taskNames, ["Brush Teeth", "Travel"]);
  assert.deepEqual(state.taskMinutes, [5, 45]);
  assert.equal(applyAction(state, 1), false);
  assert.equal(applyAction(state, 102), false);

  state.action = "up";
  assert.equal(applyAction(state, 0), false);
  assert.equal(applyAction(state, 1), true);
  assert.deepEqual(state.taskNames, ["Travel", "Brush Teeth"]);
  assert.equal(applyAction(state, 102), false);

  const doc = createDocument();
  paint(doc, state);
  const before = collectText(doc.fields.timeTable);
  implementAction(doc, state, 0);
  assert.equal(collectText(doc.fields.timeTable), before);
});

test("removing a task recalculates, and removing the event shows undefined", () => {
  const doc = createDocument({ eventName: "Dinner", eventTime: "6:30 pm" });
  const state = createState();
  addRow(doc, state, () => {});
  doc.fields.eventName.value = "Travel";
  doc.fields.eventTime.value = "45";
  addRow(doc, state, () => {});
  doc.fields.eventName.value = "Brush Teeth";
  doc.fields.eventTime.value = "5";
  addRow(doc, state, () => {});

  implementAction(doc, state, 0);
  assert.deepEqual(state.taskNames, ["Brush Teeth"]);
  const main = /** @type {Date} */ (state.mainEventTime);
  const brush = new Date(main.getTime() - 5 * 60 * 1000);
  assert.match(
    collectText(doc.fields.timeTable),
    new RegExp(brush.toLocaleTimeString()),
  );

  implementAction(doc, state, 101);
  assert.equal(state.mainEventName, "");
  assert.equal(state.mainEventTime, "");
  assert.equal(doc.fields.timeTable.textContent, "undefined");
  assert.equal(doc.fields.addEventButton.innerText, "Add Event");
  assert.equal(doc.fields.promtTime.innerText, "When is your event?");
});

test("an empty schedule and a rendered row expose the action label", () => {
  const state = createState();
  assert.equal(scheduleRows(state), undefined);
  const doc = createDocument();
  const row = createRow(
    doc,
    "Dinner",
    new Date(2026, 0, 1, 18, 30, 0),
    100,
    "down",
    true,
  );
  assert.equal(row.children[2].children[0].style.visibility, "hidden");
  assert.equal(row.children[2].children[0].textContent, "down");
});

test("the clock schedules the next tick in half a second", () => {
  const doc = createDocument();
  const moment = new Date(2026, 0, 1, 8, 7, 6);
  /** @type {Array<() => void>} */
  const queued = [];
  startTime(
    doc,
    () => moment,
    (callback, delay) => {
      assert.equal(delay, 500);
      queued.push(callback);
      return 1;
    },
  );
  assert.equal(doc.fields.time.textContent, "8:07:06");
  assert.equal(queued.length, 1);
  queued[0]();
  assert.equal(queued.length, 2);
});

test("saved events survive a reload and ignore blocked or corrupt storage", () => {
  const { store, storage } = memoryStorage();
  const state = createState();
  addEntry(state, "Dinner", "6:30 pm", () => {});
  addEntry(state, "Travel", "45", () => {});
  saveState(state, storage);

  const restored = loadState(storage);
  assert.equal(restored.mainEventName, "Dinner");
  assert.deepEqual(restored.taskNames, ["Travel"]);
  assert.deepEqual(restored.taskMinutes, [45]);
  assert.equal(
    /** @type {Date} */ (restored.mainEventTime).getTime(),
    /** @type {Date} */ (state.mainEventTime).getTime(),
  );

  const empty = createState();
  saveState(empty, storage);
  assert.equal(loadState(storage).mainEventName, "");

  saveState(state, undefined);
  assert.equal(loadState(undefined).mainEventName, "");
  saveState(state);
  assert.equal(loadState().mainEventName, "");

  store.set(STORAGE_KEY, "{");
  assert.equal(loadState(storage).mainEventName, "");
  store.set(STORAGE_KEY, "[]");
  assert.equal(loadState(storage).mainEventName, "");
  store.set(STORAGE_KEY, "null");
  assert.equal(loadState(storage).mainEventName, "");
  store.set(STORAGE_KEY, JSON.stringify({ mainEventName: "" }));
  assert.equal(loadState(storage).mainEventName, "");
  store.set(
    STORAGE_KEY,
    JSON.stringify({ mainEventName: "Dinner", mainEventTime: "" }),
  );
  assert.equal(loadState(storage).mainEventName, "");
  store.set(
    STORAGE_KEY,
    JSON.stringify({ mainEventName: "Dinner", mainEventTime: "nope" }),
  );
  assert.equal(loadState(storage).mainEventName, "");
  store.set(
    STORAGE_KEY,
    JSON.stringify({
      mainEventName: "Dinner",
      mainEventTime: new Date().toISOString(),
    }),
  );
  assert.equal(loadState(storage).mainEventName, "");
  store.set(
    STORAGE_KEY,
    JSON.stringify({
      mainEventName: "Dinner",
      mainEventTime: new Date().toISOString(),
      taskNames: ["Travel"],
      taskMinutes: [],
    }),
  );
  assert.equal(loadState(storage).mainEventName, "");
  store.set(
    STORAGE_KEY,
    JSON.stringify({
      mainEventName: "Dinner",
      mainEventTime: new Date().toISOString(),
      taskNames: [1],
      taskMinutes: [45],
    }),
  );
  assert.equal(loadState(storage).mainEventName, "");

  const blocked = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("full");
    },
  };
  saveState(state, blocked);
  assert.equal(loadState(blocked).mainEventName, "");

  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("denied");
    },
  });
  try {
    assert.equal(pageStorage(), undefined);
  } finally {
    if (original) {
      Object.defineProperty(globalThis, "localStorage", original);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  }
});

test("boot wires the page and ignores a document with no form", () => {
  const originalTimeout = globalThis.setTimeout;
  globalThis.setTimeout = /** @type {typeof setTimeout} */ (
    /** @type {unknown} */ (() => 0)
  );
  try {
  boot();
  boot({ getElementById: () => /** @type {never} */ (null) });

  const { storage } = memoryStorage();
  const doc = createDocument({ eventName: "Dinner", eventTime: "nope" });
  /** @type {string[]} */
  const alerts = [];
  boot(doc, (message) => alerts.push(message), storage);

  click(doc.fields.addEventButton);
  assert.deepEqual(alerts, ["incorrect time format"]);

  doc.fields.eventTime.value = "6:30 pm";
  click(doc.fields.addEventButton);
  assert.equal(doc.fields.addEventButton.innerText, "Add Time");

  click(doc.fields.changeActionButton);
  assert.equal(doc.fields.changeActionButton.innerText, "down");
  click(doc.fields.changeActionButton);
  click(doc.fields.changeActionButton);
  assert.equal(doc.fields.changeActionButton.innerText, "remove");

  doc.fields.eventName.value = "Travel";
  doc.fields.eventTime.value = "15";
  click(doc.fields.addEventButton);
  const travelButton = rowButtons(doc.fields.timeTable)[0];
  click(doc.fields.timeTable, travelButton);
  assert.match(collectText(doc.fields.timeTable), /Dinner/);
  assert.equal(collectText(doc.fields.timeTable).includes("Travel"), false);

  click(doc.fields.timeTable, doc.fields.timeTable);
  click(doc.fields.timeTable, null);

  const restoredDoc = createDocument();
  boot(restoredDoc, () => {}, storage);
  assert.equal(restoredDoc.fields.addEventButton.innerText, "Add Time");
  assert.match(collectText(restoredDoc.fields.timeTable), /Dinner/);

  assert.match(doc.fields.time.textContent, /^\d{1,2}:\d{2}:\d{2}$/);

  const quiet = createDocument();
  boot(quiet);
  click(quiet.fields.changeActionButton);
  assert.equal(quiet.fields.changeActionButton.innerText, "down");
  } finally {
    globalThis.setTimeout = originalTimeout;
  }
});

test("actionIndex reads delegated button clicks", () => {
  const doc = createDocument();
  const row = createRow(
    doc,
    "Dinner",
    new Date(2026, 0, 1, 18, 30, 0),
    4,
    "remove",
    false,
  );
  const button = row.children[2].children[0];
  assert.equal(actionIndex(button), 4);
  assert.equal(actionIndex(null), undefined);
  assert.equal(actionIndex(doc.fields.timeTable), undefined);
  const stray = createElement("button");
  stray.closest = () => stray;
  assert.equal(actionIndex(stray), undefined);
  stray.setAttribute("data-index", "nope");
  assert.equal(actionIndex(stray), undefined);
  const noClosest = createElement("button");
  noClosest.closest = undefined;
  assert.equal(actionIndex(noClosest), undefined);
});

test("registerWorker is optional and swallows failures", () => {
  registerWorker(undefined);
  registerWorker({});
  /** @type {string[]} */
  const registered = [];
  registerWorker({
    serviceWorker: {
      register(url) {
        registered.push(url);
        return Promise.resolve();
      },
    },
  });
  assert.deepEqual(registered, ["sw.js"]);
  registerWorker({
    serviceWorker: {
      register() {
        throw new Error("nope");
      },
    },
  });
});

test("the pages keep the existing URLs and a strict CSP", () => {
  const page = readFileSync("itinerary.html", "utf8");
  const index = readFileSync("index.html", "utf8");
  const worker = readFileSync("sw.js", "utf8");
  const manifest = readFileSync("manifest.webmanifest", "utf8");
  assert.match(page, /assets\/ceruleanBootswatch\.min\.css/);
  assert.match(page, /src="itinerary\.js"/);
  assert.match(page, /id="promtTime"/);
  assert.match(page, /<meta charset="UTF-8"/);
  assert.match(page, /Content-Security-Policy/);
  assert.equal(page.includes("unsafe-inline"), false);
  assert.equal(page.includes("onclick="), false);
  assert.equal(page.includes("onload="), false);
  assert.match(page, /manifest\.webmanifest/);
  assert.match(index, /url=itinerary\.html/);
  assert.match(index, /href="itinerary\.html"/);
  assert.equal(index.includes("target=\"_blank\""), false);
  assert.equal(index.includes("# README"), false);
  assert.match(worker, /itinerary\.html/);
  assert.match(manifest, /"start_url": "\.\/itinerary\.html"/);
});
