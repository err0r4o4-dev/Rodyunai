// Runs before first paint so the saved theme does not flash. It is a separate file
// because the deployed website blocks inline scripts.
try {
  if (localStorage.getItem('rodyunai-theme') === 'light') document.documentElement.dataset.theme = 'light'
} catch {}
