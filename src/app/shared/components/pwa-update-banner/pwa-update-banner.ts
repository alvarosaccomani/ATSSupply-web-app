import { Component, computed, inject } from '@angular/core';
import { PwaService } from '@services/pwa';

@Component({
  standalone: true,
  imports: [],
  selector: 'app-pwa-update-banner',
  styleUrl: './pwa-update-banner.scss',
  templateUrl: './pwa-update-banner.html',
})
export class PwaUpdateBanner {
  private readonly pwaService = inject(PwaService);

  readonly isVisible = computed(
    () => this.pwaService.hasUpdate() && !this.pwaService.isBannerDismissed()
  );
  readonly isUpdating = this.pwaService.isUpdating;

  onApplyUpdate(): void {
    this.pwaService.activateUpdate();
  }

  onDismiss(): void {
    this.pwaService.dismissBanner();
  }
}
