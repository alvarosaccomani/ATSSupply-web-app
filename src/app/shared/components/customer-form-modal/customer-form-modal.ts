import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CustomerService, normalizeSearchText } from '@services/customers';
import { CompanyContextService } from '@services/company-context';
import { GeocodingService } from '@services/geocoding';
import { CustomerInterface, CustomerStreetSide } from '@interfaces/customer';
import { PriceTierInterface } from '@interfaces/price-tier';
import { MapComponent, MapMarker } from '@components/map/map';

export type CustomerFormTierCode = 'A' | 'B' | 'C' | string;

export interface CustomerModalData {
  id?: string;
  cus_uuid?: string;
  name?: string;
  cus_name?: string;
  address?: string;
  cus_address?: string;
  phone?: string;
  cus_phone?: string;
  contactName?: string | null;
  cus_contactname?: string | null;
  notes?: string | null;
  cus_notes?: string | null;
  businessHours?: string | null;
  cus_businesshours?: string | null;
  streetSide?: CustomerStreetSide | null;
  cus_streetside?: CustomerStreetSide | null;
  requiresInvoice?: boolean;
  cus_requiresinvoice?: boolean;
  active?: boolean;
  cus_active?: boolean;
  tier?: CustomerFormTierCode;
  prct_uuid?: string;
  hasCredit?: boolean;
  cus_hascredit?: boolean;
  lat?: number | null;
  cus_lat?: number | null;
  lng?: number | null;
  cus_lng?: number | null;
}

export interface DuplicateCustomerSuggestion {
  id: string;
  name: string;
  address: string;
  tier: string;
  reason: 'DIRECCION' | 'NOMBRE' | 'AMBOS';
  customer: CustomerModalData;
}

@Component({
  selector: 'app-customer-form-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, MapComponent],
  templateUrl: './customer-form-modal.html',
  styleUrl: './customer-form-modal.scss'
})
export class CustomerFormModal implements OnChanges {
  private readonly _customerService = inject(CustomerService);
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _geocodingService = inject(GeocodingService);

  @Input() isOpen = false;
  @Input() customer: CustomerModalData | null = null;
  @Input() priceTiers: PriceTierInterface[] = [];
  @Input() existingCustomers: CustomerModalData[] = [];

  @Output() closed = new EventEmitter<void>();
  @Output() saved = new EventEmitter<CustomerInterface>();
  @Output() existingSelected = new EventEmitter<CustomerModalData>();

  // Señales internas sincronizadas desde @Input()
  private readonly _existingCustomers = signal<CustomerModalData[]>([]);
  private readonly _editingCustomerId = signal<string | null>(null);

  // Rol del usuario activo (solo el Dueño puede ver/habilitar cuenta corriente)
  readonly isOwner = this._companyContext.isOwner;

  // Estados del Formulario
  readonly isEditing = computed<boolean>(() => Boolean(this._editingCustomerId()));
  readonly isSaving = signal<boolean>(false);
  readonly isLocating = signal<boolean>(false);
  readonly isResolvingAddress = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  // Campos reactivos
  readonly name = signal<string>('');
  readonly address = signal<string>('');
  readonly phone = signal<string>('');
  readonly notes = signal<string>('');
  readonly businessHours = signal<string>('');
  readonly streetSide = signal<string>('');
  readonly requiresInvoice = signal<boolean>(false);
  readonly active = signal<boolean>(true);
  readonly tier = signal<string>('C');
  readonly hasCredit = signal<boolean>(false);
  readonly lat = signal<number | null>(null);
  readonly lng = signal<number | null>(null);

  // Detección reactiva de posibles clientes duplicados (solo en modo alta)
  readonly possibleDuplicates = computed<DuplicateCustomerSuggestion[]>(() => {
    if (this.isEditing()) return [];

    const existing = this._existingCustomers();
    if (!existing || existing.length === 0) return [];

    const nameQuery = normalizeSearchText(this.name());
    const addrQuery = normalizeSearchText(this.address());

    const checkName = nameQuery.length >= 3;
    const checkAddr = addrQuery.length >= 3;
    if (!checkName && !checkAddr) return [];

    const addrTokens = checkAddr
      ? addrQuery.split(' ').filter((t) => t.length >= 3 || /^\d+$/.test(t))
      : [];

    const scored: { score: number; item: DuplicateCustomerSuggestion }[] = [];

    for (const cus of existing) {
      const id = cus.id || cus.cus_uuid || '';
      const rawName = cus.name || cus.cus_name || '';
      const rawAddress = cus.address || cus.cus_address || '';
      if (!id) continue;

      const cusName = normalizeSearchText(rawName);
      const cusAddr = normalizeSearchText(rawAddress);

      let addrScore = 0;
      if (checkAddr && cusAddr) {
        if (cusAddr === addrQuery) {
          addrScore = 100;
        } else if (cusAddr.includes(addrQuery) || (cusAddr.length >= 4 && addrQuery.includes(cusAddr))) {
          addrScore = 75;
        } else if (addrTokens.length > 0) {
          const matchedTokens = addrTokens.filter((t) => cusAddr.includes(t));
          const hasNumberMatch = matchedTokens.some((t) => /^\d+$/.test(t));
          const hasWordMatch = matchedTokens.some((t) => !/^\d+$/.test(t) && t.length >= 4);
          if (hasNumberMatch && hasWordMatch) {
            addrScore = 70;
          } else if (matchedTokens.length >= 2) {
            addrScore = 55;
          }
        }
      }

      let nameScore = 0;
      if (checkName && cusName) {
        if (cusName === nameQuery) {
          nameScore = 60;
        } else if (cusName.includes(nameQuery) || (cusName.length >= 4 && nameQuery.includes(cusName))) {
          nameScore = 40;
        }
      }

      const totalScore = addrScore + nameScore;
      if (totalScore >= 40) {
        const reason: DuplicateCustomerSuggestion['reason'] =
          addrScore > 0 && nameScore > 0
            ? 'AMBOS'
            : addrScore > 0
              ? 'DIRECCION'
              : 'NOMBRE';

        scored.push({
          score: totalScore,
          item: {
            id,
            name: rawName,
            address: rawAddress,
            tier: cus.tier || 'C',
            reason,
            customer: cus
          }
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 3).map((s) => s.item);
  });

  // Centro reactivo para el mapa de geolocalización
  readonly customerMapCenter = computed<[number, number]>(() => {
    const lat = this.lat();
    const lng = this.lng();
    if (lat != null && lng != null) {
      return [lng, lat];
    }
    const comp = this._companyContext.activeCompany();
    if (comp?.cmp_lat != null && comp?.cmp_lng != null) {
      return [Number(comp.cmp_lng), Number(comp.cmp_lat)];
    }
    return [-64.1888, -31.4201];
  });

  // Pin reactivo en el mapa
  readonly customerMapMarkers = computed<MapMarker[]>(() => {
    const lat = this.lat();
    const lng = this.lng();
    if (lat == null || lng == null) return [];

    const label = this.name().trim() || 'Ubicación seleccionada';
    return [
      {
        id: 'customer-pin',
        lng,
        lat,
        title: label,
        color: '#ef4444',
        draggable: true,
        popupHtml: `<strong>${label}</strong><br><span class="text-muted small">Arrastrá el pin para ajustar la entrada</span>`
      }
    ];
  });

  public ngOnChanges(changes: SimpleChanges): void {
    if (changes['existingCustomers']) {
      this._existingCustomers.set(this.existingCustomers ?? []);
    }
    if (changes['customer']) {
      this._editingCustomerId.set(this.customer?.id || this.customer?.cus_uuid || null);
    }
    if (changes['isOpen'] && this.isOpen) {
      this._editingCustomerId.set(this.customer?.id || this.customer?.cus_uuid || null);
      this._resetForm();
    }
  }

  public selectExistingCustomer(customer: CustomerModalData): void {
    if (this.isSaving()) return;
    this.existingSelected.emit(customer);
    this.closed.emit();
  }

  private _resetForm(): void {
    this.errorMessage.set(null);
    this.isSaving.set(false);
    this.isLocating.set(false);
    this.isResolvingAddress.set(false);

    if (this.customer) {
      this.name.set(this.customer.name || this.customer.cus_name || '');
      this.address.set(this.customer.address || this.customer.cus_address || '');
      this.phone.set(this.customer.phone || this.customer.cus_phone || '');
      this.notes.set(this.customer.notes || this.customer.cus_notes || '');
      this.businessHours.set(this.customer.businessHours || this.customer.cus_businesshours || '');
      this.streetSide.set(this.customer.streetSide || this.customer.cus_streetside || '');
      this.requiresInvoice.set(Boolean(this.customer.requiresInvoice ?? this.customer.cus_requiresinvoice));
      this.active.set((this.customer.active ?? this.customer.cus_active) !== false);
      this.tier.set(this.customer.tier || 'C');
      this.hasCredit.set(Boolean(this.customer.hasCredit ?? this.customer.cus_hascredit));
      this.lat.set(this.customer.lat ?? this.customer.cus_lat ?? null);
      this.lng.set(this.customer.lng ?? this.customer.cus_lng ?? null);
    } else {
      this.name.set('');
      this.address.set('');
      this.phone.set('');
      this.notes.set('');
      this.businessHours.set('');
      this.streetSide.set('');
      this.requiresInvoice.set(false);
      this.active.set(true);
      this.tier.set('C');
      this.hasCredit.set(false);
      this.lat.set(null);
      this.lng.set(null);
    }
  }

  public async onMapPointSelected(coords: { lng: number; lat: number }): Promise<void> {
    const lat = Number(coords.lat.toFixed(6));
    const lng = Number(coords.lng.toFixed(6));
    this.lat.set(lat);
    this.lng.set(lng);
    await this._resolveAddressFromCoords(lat, lng);
  }

  public clearGps(): void {
    this.lat.set(null);
    this.lng.set(null);
  }

  public getCurrentLocation(): void {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      this.errorMessage.set('La geolocalización no está soportada en este dispositivo.');
      return;
    }

    this.isLocating.set(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        this.isLocating.set(false);
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        this.lat.set(lat);
        this.lng.set(lng);
        await this._resolveAddressFromCoords(lat, lng);
      },
      (err) => {
        this.isLocating.set(false);
        let msg = 'No se pudo obtener la posición GPS.';
        if (err.code === err.PERMISSION_DENIED) {
          msg = 'Permiso denegado para acceder al GPS del dispositivo.';
        }
        this.errorMessage.set(msg);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  private async _resolveAddressFromCoords(lat: number, lng: number): Promise<void> {
    this.isResolvingAddress.set(true);
    try {
      const resolved = await this._geocodingService.reverseGeocode(lat, lng);
      if (resolved) {
        this.address.set(resolved);
      }
    } finally {
      this.isResolvingAddress.set(false);
    }
  }

  public closeModal(): void {
    if (this.isSaving()) return;
    this.closed.emit();
  }

  public saveCustomer(): void {
    const name = this.name().trim();
    const address = this.address().trim();

    if (!name) {
      this.errorMessage.set('El nombre o razón social del cliente es obligatorio.');
      return;
    }

    if (!address) {
      this.errorMessage.set('La dirección del cliente es obligatoria.');
      return;
    }

    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmp_uuid) {
      this.errorMessage.set('No hay una empresa activa seleccionada.');
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);

    const selectedTierCode = this.tier();
    const matchingTier = this.priceTiers.find(
      (t) => t.prct_code?.toUpperCase() === selectedTierCode
    );

    const rawSide = this.streetSide().trim().toUpperCase();
    const normalizedSide: CustomerStreetSide | null =
      rawSide === 'IZQUIERDA' || rawSide === 'DERECHA' ? rawSide : null;

    const payload: Partial<CustomerInterface> = {
      cmp_uuid,
      prct_uuid: matchingTier?.prct_uuid,
      cus_name: name.toUpperCase(),
      cus_address: address,
      cus_phone: this.phone().trim(),
      cus_notes: this.notes().trim() || null,
      cus_businesshours: this.businessHours().trim() || null,
      cus_streetside: normalizedSide,
      cus_requiresinvoice: this.requiresInvoice(),
      cus_lat: this.lat(),
      cus_lng: this.lng(),
      cus_hascredit: this.isOwner() ? this.hasCredit() : false,
      cus_active: this.isEditing() ? this.active() : true
    };

    const customerId = this.customer?.id || this.customer?.cus_uuid;

    if (customerId) {
      this._customerService.updateCustomer(cmp_uuid, customerId, payload).subscribe({
        next: (res) => {
          this.isSaving.set(false);
          const updated = res?.data || ({ ...payload, cus_uuid: customerId } as CustomerInterface);
          this.saved.emit(updated);
          this.closeModal();
        },
        error: (err) => {
          this.isSaving.set(false);
          console.error('Error al actualizar cliente:', err);
          this.errorMessage.set(err?.error?.error || err?.error?.message || 'Error al actualizar cliente.');
        }
      });
    } else {
      this._customerService.saveCustomer(payload).subscribe({
        next: (res) => {
          this.isSaving.set(false);
          const created = res?.data || ({ ...payload } as CustomerInterface);
          this.saved.emit(created);
          this.closeModal();
        },
        error: (err) => {
          this.isSaving.set(false);
          console.error('Error al registrar cliente:', err);
          this.errorMessage.set(err?.error?.error || err?.error?.message || 'Error al registrar cliente.');
        }
      });
    }
  }
}
