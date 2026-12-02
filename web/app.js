(() => {
  'use strict';
  const GROUPS = ['0+', 'A+', 'B+', 'AB+', '0-', 'A-', 'B-', 'AB-'];
  const REFRESH_INTERVAL_MS = 60_000;
  const REQUEST_TIMEOUT_MS = 15_000;
  const STALE_THRESHOLD_MS = 12 * 60 * 60 * 1000;
  const SIGNALS = Object.freeze({
    red: { label: 'Высокая потребность в крови', short: 'Высокая' },
    yellow: { label: 'Есть потребность в пополнении запасов', short: 'Нужна' },
    green: { label: 'Запас достаточный', short: 'Запас' },
    unknown: { label: 'Нет данных', short: 'Нет данных' }
  });
  const $ = id => document.getElementById(id);
  const ui = { list: $('center-list'), message: $('global-message'), count: $('result-count'), search: $('search'), group: $('group'), color: $('color'), sort: $('sort'), filters: $('filters'), connection: $('connection'), pulse: $('status-pulse') };
  const formatter = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  let centers = [], hasData = false, inFlight = false, lastRequestAt = null, globalError = null, refreshTimer = null;

  function text(value, fallback = '') { return typeof value === 'string' && value.trim() ? value.trim() : fallback; }
  function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function color(value) { return value === 'red' || value === 'yellow' || value === 'green' ? value : 'unknown'; }
  function timestamp(value) {
    if (typeof value !== 'string') return null;
    // Go RFC3339 timestamps; an explicit offset prevents browser-local interpretation.
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
    if (!m) return null;
    const [, y, mo, d, h, mi, s] = m.map(Number);
    const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (mo < 1 || mo > 12 || d < 1 || d > days[mo - 1] || h > 23 || mi > 59 || s > 59) return null;
    const n = Date.parse(value);
    return Number.isFinite(n) ? n : null;
  }
  function latest(statuses) {
    let max = null;
    for (const status of statuses) {
      const n = timestamp(status?.checked_at);
      if (n !== null && (max === null || n > max)) max = n;
    }
    return max;
  }
  function dateLabel(value) { return value === null ? 'Нет данных' : `${formatter.format(value)} МСК`; }
  function validId(id) { return (typeof id === 'string' && id.trim() !== '') || (typeof id === 'number' && Number.isFinite(id)); }
  function safeUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value);
      return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  }
  function el(tag, className = '', content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function normalizeError(error) { return error instanceof Error ? error.message : 'Неизвестная ошибка'; }
  async function getJSON(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, { method: 'GET', cache: 'no-store', signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      let data;
      try { data = await response.json(); } catch (error) {
        if (controller.signal.aborted) throw error;
        throw new Error('Некорректный JSON');
      }
      if (!Array.isArray(data)) throw new Error('API вернул не массив');
      return data;
    } catch (error) {
      if (controller.signal.aborted) throw new Error('Превышено время ожидания (15 с)');
      if (error instanceof TypeError) throw new Error('Нет соединения с API');
      throw error;
    } finally { clearTimeout(timer); }
  }
  function makeCenter(raw, previous, statuses, error) {
    const records = statuses === null ? (previous?.statuses ?? []) : statuses;
    // Keep every received record for statistics. Select the most recent record per group for display.
    const byGroup = new Map();
    for (const record of records) {
      if (!object(record) || !GROUPS.includes(record.blood_group)) continue;
      const old = byGroup.get(record.blood_group);
      const a = timestamp(record.checked_at), b = timestamp(old?.checked_at);
      if (!old || (a !== null && (b === null || a >= b)) || (a === null && b === null)) byGroup.set(record.blood_group, record);
    }
    return { id: raw.id, name: text(raw.name, 'Название не указано'), city: text(raw.city, 'Город не указан'), url: safeUrl(raw.url), statuses: records, byGroup, checkedAt: latest(records), error, retained: statuses === null && !!previous?.hasStatuses, hasStatuses: statuses !== null || !!previous?.hasStatuses };
  }
  async function update() {
    if (inFlight) return;
    inFlight = true;
    lastRequestAt = Date.now();
    if (!hasData && !globalError) ui.list.setAttribute('aria-busy', 'true');
    try {
      const rows = await getJSON('/api/centers');
      const previous = new Map(centers.filter(c => validId(c.id)).map(c => [String(c.id), c]));
      const next = await Promise.all(rows.map(async value => {
        const raw = object(value) ? value : {};
        if (!validId(raw.id)) return makeCenter(raw, null, null, 'Отсутствует корректный идентификатор центра');
        const old = previous.get(String(raw.id));
        try {
          const statuses = await getJSON(`/api/centers/${encodeURIComponent(raw.id)}/latest`);
          return makeCenter(raw, old, statuses, null);
        } catch (error) { return makeCenter(raw, old, null, normalizeError(error)); }
      }));
      centers = next;
      hasData = true;
      globalError = null;
    } catch (error) { globalError = normalizeError(error); }
    finally {
      inFlight = false;
      ui.list.setAttribute('aria-busy', 'false');
      render();
      scheduleRefresh();
    }
  }
  function summary() {
    let records = 0, red = 0, max = null, failed = 0;
    for (const center of centers) {
      records += center.statuses.length;
      red += center.statuses.filter(record => record?.color === 'red').length;
      if (center.checkedAt !== null && (max === null || center.checkedAt > max)) max = center.checkedAt;
      if (center.error) failed++;
    }
    $('total-centers').textContent = hasData ? centers.length : '—';
    $('total-statuses').textContent = hasData ? records : '—';
    $('total-red').textContent = hasData ? red : '—';
    $('last-check').textContent = hasData ? dateLabel(max) : '—';
    if (globalError) {
      ui.pulse.dataset.state = 'error';
      ui.connection.textContent = 'Ошибка API';
      ui.message.textContent = `Не удалось получить список центров: ${globalError}.${hasData ? ' Показаны последние доступные данные.' : ' Автоматически повторим запрос.'}`;
    } else if (failed) {
      ui.pulse.dataset.state = 'error';
      ui.connection.textContent = 'Часть запросов не выполнена';
      ui.message.textContent = `Не удалось получить статусы для ${failed} из ${centers.length} центров. Последние доступные данные сохранены, если они были получены ранее.`;
    } else if (hasData) {
      ui.pulse.dataset.state = 'ok';
      ui.connection.textContent = 'Данные получены';
      ui.message.textContent = '';
    } else {
      ui.pulse.dataset.state = 'loading';
      ui.connection.textContent = 'Загрузка данных';
      ui.message.textContent = '';
    }
    ui.message.hidden = !ui.message.textContent;
  }
  function filtered() {
    const query = ui.search.value.trim().toLocaleLowerCase('ru');
    const group = ui.group.value, signal = ui.color.value;
    return centers.filter(center => {
      if (query && !`${center.name} ${center.city}`.toLocaleLowerCase('ru').includes(query)) return false;
      if (!group && !signal) return true;
      return center.statuses.some(record => object(record) && GROUPS.includes(record.blood_group) && (!group || record.blood_group === group) && (!signal || color(record.color) === signal));
    }).sort((a, b) => {
      if (ui.sort.value === 'latest') {
        const diff = (b.checkedAt ?? -Infinity) - (a.checkedAt ?? -Infinity);
        if (diff) return diff;
      }
      return a.name.localeCompare(b.name, 'ru', { sensitivity: 'base', numeric: true });
    });
  }
  function makeAddressPicker(address) {
    const picker = el('details', 'map-picker');
    const trigger = el('summary', 'center-city map-trigger', `⌖  ${address}  ↗`);
    trigger.setAttribute('aria-label', `Адрес: ${address}. Выбрать карту`);

    const options = el('div', 'map-options');
    options.append(el('span', 'map-options-title', 'ОТКРЫТЬ НА КАРТЕ'));

    // Center addresses may omit the city. Add it to improve map-search results.
    const query = /санкт[- ]петербург|спб/i.test(address)
      ? address
      : `Санкт-Петербург, ${address}`;
    for (const [label, url] of [
      ['2ГИС', `https://2gis.ru/spb/search/${encodeURIComponent(query)}`],
      ['Яндекс Карты', `https://yandex.ru/maps/?text=${encodeURIComponent(query)}`]
    ]) {
      const link = el('a', 'map-option', label);
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', `${label}: ${address} (новая вкладка)`);
      options.append(link);
    }
    picker.append(trigger, options);
    return picker;
  }
  function buildCard(center) {
    const card = el('article', 'center-card');
    const top = el('div', 'center-top');
    const ident = el('div', 'center-ident');
    if (center.city !== 'Город не указан') {
      ident.append(makeAddressPicker(center.city));
    } else {
      ident.append(el('p', 'center-city', center.city));
    }
    ident.append(el('h3', 'center-name', center.name));
    top.append(ident);
    if (center.url) {
      const site = el('a', 'center-site', 'Сайт ↗');
      site.href = center.url; site.target = '_blank'; site.rel = 'noopener noreferrer';
      site.setAttribute('aria-label', `Официальный сайт: ${center.name} (новая вкладка)`);
      top.append(site);
    }
    card.append(top);
    const grid = el('div', 'blood-grid');
    grid.setAttribute('role', 'list'); grid.setAttribute('aria-label', 'Статусы групп крови');
    for (const group of GROUPS) {
      const status = color(center.byGroup.get(group)?.color);
      const meta = SIGNALS[status];
      const cell = el('div', `blood-cell ${status}${ui.group.value === group ? ' selected' : ''}`);
      cell.setAttribute('role', 'listitem'); cell.setAttribute('aria-label', `${group}: ${meta.label}`); cell.title = `${group}: ${meta.label}`;
      const dot = el('i', `dot ${status}`); dot.setAttribute('aria-hidden', 'true');
      cell.append(el('span', '', group), dot, el('span', 'signal-text', meta.short));
      grid.append(cell);
    }
    card.append(grid);
    if (center.error) card.append(el('p', 'card-warning', `Ошибка получения данных: ${center.error}.${center.retained ? ' Показаны последние доступные статусы.' : ''}`));
    if (center.checkedAt !== null && Date.now() - center.checkedAt > STALE_THRESHOLD_MS) card.append(el('p', 'card-warning', 'Последняя проверка была более 12 часов назад — данные могли устареть'));
    const foot = el('div', 'center-foot');
    foot.append(el('span', '', 'Последняя проверка'));
    const date = el(center.checkedAt === null ? 'strong' : 'time', '', dateLabel(center.checkedAt));
    if (center.checkedAt !== null) date.dateTime = new Date(center.checkedAt).toISOString();
    foot.append(date); card.append(foot);
    return card;
  }
  function empty(title, detail) {
    const node = el('div', 'empty-state');
    node.append(el('strong', '', title), el('p', '', detail));
    return node;
  }
  function render() {
    summary();
    if (!hasData && !globalError) return;
    const shown = filtered();
    ui.count.textContent = hasData ? `Найдено: ${shown.length} из ${centers.length}` : '—';
    if (!hasData) ui.list.replaceChildren(empty('Данные недоступны', 'Следующая попытка выполняется автоматически.'));
    else if (!centers.length) ui.list.replaceChildren(empty('Центров пока нет', 'API вернул пустой список донорских центров.'));
    else if (!shown.length) ui.list.replaceChildren(empty('Ничего не найдено', 'Измените поисковый запрос или сбросьте фильтры.'));
    else {
      const fragment = document.createDocumentFragment();
      shown.forEach(center => fragment.append(buildCard(center)));
      ui.list.replaceChildren(fragment);
    }
  }
  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    $('theme-label').textContent = theme === 'dark' ? 'Тёмная' : 'Светлая';
    $('theme').setAttribute('aria-label', theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
    try { localStorage.setItem('donor-monitor-theme', theme); } catch { /* storage may be blocked */ }
  }
  let storedTheme = null;
  try { storedTheme = localStorage.getItem('donor-monitor-theme'); } catch { /* storage may be blocked */ }
  setTheme(storedTheme === 'light' ? 'light' : 'dark');
  $('theme').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  ui.filters.addEventListener('submit', event => event.preventDefault());
  ui.search.addEventListener('input', render);
  for (const field of [ui.group, ui.color, ui.sort]) field.addEventListener('change', render);
  ui.filters.addEventListener('reset', event => {
    event.preventDefault();
    ui.search.value = ''; ui.group.value = ''; ui.color.value = ''; ui.sort.value = 'name'; render();
  });
  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    if (document.hidden || inFlight) return;
    const remaining = lastRequestAt === null ? 0 : REFRESH_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (remaining <= 0) void update();
    else refreshTimer = setTimeout(scheduleRefresh, remaining);
  }
  document.addEventListener('visibilitychange', scheduleRefresh);
  document.addEventListener('click', event => {
    for (const picker of document.querySelectorAll('.map-picker[open]')) {
      if (!picker.contains(event.target)) picker.open = false;
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    for (const picker of document.querySelectorAll('.map-picker[open]')) {
      picker.open = false;
      picker.querySelector('summary')?.focus();
    }
  });
  void update();
})();
