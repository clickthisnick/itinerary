// @ts-check
/**
 * Itinerary page logic. boot() wires buttons with addEventListener so a
 * Content-Security-Policy with no 'unsafe-inline' scripts can run the page.
 */

/**
 * @typedef {"" | Date} MainEventTime
 * @typedef {"remove" | "down" | "up"} RowAction
 * @typedef {{
 *   mainEventTime: MainEventTime,
 *   mainEventName: string,
 *   taskMinutes: number[],
 *   taskNames: string[],
 *   action: RowAction,
 * }} ItineraryState
 * @typedef {any} ElementLike
 * @typedef {{
 *   getElementById: (id: string) => ElementLike,
 *   createElement: (tag: string) => ElementLike,
 * }} ItineraryDocument
 * @typedef {{
 *   getItem: (key: string) => string | null,
 *   setItem: (key: string, value: string) => void,
 * }} StorageLike
 */

export const STORAGE_KEY = "itinerary";

/** @returns {ItineraryState} */
export function createState() {
  return {
    mainEventTime: "",
    mainEventName: "",
    taskMinutes: [],
    taskNames: [],
    action: "remove",
  };
}

/**
 * Hours stay unpadded. Minutes and seconds below 10 get a leading zero.
 * @param {number} value
 * @returns {string | number}
 */
export function padTime(value) {
  if (value < 10) {
    return "0" + value;
  }
  return value;
}

/**
 * @param {Date} date
 * @returns {string}
 */
export function formatClock(date) {
  const hours = date.getHours();
  const minutes = padTime(date.getMinutes());
  const seconds = padTime(date.getSeconds());
  return hours + ":" + minutes + ":" + seconds;
}

/**
 * Parse the main event time the way the page always has.
 * "pm" adds 12 to the hour, including 12pm. Anything else, including 12am, is left as-is.
 * A missing colon alerts. A colon with no minute number does not.
 * @param {string} text
 * @param {(message: string) => void} notify
 * @returns {Date | false}
 */
export function parseMainEventTime(text, notify) {
  if (text.indexOf(":") === -1) {
    notify("incorrect time format");
    return false;
  }

  const normalized = text.trim().toLowerCase();
  const isPm = normalized.endsWith("pm");
  const parts = normalized.split(":");
  let hour = parseInt(parts[0], 10);
  if (isPm) {
    hour += 12;
  }

  const minuteMatch = parts[1].match(/\d+/);
  if (!minuteMatch) {
    return false;
  }

  const minute = parseInt(minuteMatch[0], 10);
  const date = new Date();
  date.setHours(hour);
  date.setMinutes(minute);
  date.setSeconds(0);
  return date;
}

/**
 * @returns {StorageLike | undefined}
 */
export function pageStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null;
}

/**
 * @param {ItineraryState} state
 * @param {StorageLike | undefined} [storage]
 */
export function saveState(state, storage = pageStorage()) {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        mainEventName: state.mainEventName,
        mainEventTime:
          state.mainEventTime === "" ? "" : state.mainEventTime.toISOString(),
        taskNames: state.taskNames,
        taskMinutes: state.taskMinutes,
      }),
    );
  } catch {
    // Private mode, blocked storage, or a full quota should not break the page.
  }
}

/**
 * @param {StorageLike | undefined} [storage]
 * @returns {ItineraryState}
 */
export function loadState(storage = pageStorage()) {
  const state = createState();
  if (!storage) {
    return state;
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      return state;
    }
    const data = JSON.parse(raw);
    if (!isRecord(data)) {
      return state;
    }
    if (typeof data.mainEventName !== "string" || data.mainEventName === "") {
      return state;
    }
    if (typeof data.mainEventTime !== "string" || data.mainEventTime === "") {
      return state;
    }
    const restored = new Date(data.mainEventTime);
    if (Number.isNaN(restored.getTime())) {
      return state;
    }
    if (!Array.isArray(data.taskNames) || !Array.isArray(data.taskMinutes)) {
      return state;
    }
    if (data.taskNames.length !== data.taskMinutes.length) {
      return state;
    }
    /** @type {string[]} */
    const names = [];
    /** @type {number[]} */
    const minutes = [];
    for (let index = 0; index < data.taskNames.length; index += 1) {
      const name = data.taskNames[index];
      const duration = data.taskMinutes[index];
      if (typeof name !== "string" || typeof duration !== "number") {
        return state;
      }
      names.push(name);
      minutes.push(duration);
    }
    state.mainEventName = data.mainEventName;
    state.mainEventTime = restored;
    state.taskNames = names;
    state.taskMinutes = minutes;
    return state;
  } catch {
    return createState();
  }
}

/**
 * @param {ItineraryDocument} doc
 * @param {string} tag
 * @param {string} [text]
 * @returns {ElementLike}
 */
function element(doc, tag, text) {
  const node = doc.createElement(tag);
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/**
 * @param {ItineraryDocument} doc
 * @param {string} name
 * @param {Date} dateTime
 * @param {number} index
 * @param {RowAction} action
 * @param {boolean} isMain
 * @returns {ElementLike}
 */
export function createRow(doc, name, dateTime, index, action, isMain) {
  const visibility = isMain && action !== "remove" ? "hidden" : "visible";
  const row = element(doc, "tr");
  const nameCell = element(doc, "td");
  nameCell.appendChild(element(doc, "h2", name));
  const timeCell = element(doc, "td");
  timeCell.appendChild(element(doc, "h2", dateTime.toLocaleTimeString()));
  const actionCell = element(doc, "td");
  const button = element(doc, "button", action);
  button.id = "row" + index;
  button.className = "btn btn-danger";
  button.type = "button";
  button.style.visibility = visibility;
  button.setAttribute("data-index", String(index));
  actionCell.appendChild(button);
  row.appendChild(nameCell);
  row.appendChild(timeCell);
  row.appendChild(actionCell);
  return row;
}

/**
 * Tasks are listed in entry order. Each row starts earlier than the main event
 * by the sum of durations up to and including that row.
 * With no main event, this returns undefined. The page writes that as the text "undefined".
 * @param {ItineraryState} state
 * @returns {{ name: string, dateTime: Date, index: number, isMain: boolean }[] | undefined}
 */
export function scheduleRows(state) {
  if (state.mainEventTime === "") {
    return undefined;
  }

  const mainEventTime = state.mainEventTime;
  /** @type {{ name: string, dateTime: Date, index: number, isMain: boolean }[]} */
  const rows = [];
  let minutesToSubtract = 0;
  for (let index = 0; index < state.taskNames.length; index += 1) {
    minutesToSubtract += state.taskMinutes[index];
    rows.push({
      name: state.taskNames[index],
      dateTime: new Date(mainEventTime.getTime() - 1000 * minutesToSubtract * 60),
      index,
      isMain: false,
    });
  }

  rows.push({
    name: state.mainEventName,
    dateTime: mainEventTime,
    index: state.taskNames.length + 100,
    isMain: true,
  });
  return rows;
}

/** @param {RowAction} action @returns {RowAction} */
export function nextAction(action) {
  if (action === "remove") {
    return "down";
  }
  if (action === "down") {
    return "up";
  }
  return "remove";
}

/**
 * @param {string[]} names
 * @param {number[]} minutes
 * @param {number} from
 * @param {number} to
 */
function swapTasks(names, minutes, from, to) {
  const name = names[from];
  names[from] = names[to];
  names[to] = name;

  const duration = minutes[from];
  minutes[from] = minutes[to];
  minutes[to] = duration;
}

/**
 * @param {ItineraryState} state
 * @param {number} index
 * @returns {boolean} false when the click cannot change the list
 */
export function applyAction(state, index) {
  const lastTask = state.taskNames.length - 1;
  const isMainEvent = index > lastTask;

  if (state.action === "remove") {
    if (isMainEvent) {
      state.mainEventName = "";
      state.mainEventTime = "";
      return true;
    }
    state.taskNames.splice(index, 1);
    state.taskMinutes.splice(index, 1);
    return true;
  }

  if (state.action === "down") {
    if (isMainEvent || lastTask < index + 1) {
      return false;
    }
    swapTasks(state.taskNames, state.taskMinutes, index, index + 1);
    return true;
  }

  if (index === 0 || isMainEvent) {
    return false;
  }
  swapTasks(state.taskNames, state.taskMinutes, index, index - 1);
  return true;
}

/**
 * @param {ItineraryState} state
 * @param {string} name
 * @param {string} timeText
 * @param {(message: string) => void} notify
 * @returns {boolean}
 */
export function addEntry(state, name, timeText, notify) {
  if (state.mainEventName === "") {
    const parsed = parseMainEventTime(timeText, notify);
    if (parsed === false) {
      return false;
    }
    state.mainEventName = name;
    state.mainEventTime = parsed;
    return true;
  }

  state.taskMinutes.push(parseInt(timeText, 10));
  state.taskNames.push(name);
  return true;
}

/**
 * @param {ElementLike} table
 * @returns {ElementLike[]}
 */
export function rowButtons(table) {
  /** @type {ElementLike[]} */
  const buttons = [];
  /**
   * @param {ElementLike} node
   */
  const walk = (node) => {
    if (node.getAttribute("data-index") !== null) {
      buttons.push(node);
    }
    for (const child of node.children) {
      walk(child);
    }
  };
  walk(table);
  return buttons;
}

/** @param {ItineraryDocument} doc @param {ItineraryState} state */
export function paint(doc, state) {
  const addingEvent = state.mainEventName === "";
  doc.getElementById("addEventButton").innerText = addingEvent
    ? "Add Event"
    : "Add Time";
  doc.getElementById("promtTime").innerText = addingEvent
    ? "When is your event?"
    : "How long will it take (min)?";
  doc.getElementById("changeActionButton").innerText = state.action;

  const table = doc.getElementById("timeTable");
  const rows = scheduleRows(state);
  // A missing main event used to assign innerHTML the value undefined, which
  // the browser shows as the word "undefined". Keep that result.
  if (rows === undefined) {
    table.replaceChildren();
    table.textContent = "undefined";
    return;
  }

  table.replaceChildren();
  for (const row of rows) {
    table.appendChild(
      createRow(doc, row.name, row.dateTime, row.index, state.action, row.isMain),
    );
  }
}

/**
 * @param {ItineraryDocument} doc
 * @param {ItineraryState} state
 * @param {(message: string) => void} notify
 * @param {StorageLike | undefined} [storage]
 */
export function addRow(doc, state, notify, storage) {
  const nameInput = doc.getElementById("eventName");
  const timeInput = doc.getElementById("eventTime");
  const added = addEntry(
    state,
    nameInput.value ?? "",
    timeInput.value ?? "",
    notify,
  );
  if (!added) {
    return;
  }
  nameInput.value = "";
  timeInput.value = "";
  paint(doc, state);
  saveState(state, storage);
}

/**
 * @param {ItineraryDocument} doc
 * @param {ItineraryState} state
 */
export function changeAction(doc, state) {
  state.action = nextAction(state.action);
  paint(doc, state);
}

/**
 * @param {ItineraryDocument} doc
 * @param {ItineraryState} state
 * @param {number} index
 * @param {StorageLike | undefined} [storage]
 */
export function implementAction(doc, state, index, storage) {
  if (!applyAction(state, index)) {
    return;
  }
  paint(doc, state);
  saveState(state, storage);
}

/**
 * @param {ItineraryDocument} doc
 * @param {() => Date} now
 * @param {(callback: () => void, delay: number) => unknown} schedule
 */
export function startTime(doc, now, schedule) {
  const tick = () => {
    doc.getElementById("time").textContent = formatClock(now());
    schedule(tick, 500);
  };
  tick();
}

/**
 * @param {{ serviceWorker?: { register: (url: string) => unknown } } | undefined} [nav]
 */
export function registerWorker(nav = globalThis.navigator) {
  try {
    const worker = nav?.serviceWorker;
    if (worker && typeof worker.register === "function") {
      worker.register("sw.js");
    }
  } catch {
    // The page still works when a worker cannot be registered.
  }
}

/**
 * @param {ElementLike | null} target
 * @returns {number | undefined}
 */
export function actionIndex(target) {
  if (!target || typeof target.closest !== "function") {
    return undefined;
  }
  const button = target.closest("[data-index]");
  if (!button) {
    return undefined;
  }
  const raw = button.getAttribute("data-index");
  if (raw === null) {
    return undefined;
  }
  const index = Number(raw);
  return Number.isInteger(index) ? index : undefined;
}

/**
 * Wire the page. Does nothing where there is no document, so tests can import this file.
 * @param {{ getElementById: (id: string) => unknown, createElement?: (tag: string) => unknown } | undefined} [doc]
 * @param {(message: string) => void} [notify]
 * @param {StorageLike | undefined} [storage]
 */
export function boot(doc, notify, storage) {
  const pageDoc = /** @type {ItineraryDocument | undefined} */ (
    doc !== undefined ? doc : globalThis.document
  );
  if (!pageDoc || !pageDoc.getElementById("eventName")) {
    return;
  }

  const report = notify ?? globalThis.alert;
  const store = storage ?? pageStorage();
  const state = loadState(store);
  if (state.mainEventName !== "") {
    paint(pageDoc, state);
  }

  pageDoc.getElementById("addEventButton").addEventListener("click", () => {
    addRow(pageDoc, state, report, store);
  });
  pageDoc.getElementById("changeActionButton").addEventListener("click", () => {
    changeAction(pageDoc, state);
  });
  pageDoc.getElementById("timeTable").addEventListener(
    "click",
    (/** @type {{ target: ElementLike | null }} */ event) => {
    const index = actionIndex(event.target);
    if (index === undefined) {
      return;
    }
    implementAction(pageDoc, state, index, store);
    },
  );

  startTime(
    pageDoc,
    () => new Date(),
    (callback, delay) => {
      setTimeout(callback, delay);
    },
  );
  registerWorker();
}

boot();
