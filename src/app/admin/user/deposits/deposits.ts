import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DepositsService } from '@services/deposits';
import { CompanyContextService } from '@services/company-context';
import { DepositInterface, DepositProductStockInterface } from '@interfaces/deposit';
import { MapComponent, MapMarker } from '@components/map/map';

@Component({
  selector: 'app-deposits',
  standalone: true,
  imports: [CommonModule, FormsModule, MapComponent],
  styleUrl: './deposits.scss',
  templateUrl: './deposits.html',
})
export class Deposits {
  private readonly depositsService = inject(DepositsService);
  private readonly companyContext = inject(CompanyContextService);

  readonly activeCompany = this.companyContext.activeCompany;

  readonly deposits = signal<DepositInterface[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  // Create / Edit modal state
  readonly isModalOpen = signal<boolean>(false);
  readonly isSaving = signal<boolean>(false);
  readonly editingDepositUuid = signal<string | null>(null);
  readonly formError = signal<string | null>(null);

  readonly formName = signal<string>('');
  readonly formAddress = signal<string>('');
  readonly formPhone = signal<string>('');
  readonly formNotes = signal<string>('');
  readonly formLat = signal<number | null>(null);
  readonly formLng = signal<number | null>(null);
  readonly formIsDefault = signal<boolean>(false);
  readonly formActive = signal<boolean>(true);
  readonly isLocatingGps = signal<boolean>(false);

  // Stock modal state
  readonly isStockModalOpen = signal<boolean>(false);
  readonly selectedDepositForStock = signal<DepositInterface | null>(null);
  readonly depositstock = signal<DepositProductStockInterface[]>([]);
  readonly isLoadingStock = signal<boolean>(false);

  readonly mapCenter = computed<[number, number]>(() => {
    const lat = this.formLat();
    const lng = this.formLng();
    if (lat !== null && lng !== null && !Number.isNaN(lat) && !Number.isNaN(lng)) {
      return [lng, lat];
    }
    const cmp = this.activeCompany();
    if (cmp?.cmp_lat && cmp?.cmp_lng) {
      return [Number(cmp.cmp_lng), Number(cmp.cmp_lat)];
    }
    return [-64.1888, -31.4201];
  });

  readonly mapMarkers = computed<MapMarker[]>(() => {
    const lat = this.formLat();
    const lng = this.formLng();
    if (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng)) {
      return [];
    }
    return [
      {
        id: 'deposit-pin',
        lat,
        lng,
        title: this.formName() || 'Depósito',
        color: '#6366f1',
        label: 'D',
      },
    ];
  });

  constructor() {
    effect(() => {
      const cmp = this.activeCompany();
      if (cmp?.cmp_uuid) {
        this.loadDeposits(cmp.cmp_uuid);
      } else {
        this.deposits.set([]);
      }
    });
  }

  loadDeposits(cmpUuid: string): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.depositsService.getDeposits(cmpUuid).subscribe({
      next: (res) => {
        this.deposits.set(res.data || []);
        this.isLoading.set(false);
      },
      error: (err) => {
        this.errorMessage.set(err?.error?.message || 'No se pudieron cargar los depósitos.');
        this.isLoading.set(false);
      },
    });
  }

  openCreateModal(): void {
    this.editingDepositUuid.set(null);
    this.formName.set('');
    this.formAddress.set('');
    this.formPhone.set('');
    this.formNotes.set('');
    this.formLat.set(null);
    this.formLng.set(null);
    this.formIsDefault.set(this.deposits().length === 0);
    this.formActive.set(true);
    this.formError.set(null);
    this.isModalOpen.set(true);
  }

  openEditModal(deposit: DepositInterface): void {
    this.editingDepositUuid.set(deposit.dep_uuid);
    this.formName.set(deposit.dep_name || '');
    this.formAddress.set(deposit.dep_address || '');
    this.formPhone.set(deposit.dep_phone || '');
    this.formNotes.set(deposit.dep_notes || '');
    this.formLat.set(deposit.dep_lat !== null && deposit.dep_lat !== undefined ? Number(deposit.dep_lat) : null);
    this.formLng.set(deposit.dep_lng !== null && deposit.dep_lng !== undefined ? Number(deposit.dep_lng) : null);
    this.formIsDefault.set(!!deposit.dep_isdefault);
    this.formActive.set(!!deposit.dep_active);
    this.formError.set(null);
    this.isModalOpen.set(true);
  }

  closeModal(): void {
    this.isModalOpen.set(false);
  }

  onMapPointSelect(coords: { lng: number; lat: number }): void {
    this.formLat.set(Number(coords.lat.toFixed(6)));
    this.formLng.set(Number(coords.lng.toFixed(6)));
  }

  useCurrentGps(): void {
    if (!navigator.geolocation) {
      this.formError.set('La geolocalización no está disponible en este navegador.');
      return;
    }
    this.isLocatingGps.set(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.formLat.set(Number(pos.coords.latitude.toFixed(6)));
        this.formLng.set(Number(pos.coords.longitude.toFixed(6)));
        this.isLocatingGps.set(false);
      },
      () => {
        this.formError.set('No se pudo obtener la ubicación actual.');
        this.isLocatingGps.set(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  saveDeposit(): void {
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid) return;

    const name = this.formName().trim();
    if (!name) {
      this.formError.set('El nombre del depósito es obligatorio.');
      return;
    }

    this.isSaving.set(true);
    this.formError.set(null);

    const payload: Partial<DepositInterface> = {
      cmp_uuid: cmp.cmp_uuid,
      dep_name: name,
      dep_address: this.formAddress().trim() || null,
      dep_phone: this.formPhone().trim() || null,
      dep_notes: this.formNotes().trim() || null,
      dep_lat: this.formLat(),
      dep_lng: this.formLng(),
      dep_isdefault: this.formIsDefault(),
      dep_active: this.formActive(),
    };

    const editingUuid = this.editingDepositUuid();
    const request$ = editingUuid
      ? this.depositsService.updateDeposit(cmp.cmp_uuid, editingUuid, payload)
      : this.depositsService.saveDeposit(payload);

    request$.subscribe({
      next: () => {
        this.isSaving.set(false);
        this.isModalOpen.set(false);
        this.loadDeposits(cmp.cmp_uuid);
      },
      error: (err) => {
        this.isSaving.set(false);
        this.formError.set(err?.error?.message || 'Error al guardar el depósito.');
      },
    });
  }

  deleteDeposit(deposit: DepositInterface): void {
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid) return;
    if (!confirm(`¿Desea eliminar el depósito "${deposit.dep_name}"?`)) return;

    this.depositsService.deleteDeposit(cmp.cmp_uuid, deposit.dep_uuid).subscribe({
      next: () => this.loadDeposits(cmp.cmp_uuid),
      error: (err) => {
        this.errorMessage.set(err?.error?.message || 'No se pudo eliminar el depósito.');
      },
    });
  }

  openStockModal(deposit: DepositInterface): void {
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid) return;
    this.selectedDepositForStock.set(deposit);
    this.depositstock.set([]);
    this.isStockModalOpen.set(true);
    this.isLoadingStock.set(true);

    this.depositsService.getDepositStock(cmp.cmp_uuid, deposit.dep_uuid).subscribe({
      next: (res) => {
        this.depositstock.set(res.data || []);
        this.isLoadingStock.set(false);
      },
      error: () => {
        this.isLoadingStock.set(false);
      },
    });
  }

  closeStockModal(): void {
    this.isStockModalOpen.set(false);
  }
}

