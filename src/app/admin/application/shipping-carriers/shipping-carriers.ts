import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ShippingCarriersService } from '@services/shipping-carriers';
import { ShippingCarrierInterface } from '@interfaces/shipping-carrier';

@Component({
  selector: 'app-shipping-carriers',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './shipping-carriers.html',
  styleUrl: './shipping-carriers.scss'
})
export class ShippingCarriers implements OnInit {
  private readonly _shippingCarriersService = inject(ShippingCarriersService);

  readonly carriers = signal<ShippingCarrierInterface[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly isSaving = signal<boolean>(false);
  readonly successMessage = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);

  readonly isModalOpen = signal<boolean>(false);
  readonly editingUuid = signal<string | null>(null);
  readonly formCode = signal<string>('');
  readonly formName = signal<string>('');
  readonly formApiKey = signal<string>('');
  readonly formApiEndpoint = signal<string>('');
  readonly formTrackingUrl = signal<string>('');
  readonly formActive = signal<boolean>(true);

  public ngOnInit(): void {
    this.loadCarriers();
  }

  public loadCarriers(): void {
    this.isLoading.set(true);
    this._shippingCarriersService.getAllCarriers().subscribe({
      next: (res) => {
        this.carriers.set(res?.data || []);
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Error al cargar proveedores:', err);
        this.errorMessage.set('No se pudieron cargar los proveedores de envío.');
        this.isLoading.set(false);
      }
    });
  }

  public openCreateModal(): void {
    this.editingUuid.set(null);
    this.formCode.set('');
    this.formName.set('');
    this.formApiKey.set('');
    this.formApiEndpoint.set('');
    this.formTrackingUrl.set('');
    this.formActive.set(true);
    this.isModalOpen.set(true);
  }

  public openEditModal(carrier: ShippingCarrierInterface): void {
    this.editingUuid.set(carrier.shpc_uuid);
    this.formCode.set(carrier.shpc_code);
    this.formName.set(carrier.shpc_name);
    this.formApiKey.set(carrier.shpc_apikey || '');
    this.formApiEndpoint.set(carrier.shpc_apiendpoint || '');
    this.formTrackingUrl.set(carrier.shpc_trackingurl || '');
    this.formActive.set(carrier.shpc_active);
    this.isModalOpen.set(true);
  }

  public closeModal(): void {
    this.isModalOpen.set(false);
  }

  public saveCarrier(): void {
    if (!this.formCode().trim() || !this.formName().trim()) {
      alert('Completá el código y nombre del proveedor.');
      return;
    }

    this.isSaving.set(true);
    const payload = {
      shpc_code: this.formCode().trim().toUpperCase(),
      shpc_name: this.formName().trim(),
      shpc_apikey: this.formApiKey().trim() || null,
      shpc_apiendpoint: this.formApiEndpoint().trim() || null,
      shpc_trackingurl: this.formTrackingUrl().trim() || null,
      shpc_active: this.formActive()
    };

    const editing = this.editingUuid();
    const req$ = editing
      ? this._shippingCarriersService.updateCarrier(editing, payload)
      : this._shippingCarriersService.createCarrier(payload);

    req$.subscribe({
      next: () => {
        this.isSaving.set(false);
        this.isModalOpen.set(false);
        this.successMessage.set('Proveedor guardado correctamente.');
        setTimeout(() => this.successMessage.set(null), 3000);
        this.loadCarriers();
      },
      error: (err) => {
        console.error('Error al guardar proveedor:', err);
        alert(err.error?.error || 'No se pudo guardar el proveedor.');
        this.isSaving.set(false);
      }
    });
  }

  public deleteCarrier(shpcUuid: string): void {
    if (!confirm('¿Eliminar este proveedor del catálogo global?')) return;
    this._shippingCarriersService.deleteCarrier(shpcUuid).subscribe({
      next: () => {
        this.successMessage.set('Proveedor eliminado.');
        setTimeout(() => this.successMessage.set(null), 3000);
        this.loadCarriers();
      },
      error: (err) => alert(err.error?.error || 'No se pudo eliminar.')
    });
  }
}
