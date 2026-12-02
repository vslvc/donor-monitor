(() => {
  'use strict';
  const theme = document.getElementById('theme');
  const label = document.getElementById('theme-label');
  if (theme && label) {
    const applyTheme = value => {
      document.documentElement.dataset.theme = value;
      label.textContent = value === 'dark' ? 'Тёмная' : 'Светлая';
      theme.setAttribute('aria-label', value === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
      try { localStorage.setItem('donor-monitor-theme', value); } catch { /* storage disabled */ }
    };
    applyTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    theme.addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  }
  const checklist = document.getElementById('guide-checklist');
  if (checklist) {
    const checkboxes = [...checklist.querySelectorAll('input[type="checkbox"]')];
    const progress = document.getElementById('check-progress');
    const fill = document.getElementById('check-fill');
    const refresh = () => {
      const checked = checkboxes.filter(input => input.checked).length;
      progress.textContent = `${checked} / ${checkboxes.length}`;
      fill.style.width = `${100 * checked / checkboxes.length}%`;
    };
    checklist.addEventListener('change', refresh);
    refresh();
  }
})();
