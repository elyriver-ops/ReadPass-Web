/*
 * ReadPass — Capacitor shell behaviour.
 *
 * Keeps the web app untouched while adding the native details an installed
 * Android build needs: hardware back handling, status-bar colours, keyboard
 * resize and splash-screen dismissal.
 */
(function () {
  'use strict';

  function isNative() {
    return !!(window.Capacitor
      && typeof window.Capacitor.isNativePlatform === 'function'
      && window.Capacitor.isNativePlatform());
  }

  function plugin(name) {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null;
  }

  function visibleModal() {
    const modals = Array.prototype.slice.call(document.querySelectorAll('[id$="Modal"]'));
    for (let i = modals.length - 1; i >= 0; i -= 1) {
      const el = modals[i];
      if (!el.classList.contains('hidden') && el.getAttribute('aria-hidden') !== 'true') return el;
    }
    return null;
  }

  function closePopovers() {
    ['parentNotifDropdown', 'childNotifDropdown', 'parentProfileMenu', 'childProfileMenu']
      .forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
      });
  }

  function init() {
    if (!isNative()) return;

    const StatusBar = plugin('StatusBar');
    function applyStatusBar() {
      if (!StatusBar) return;
      if (StatusBar.setOverlaysWebView) {
        StatusBar.setOverlaysWebView({ overlay: false }).catch(function () {});
      }
      if (StatusBar.setBackgroundColor) {
        StatusBar.setBackgroundColor({ color: '#f8fafc' }).catch(function () {});
      }
      if (StatusBar.setStyle) {
        // LIGHT = dark icons for this light app (Capacitor names the style
        // after the background it is meant for).
        StatusBar.setStyle({ style: 'LIGHT' }).catch(function () {});
      }
    }
    applyStatusBar();
    // Re-apply after the first frame; some Android 15 devices reset the
    // appearance while the splash screen is being removed.
    setTimeout(applyStatusBar, 1200);

    const Splash = plugin('SplashScreen');
    if (Splash && Splash.hide) {
      // Let the first render paint before removing the splash.
      setTimeout(function () {
        Splash.hide().catch(function () {});
      }, 350);
    }

    const App = plugin('App');
    if (!App || !App.addListener) return;

    App.addListener('backButton', function () {
      const backdrop = document.getElementById('mobileSidebarBackdrop');
      if (backdrop && !backdrop.classList.contains('hidden')) {
        if (typeof window.toggleMobileSidebar === 'function') window.toggleMobileSidebar(false);
        return;
      }

      const modal = visibleModal();
      if (modal) {
        if (typeof window.closeModalById === 'function') window.closeModalById(modal.id);
        else modal.classList.add('hidden');
        return;
      }

      closePopovers();

      const parentShell = document.getElementById('parentAppShell');
      const parentVisible = parentShell && !parentShell.classList.contains('hidden');
      const activeNav = document.querySelector('#parentAppShell .rp-nav-item.is-active[data-tab]');
      const activeTab = activeNav ? activeNav.getAttribute('data-tab') : 'overview';
      if (parentVisible && activeTab !== 'overview' && typeof window.switchTab === 'function') {
        window.switchTab('overview');
        return;
      }

      // On the child side, go back to the child home before leaving the app.
      const childTab = Array.prototype.slice
        .call(document.querySelectorAll('[id^="child-tab-"], [id^="tab-child-"]'))
        .find(function (el) {
          return el.id !== 'child-tab-home' && el.offsetParent !== null;
        });
      if (childTab && typeof window.switchChildTab === 'function') {
        window.switchChildTab('home');
        return;
      }

      // At the root, send the app to the background instead of killing it.
      if (App.minimizeApp) App.minimizeApp();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
