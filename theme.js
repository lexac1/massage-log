// Runs before first paint. Light unless this device chose otherwise.
let theme = 'light';
try { theme = localStorage.getItem('massage-log:theme') || 'light'; } catch {}
document.documentElement.dataset.theme = theme;
