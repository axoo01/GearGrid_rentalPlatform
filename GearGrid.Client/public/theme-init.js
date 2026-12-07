// Loaded in <head> as a file, not inline, so the Content-Security-Policy can forbid inline scripts.
// Apply the saved theme before first paint to avoid a dark/light flash. Dark is the default.
(function () {
  try {
    if (localStorage.getItem('gg.theme') === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
      document.querySelector('meta[name="theme-color"]').setAttribute('content', '#f3f4f7');
    }
  } catch (e) {}
})();
