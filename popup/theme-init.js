// Applies the saved theme before the first paint, so the popup never flashes the wrong colours.
// popup.js keeps this copy in step with the synced setting.
const savedTheme = localStorage.getItem('relay-theme');
if (savedTheme === 'light' || savedTheme === 'dark') document.documentElement.dataset.theme = savedTheme;
