"use strict";

// Donor Monitor — без библиотек. API: /api/centers и /api/centers/{id}/latest.
const REFRESH_INTERVAL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
const GROUPS = ["0+", "0-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const COLORS = {red: "Красный", yellow: "Жёлтый", green: "Зелёный"};

const state = {
  centers: [], initialized: false, refreshing: false, pageError: null,
  search: "", group: "all", color: "all", sort: "name", lastFetch: null, changed: new Map(),
};

const ui = {
  grid: document.getElementById("centersGrid"),
  count: document.getElementById("resultCount"),
  search: document.getElementById("searchInput"),
  group: document.getElementById("groupFilter"),
  color: document.getElementById("colorFilter"),
  sort: document.getElementById("sortFilter"),
  reset: document.getElementById("resetFilters"),
  refresh: document.getElementById("refreshButton"),
  theme: document.getElementById("themeButton"),
  connection: document.getElementById("connectionStatus"),
  connectionText: document.getElementById("connectionText"),
  metricCenters: document.getElementById("metricCenters"),
  metricStatuses: document.getElementById("metricStatuses"),
  metricRed: document.getElementById("metricRed"),
  metricUpdated: document.getElementById("metricUpdated"),
  metricUpdatedDate: document.getElementById("metricUpdatedDate"),
  toast: document.getElementById("toast"),
};

function el(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

function svgIcon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const paths = {
    external: ["M14 4h6v6", "M20 4l-9 9", "M20 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h6"],
    pin: ["M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z", "M12 10a2.5 2.5 0 1 0 0 .01Z"],
    clock: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18", "M12 7v5l3 2"],
  };
  for (const d of paths[name] || []) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function parseDate(value) {
  if (typeof value !== "string") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Время показываем в МСК, поскольку источники — донорские центры Санкт-Петербурга.
const mskDate = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Moscow"
});
const mskTime = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Moscow"
});
function latestCheck(center) {
  const times = (center.statuses || []).map(s => parseDate(s.checked_at)?.getTime()).filter(t => t != null);
  return times.length ? new Date(Math.max(...times)) : null;
}
function ageText(date) {
  if (!date) return "Нет данных";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 2) return "Только что";
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  return `${Math.floor(hours / 24)} дн назад`;
}
function safeURL(raw) {
  try {
    const u = new URL(String(raw));
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch { return null; }
}

let toastTimer;
function toast(message) {
  ui.toast.textContent = message;
  ui.toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove("is-visible"), 3500);
}
function updateConnection() {
  if (state.refreshing) {
    ui.connection.dataset.state = "loading";
    ui.connectionText.textContent = "Синхронизация...";
  } else if (state.pageError || !state.centers.some(c => Array.isArray(c.statuses) && c.statuses.length)) {
    ui.connection.dataset.state = "error";
    ui.connectionText.textContent = "Нет актуального ответа";
  } else {
    const failed = state.centers.some(c => c.error);
    ui.connection.dataset.state = failed ? "error" : "online";
    ui.connectionText.textContent = failed ? "Часть данных недоступна" : "Данные загружены";
  }
  ui.refresh.disabled = state.refreshing;
  ui.refresh.classList.toggle("is-loading", state.refreshing);
  ui.grid.setAttribute("aria-busy", String(state.refreshing));
}
function updateMetrics() {
  const allStatuses = state.centers.flatMap(c => Array.isArray(c.statuses) ? c.statuses : []);
  ui.metricCenters.textContent = state.initialized ? state.centers.length.toLocaleString("ru-RU") : "—";
  ui.metricStatuses.textContent = state.initialized ? allStatuses.length.toLocaleString("ru-RU") : "—";
  ui.metricRed.textContent = state.initialized ? allStatuses.filter(s => s.color === "red").length.toLocaleString("ru-RU") : "—";
  const dates = state.centers.map(latestCheck).filter(Boolean);
  const latest = dates.length ? new Date(Math.max(...dates.map(d => d.getTime()))) : null;
  ui.metricUpdated.textContent = latest ? mskTime.format(latest) : "—";
  ui.metricUpdatedDate.textContent = latest ? new Intl.DateTimeFormat("ru-RU", {day:"2-digit",month:"2-digit",year:"numeric",timeZone:"Europe/Moscow"}).format(latest) + " · МСК" : "Московское время";
  ui.metricUpdated.title = latest ? `${mskDate.format(latest)} МСК` : "Нет сохранённых проверок";
}

function loadingBlock() {
  const box = el("div", "loading-block");
  box.setAttribute("role", "status");
  const dots = el("div", "loading-dots");
  dots.setAttribute("aria-hidden", "true");
  for (let i=0; i<3; i++) dots.append(el("i"));
  box.append(dots, el("span", "", "Загрузка данных…"));
  return box;
}
function createStatusTile(status, centerId) {
  const color = Object.hasOwn(COLORS, status.color) ? status.color : "unknown";
  const tile = el("div", "status-tile");
  tile.dataset.color = color;
  if (state.changed.get(String(centerId))?.has(status.blood_group)) tile.classList.add("is-changed");
  const group = String(status.blood_group ?? "?");
  const dimGroup = state.group !== "all" && group !== state.group;
  const dimColor = state.color !== "all" && color !== state.color;
  tile.classList.toggle("is-dimmed", dimGroup || dimColor);
  tile.classList.toggle("is-highlighted", state.group !== "all" && group === state.group && !dimColor);
  tile.title = `${group} — ${COLORS[color] || "Неизвестный цвет"}`;
  const top = el("div", "status-tile__top");
  const groupLine = el("div", "status-tile__group-line");
  const dot = el("span", "status-tile__dot");
  dot.setAttribute("aria-hidden", "true");
  groupLine.append(el("strong", "status-tile__group", group), dot);
  top.append(groupLine, el("span", "status-tile__color", COLORS[color] || "Нет данных"));
  tile.append(top);
  return tile;
}
function createCard(center) {
  const card = el("article", "center-card");
  card.dataset.centerId = String(center.id);
  const top = el("div", "card-topline");
  top.append(el("span", "card-number", `[ ${String(center.id).padStart(2, "0")} ]`));
  const url = safeURL(center.url);
  if (url) {
    const source = el("a", "card-source", "Сайт центра");
    source.href = url;
    source.target = "_blank";
    source.rel = "noopener noreferrer";
    source.append(svgIcon("external"));
    top.append(source);
  }
  card.append(top, el("h3", "center-title", String(center.name || "Без названия")));
  const city = el("div", "card-location");
  city.append(svgIcon("pin"), el("span", "", String(center.city || "Город не указан")));
  card.append(city, el("div", "card-divider"));

  const statusHeading = el("div", "card-status-heading");
  statusHeading.append(el("span", "card-status-title", "Группы крови"));

  card.append(statusHeading);

  if (center.loading && !center.statuses) {
    card.append(loadingBlock());
  } else if (Array.isArray(center.statuses) && center.statuses.length) {
    const grid = el("div", "status-grid");
    const byGroup = new Map(center.statuses.map(status => [status.blood_group, status]));
    for (const group of GROUPS) grid.append(createStatusTile(byGroup.get(group) || {blood_group: group, color: "unknown"}, center.id));
    for (const status of center.statuses) if (!GROUPS.includes(status.blood_group)) grid.append(createStatusTile(status, center.id));
    card.append(grid);
  } else {
    const message = el("div", "card-error");
    message.append(el("strong", "", "Нет данных о светофоре"));
    message.append(el("span", "", center.error ? "Не удалось получить статусы из API." : "Для центра ещё нет успешной проверки."));
    card.append(message);
  }

  const bottom = el("div", "card-bottom");
  const checked = latestCheck(center);
  const checkedEl = el("div", "card-checked");
  checkedEl.append(svgIcon("clock"), el("span", "", checked ? `Проверено: ${mskDate.format(checked)} МСК` : "Нет успешной проверки"));
  bottom.append(checkedEl);
  const age = el("span", "card-age", ageText(checked));
  const stale = checked && Date.now() - checked.getTime() > 90 * 60_000;
  age.classList.toggle("is-stale", Boolean(stale));
  bottom.append(age);
  card.append(bottom);
  if (center.error && checked) card.append(el("p", "card-warning card-warning--error", "Не удалось обновить данные. Показана последняя доступная проверка."));
  else if (stale) card.append(el("p", "card-warning", "Последняя проверка была более 90 минут назад — данные могли устареть."));
  return card;
}
function filteredCenters() {
  const term = state.search.toLocaleLowerCase("ru-RU");
  return state.centers.filter(c => {
    const searchable = `${c.name || ""} ${c.city || ""}`.toLocaleLowerCase("ru-RU");
    if (!searchable.includes(term)) return false;
    const statuses = c.statuses || [];
    if (state.color !== "all") {
      const matches = statuses.some(s => s.color === state.color && (state.group === "all" || s.blood_group === state.group));
      if (!matches) return false;
    }
    if (state.group !== "all" && !statuses.some(s => s.blood_group === state.group) && !c.loading) return false;
    return true;
  }).sort((a, b) => {
    if (state.sort === "latest") return (latestCheck(b)?.getTime() || 0) - (latestCheck(a)?.getTime() || 0) || String(a.name).localeCompare(String(b.name), "ru");
    return String(a.name).localeCompare(String(b.name), "ru");
  });
}
function renderCards() {
  if (!state.initialized && !state.pageError) {
    ui.grid.replaceChildren(loadingBlock());
    ui.count.textContent = "—";
    return;
  }
  if (state.pageError && !state.centers.length) {
    const box = el("div", "page-error");
    box.append(el("h3", "", "Не удалось загрузить центры"), el("p", "", "Проверь, что Go-сервер запущен, и попробуй снова."));
    const button = el("button", "", "Повторить попытку");
    button.type = "button";
    button.addEventListener("click", () => loadData(true));
    box.append(button);
    ui.grid.replaceChildren(box);
    ui.count.textContent = "0";
    return;
  }
  const items = filteredCenters();
  ui.count.textContent = String(items.length);
  if (!items.length) {
    const box = el("div", "empty-state");
    box.append(el("h3", "", state.centers.length ? "Ничего не найдено" : "Нет центров"), el("p", "", state.centers.length ? "Попробуй изменить группу крови, цвет или поисковый запрос." : "В источнике пока нет центров для отображения."));
    ui.grid.replaceChildren(box);
    return;
  }
  const previousIds = new Set([...ui.grid.querySelectorAll(".center-card")].map(card => card.dataset.centerId));
  const cards = items.map(createCard);
  for (const card of cards) if (!previousIds.has(card.dataset.centerId)) card.classList.add("is-entering");
  ui.grid.replaceChildren(...cards);
}

async function getJSON(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {signal: controller.signal, cache: "no-store"});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally { clearTimeout(timeout); }
}

async function loadData(manual = false) {
  if (state.refreshing) return;
  state.refreshing = true;
  state.pageError = null;
  state.changed.clear();
  updateConnection();
  renderCards();
  try {
    const centers = await getJSON("/api/centers");
    if (!Array.isArray(centers)) throw new Error("Некорректный формат ответа /api/centers");
    const previous = new Map(state.centers.map(c => [String(c.id), c]));
    state.centers = centers.map(raw => {
      const old = previous.get(String(raw.id));
      return {...raw, statuses: old?.statuses || null, error: null, loading: !old?.statuses};
    });
    state.initialized = true;
    renderCards();
    updateMetrics();

    await Promise.all(state.centers.map(async center => {
      try {
        const statuses = await getJSON(`/api/centers/${encodeURIComponent(center.id)}/latest`);
        if (!Array.isArray(statuses)) throw new Error("Неверный формат статусов");
        if (Array.isArray(center.statuses)) {
          const before = new Map(center.statuses.map(s => [s.blood_group, s.color]));
          const after = new Map(statuses.map(s => [s.blood_group, s.color]));
          const changes = new Set([...new Set([...before.keys(), ...after.keys()])].filter(group => before.get(group) !== after.get(group)));
          if (changes.size) state.changed.set(String(center.id), changes);
        }
        center.statuses = statuses;
        center.error = null;
      } catch (error) {
        center.error = error instanceof Error ? error.message : "Ошибка запроса";
      } finally {
        center.loading = false;
        // Render once after all responses to avoid replaying change animations.
        updateMetrics();
      }
    }));

    state.lastFetch = new Date();
    const failedCount = state.centers.filter(c => c.error).length;
    if (manual) toast(failedCount ? `Обновлено. Не ответили центры: ${failedCount}` : "Данные успешно обновлены");
  } catch (error) {
    state.pageError = error instanceof Error ? error.message : "Ошибка сети";
    if (manual) toast("Не удалось обновить список центров");
  } finally {
    state.refreshing = false;
    renderCards();
    state.changed.clear();
    updateMetrics();
    updateConnection();
  }
}

function syncThemeColor() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
}
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  ui.theme.setAttribute("aria-label", theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему");
  syncThemeColor();
  try { localStorage.setItem("donor-monitor-theme", theme); } catch {}
}
setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
ui.theme.addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
document.addEventListener("keydown", event => {
  const target = event.target;
  if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing && !target?.closest?.("input, textarea, select, [contenteditable], [role=textbox]")) {
    event.preventDefault();
    ui.search.focus();
  }
  if (event.key === "Escape" && target === ui.search) ui.search.blur();
});
ui.search.addEventListener("input", e => { state.search = e.target.value.trim(); renderCards(); });
ui.group.addEventListener("change", e => { state.group = e.target.value; renderCards(); });
ui.color.addEventListener("change", e => { state.color = e.target.value; renderCards(); });
ui.sort.addEventListener("change", e => { state.sort = e.target.value; renderCards(); });
ui.reset.addEventListener("click", () => {
  state.search = ""; state.group = "all"; state.color = "all"; state.sort = "name";
  ui.search.value = ""; ui.group.value = "all"; ui.color.value = "all"; ui.sort.value = "name";
  renderCards();
});
ui.refresh.addEventListener("click", () => loadData(true));

document.addEventListener("click", event => {
  const button = event.target.closest?.("button");
  if (!button || button.disabled || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const rect = button.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 2;
  const ripple = el("span", "button-ripple");
  ripple.setAttribute("aria-hidden", "true");
  const x = event.detail ? event.clientX - rect.left : rect.width/2;
  const y = event.detail ? event.clientY - rect.top : rect.height/2;
  Object.assign(ripple.style, {width: size+"px", height: size+"px", left: x+"px", top: y+"px"});
  button.append(ripple);
  ripple.addEventListener("animationend", () => ripple.remove(), {once:true});
  setTimeout(() => ripple.remove(), 750);
}, true);

renderCards();
loadData();
// Перезапрашиваем данные только пока вкладка открыта и не выполняется другой запрос.
setInterval(() => { if (!document.hidden) loadData(); }, REFRESH_INTERVAL_MS);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.lastFetch && Date.now() - state.lastFetch.getTime() > REFRESH_INTERVAL_MS) loadData();
});
// Обновляем надписи «... минут назад» без сетевых запросов.
setInterval(() => { if (state.initialized && !state.refreshing) renderCards(); }, 30_000);
