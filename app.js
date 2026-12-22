/* Filthy Hits Stream Tools - app shell.
 * Every feature is a "tool" that registers itself with FH.registerTool().
 * To add a new tool later: add a <section class="tool" id="tool-NAME"> in index.html,
 * a tools/NAME.js file that calls FH.registerTool({...}), and its <script> tag. That's it.
 */
(function () {
  'use strict';
  var VERSION = '4.5.0';   // keep in sync with version.json and sw.js
  var tools = [];
  var current = null;
  var settingsKey = 'fh.settings.v1';
  var $ = function (id) { return document.getElementById(id); };

  var FH = {
    version: VERSION,
    $: $,
    settings: load(settingsKey) || {},

    registerTool: function (t) { tools.push(t); },

    // Offline index of every English Pokemon card (cached on the phone after the first load).
    cardIndex: fetch('data/cards.json').then(function (r) {
      if (!r.ok) throw new Error('index ' + r.status);
      return r.json();
    }).then(function (json) { return window.CardCore.loadIndex(json); }),

    // v3.9: local Pokedex for the on-screen facts (cached by the service worker; no per-scan calls).
    dex: fetch('data/dex.json').then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && window.FunFacts) window.FunFacts.load(j); return j; }).catch(function () { return null; }),

    // v4.1: English names for Japanese sets (Limitless TCG translations), so every card reads in English.
    jaSets: fetch('data/ja-sets-en.json').then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && window.FunFacts) window.FunFacts.loadSets(j); return j; }).catch(function () { return null; }),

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
      // One tool = no tab bar, so the screen runs all the way to the bottom.
      nav.hidden = tools.length < 2;
      document.body.classList.toggle('one-tool', tools.length < 2);
      var saved = localStorage.getItem('fh.tab');
      FH.show(tools.some(function (t) { return t.id === saved; }) ? saved : tools[0].id);
      keepAwake();
      watchForUpdates();
      if ('serviceWorker' in navigator && location.protocol === 'https:') {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      }
    }
  };

  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }

  // Updates land by themselves: whenever the app comes back to the screen (and every 10 minutes
  // while it sits idle) it checks version.json. If there's a newer version it reloads quietly,
  // but never with a pop-up open.
  function watchForUpdates() {
    if (location.protocol !== 'https:' && !/[?&]updcheck/.test(location.search)) return;
    var retry = null;
    var check = function () {
      fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (v) {
          if (!v || !v.version || v.version === VERSION) return;
          // Never mid-auction: wait until no card has been on screen for 3 minutes.
          var busy = !$('sheet').hidden || Date.now() - (FH.lastCardAt || 0) < 3 * 60 * 1000;
          if (busy) { clearTimeout(retry); retry = setTimeout(check, 30000); return; }
          // One try per version every 10 minutes, so a half-published update can't loop.
          var last = (sessionStorage.getItem('fh.upd') || '').split('|');
          if (last[0] === v.version && Date.now() - Number(last[1]) < 10 * 60 * 1000) return;
          sessionStorage.setItem('fh.upd', v.version + '|' + Date.now());
          location.reload();
        }).catch(function () {});
    };
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
    setInterval(function () { if (document.visibilityState === 'visible') check(); }, 10 * 60 * 1000);
    setTimeout(check, 4000);
  }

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
    FH.openSheet('Settings',
      parts +
      '<p class="fine">The giveaway wheel now lives in OBS, on the stream itself.</p>' +
      '<p class="fine">Filthy Hits Stream Tools v' + VERSION + '</p>',
      function () {
        tools.forEach(function (t) { if (t.settingsMount) t.settingsMount(); });
      });
  }

  window.FH = FH;
})();
