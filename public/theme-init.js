// Applies the saved theme before the first paint. Kept as a file so the Content-Security-Policy can stay strict.
try {
  var t = localStorage.getItem('tracelens.theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch (e) {}
