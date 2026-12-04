import { Injectable, OnDestroy, signal } from '@angular/core';

export const PWA_UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
export const PWA_UPDATE_CHECK_COOLDOWN_MS = 5 * 60 * 1000;
export const PWA_WAITING_CONFIRMATION_MS = 400;
export const PWA_BANNER_DISMISSED_STORAGE_KEY = 'ats_pwa_update_banner_dismissed';

const RELOAD_FALLBACK_TIMEOUT_MS = 4000;

@Injectable({
  providedIn: 'root'
})
export class PwaService implements OnDestroy {
  private _deferredPrompt: any = null;

  // Reactive state
  readonly isInstallable = signal<boolean>(false);
  readonly hasUpdate = signal<boolean>(false);
  readonly isUpdating = signal<boolean>(false);
  readonly isBannerDismissed = signal<boolean>(this._readDismissedFromSession());
  readonly isSupported = signal<boolean>(typeof navigator !== 'undefined' && 'serviceWorker' in navigator);

  private _registration: ServiceWorkerRegistration | null = null;
  private _waitingWorker: ServiceWorker | null = null;
  private _lastNotifiedWorker: ServiceWorker | null = null;
  private _waitingWorkerListenerTarget: ServiceWorker | null = null;
  private _waitingWorkerStateChangeListener: (() => void) | null = null;
  private _userRequestedUpdate = false;
  private _refreshing = false;
  private _isDestroyed = false;
  private _controllerChangeBound = false;
  private _lastUpdateCheckAt = Number.NEGATIVE_INFINITY;
  private _updateCheckIntervalId: ReturnType<typeof setInterval> | null = null;
  private _pendingUpdateConfirmationTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private _reloadFallbackTimeoutId: ReturnType<typeof setTimeout> | null = null;

  private readonly _onBeforeInstallPrompt = (e: Event): void => {
    e.preventDefault();
    this._deferredPrompt = e;
    this.isInstallable.set(true);
  };

  private readonly _onAppInstalled = (): void => {
    this._deferredPrompt = null;
    this.isInstallable.set(false);
    console.log('[PWA] Application successfully installed');
  };

  private readonly _onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      void this.checkForUpdates();
    }
  };

  private readonly _onOnline = (): void => {
    void this.checkForUpdates();
  };

  private readonly _onControllerChange = (): void => {
    if (this._userRequestedUpdate && !this._refreshing) {
      this._refreshing = true;
      this._clearReloadFallbackTimeout();
      this._reloadPage();
    }
  };

  constructor() {
    this._initPwa();
  }

  ngOnDestroy(): void {
    this._isDestroyed = true;

    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeinstallprompt', this._onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', this._onAppInstalled);
      window.removeEventListener('online', this._onOnline);
    }

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }

    if (this._controllerChangeBound && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('controllerchange', this._onControllerChange);
      this._controllerChangeBound = false;
    }

    if (this._updateCheckIntervalId !== null) {
      clearInterval(this._updateCheckIntervalId);
      this._updateCheckIntervalId = null;
    }

    this._detachWaitingWorkerListener();
    this._clearPendingUpdateConfirmationTimeout();
    this._clearReloadFallbackTimeout();
  }

  private _readDismissedFromSession(): boolean {
    if (typeof sessionStorage === 'undefined') return false;
    try {
      return sessionStorage.getItem(PWA_BANNER_DISMISSED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private _writeDismissedToSession(): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.setItem(PWA_BANNER_DISMISSED_STORAGE_KEY, '1');
    } catch {
      // Ignore storage failures in private browsing or restricted contexts
    }
  }

  private _clearDismissedInSession(): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.removeItem(PWA_BANNER_DISMISSED_STORAGE_KEY);
    } catch {
      // Ignore storage failures in private browsing or restricted contexts
    }
  }

  private _detachWaitingWorkerListener(): void {
    if (this._waitingWorkerListenerTarget && this._waitingWorkerStateChangeListener) {
      this._waitingWorkerListenerTarget.removeEventListener(
        'statechange',
        this._waitingWorkerStateChangeListener
      );
    }
    this._waitingWorkerListenerTarget = null;
    this._waitingWorkerStateChangeListener = null;
  }

  private _initPwa(): void {
    if (typeof window === 'undefined') return;

    // Listen to PWA install prompt
    window.addEventListener('beforeinstallprompt', this._onBeforeInstallPrompt);
    window.addEventListener('appinstalled', this._onAppInstalled);

    // Register Service Worker and automatic update triggers in supporting browsers
    if (this.isSupported()) {
      this._setupUpdateTriggers();
      void this._registerServiceWorker();
    }
  }

  private _setupUpdateTriggers(): void {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this._onOnline);
    }

    this._updateCheckIntervalId = setInterval(() => {
      const isVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
      const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
      if (isVisible && isOnline) {
        void this.checkForUpdates();
      }
    }, PWA_UPDATE_CHECK_INTERVAL_MS);
  }

  private _markUpdateAvailable(
    worker: ServiceWorker,
    options: { resetDismissal: boolean }
  ): void {
    if (this._registration && this._registration.waiting !== worker) {
      return;
    }

    if (worker === this._lastNotifiedWorker) {
      return;
    }

    this._clearPendingUpdateConfirmationTimeout();
    this._detachWaitingWorkerListener();
    this._waitingWorker = worker;
    this._lastNotifiedWorker = worker;

    const onWaitingWorkerStateChange = (): void => {
      if (
        worker.state === 'activating' ||
        worker.state === 'activated' ||
        worker.state === 'redundant'
      ) {
        if (this._waitingWorker === worker) {
          this._waitingWorker = null;
        }
        this.hasUpdate.set(false);
        this.isUpdating.set(false);
        this._detachWaitingWorkerListener();
      }
    };

    this._waitingWorkerListenerTarget = worker;
    this._waitingWorkerStateChangeListener = onWaitingWorkerStateChange;
    worker.addEventListener('statechange', onWaitingWorkerStateChange);

    if (options.resetDismissal) {
      this._clearDismissedInSession();
      this.isBannerDismissed.set(false);
    }

    this.hasUpdate.set(true);
  }

  private _clearPendingUpdateConfirmationTimeout(): void {
    if (this._pendingUpdateConfirmationTimeoutId !== null) {
      clearTimeout(this._pendingUpdateConfirmationTimeoutId);
      this._pendingUpdateConfirmationTimeoutId = null;
    }
  }

  private _clearReloadFallbackTimeout(): void {
    if (this._reloadFallbackTimeoutId !== null) {
      clearTimeout(this._reloadFallbackTimeoutId);
      this._reloadFallbackTimeoutId = null;
    }
  }

  private _reloadPage(): void {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }

  private async _registerServiceWorker(): Promise<void> {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      if (this._isDestroyed) return;

      this._registration = registration;
      this._lastUpdateCheckAt = Date.now();

      // Check if there is an update already waiting from a previous navigation
      if (registration.waiting) {
        this._markUpdateAvailable(registration.waiting, { resetDismissal: false });
      }

      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (newWorker) {
          newWorker.addEventListener('statechange', () => {
            if (
              newWorker.state === 'installed' &&
              navigator.serviceWorker.controller &&
              registration.waiting === newWorker
            ) {
              this._clearPendingUpdateConfirmationTimeout();
              this._pendingUpdateConfirmationTimeoutId = setTimeout(() => {
                this._pendingUpdateConfirmationTimeoutId = null;
                if (
                  !this._isDestroyed &&
                  newWorker.state === 'installed' &&
                  this._registration?.waiting === newWorker
                ) {
                  this._markUpdateAvailable(newWorker, { resetDismissal: true });
                }
              }, PWA_WAITING_CONFIRMATION_MS);
            }
          });
        }
      });

      // Reload only when the user explicitly confirmed an update via activateUpdate()
      if (!this._controllerChangeBound) {
        navigator.serviceWorker.addEventListener('controllerchange', this._onControllerChange);
        this._controllerChangeBound = true;
      }

      // Request Background Sync if supported
      await this.requestBackgroundSync('sync-orders');
    } catch (err) {
      console.warn('[PWA] Service Worker registration failed:', err);
    }
  }

  /**
   * Checks the registered Service Worker for a newer version, respecting cooldown unless forced.
   */
  public async checkForUpdates(force: boolean = false): Promise<boolean> {
    if (!this._registration) return false;
    if (!force && this.hasUpdate()) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

    const now = Date.now();
    if (!force && now - this._lastUpdateCheckAt < PWA_UPDATE_CHECK_COOLDOWN_MS) {
      return false;
    }

    this._lastUpdateCheckAt = now;

    try {
      await this._registration.update();
      return true;
    } catch (err) {
      console.warn('[PWA] Service Worker update check failed:', err);
      return false;
    }
  }

  /**
   * Hides the update notification banner for the current session until a newer version is detected.
   */
  public dismissBanner(): void {
    this.isBannerDismissed.set(true);
    this._writeDismissedToSession();
  }

  /**
   * Prompts the user to install the PWA on device.
   */
  public async promptInstall(): Promise<boolean> {
    if (!this._deferredPrompt) return false;

    this._deferredPrompt.prompt();
    const { outcome } = await this._deferredPrompt.userChoice;
    this._deferredPrompt = null;
    this.isInstallable.set(false);
    return outcome === 'accepted';
  }

  /**
   * Activates pending worker update and reloads the application.
   */
  public activateUpdate(): void {
    const worker = this._waitingWorker ?? this._registration?.waiting ?? null;
    if (!worker) return;

    this._clearPendingUpdateConfirmationTimeout();
    this._clearDismissedInSession();

    if (worker.state === 'activated') {
      this.hasUpdate.set(false);
      this._waitingWorker = null;
      this._detachWaitingWorkerListener();
      return;
    }

    this._userRequestedUpdate = true;
    this.isUpdating.set(true);
    worker.postMessage({ action: 'SKIP_WAITING' });

    this._clearReloadFallbackTimeout();
    this._reloadFallbackTimeoutId = setTimeout(() => {
      this._reloadFallbackTimeoutId = null;
      if (this._userRequestedUpdate && !this._refreshing) {
        this._refreshing = true;
        this._reloadPage();
      }
    }, RELOAD_FALLBACK_TIMEOUT_MS);
  }

  /**
   * Registers a W3C Background Sync event tag.
   */
  public async requestBackgroundSync(tag: string = 'sync-orders'): Promise<boolean> {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false;

    try {
      const reg = await navigator.serviceWorker.ready;
      if ('sync' in reg) {
        await (reg as any).sync.register(tag);
        return true;
      }
    } catch (err) {
      console.warn(`[PWA] Background Sync for tag '${tag}' not supported or failed:`, err);
    }
    return false;
  }
}
