(function () {
  'use strict';

  var KATEX_OPTS = {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '$', right: '$', display: false },
      { left: '\\(', right: '\\)', display: false },
      { left: '\\[', right: '\\]', display: true }
    ],
    throwOnError: false
  };

  function renderBlogMath(rootEl) {
    if (typeof window.renderMathInElement !== 'function') return;
    try {
      window.renderMathInElement(rootEl || document.body, KATEX_OPTS);
    } catch (e) {}
  }

  window.renderBlogMath = renderBlogMath;

  document.addEventListener('DOMContentLoaded', function () {
    renderBlogMath(document.body);
  });
})();
