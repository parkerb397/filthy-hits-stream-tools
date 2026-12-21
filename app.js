/* Filthy Hits Stream Tools - app shell.
 * Every feature is a "tool" that registers itself with FH.registerTool().
 * To add a new tool later: add a <section class="tool" id="tool-NAME"> in index.html,
 * a tools/NAME.js file that calls FH.registerTool({...}), and its <script> tag. That's it.
 */
(function () {
  'use strict';
  var VERSION = '1.0.0';
  var tools = [];
  var current = null;
  var settingsKey = 'fh.settings.v1';
  var $ = function (id) { return document.getElementById(id); };

  var FH = {
    version: VERSION,
    $: $,
    settings: load(settingsKey) || { sound: true, feedUrl: '', feedEvery: 15 },

    registerTool: function (t) { tools.push(t); },

    saveSettings: function () { localStorage.setItem(settingsKey, JSON.stringify(FH.settings)); },

    toast: function (msg, ms) {
      var el = $('toast');
      el.textContent = msg;
      el.hidden = false;
      clearTimeout(FH._tt);
      FH._tt = setTimeout(function () { el.hidden = true; }, ms || 3200);
    },

    openSheet: function (title, html, onMount) {
      $('sheetTitle').textContent = title;
      $('sheetBody').innerHTML = html;
      $('sheet').hidden = false;
      if (onMount) onMount($('sheetBody'));
    },
    closeSheet: function () { $('sheet').hidden = true; $('sheetBody').innerHTML = ''; },

    esc: function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    },

    show: function (id) {
      tools.forEach(function (t) {
        var on = t.id === id;
        $('tool-' + t.id).hidden = !on;
        var tab = $('tab-' + t.id);
        if (tab) tab.classList.toggle('on', on);
        if (on && t.onShow) t.onShow();
        if (!on && current === t.id && t.onHide) t.onHide();
      });
      current = id;
      localStorage.setItem('fh.tab', id);
    },

    start: function () {
      var nav = $('tabs');
      tools.forEach(function (t) {
        var b = document.createElement('button');
        b.id = 'tab-' + t.id;
        b.innerHTML = t.icon + '<span>' + FH.esc(t.label) + '</span>';
        b.onclick = function () { FH.show(t.id); };
        nav.appendChild(b);
        if (t.init) t.init();
      });
      $('sheetClose').onclick = FH.closeSheet;
      $('gear').onclick = openSettings;
      var saved = localStorage.getItem('fh.tab');
      FH.show(tools.some(function (t) { return t.id === saved; }) ? saved : tools[0].id);
      keepAwake();
      if ('serviceWorker' in navigator && location.protocol === 'https:') {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      }
    }
  };

  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }

  // Keep the screen on during streams (iOS 16.4+; older phones: set Auto-Lock to Never).
  function keepAwake() {
    if (!('wakeLock' in navigator)) return;
    var lock = null;
    function req() { navigator.wakeLock.request('screen').then(function (l) { lock = l; }).catch(function () {}); }
    req();
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') req(); });
  }

  function openSettings() {
    var parts = tools.map(function (t) { return t.settingsHtml ? t.settingsHtml() : ''; }).join('');
    FH.openSheet('SETTINGS',
      '<label class="toggle"><input type="checkbox" id="setSound"' + (FH.settings.sound ? ' checked' : '') + '> Wheel sound</label>' +
      parts +
      '<p class="fine">Filthy Hits Stream Tools v' + VERSION + '</p>',
      function () {
        $('setSound').onchange = function () { FH.settings.sound = this.checked; FH.saveSettings(); };
        tools.forEach(function (t) { if (t.settingsMount) t.settingsMount(); });
      });
  }

  window.FH = FH;
})();
