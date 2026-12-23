import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { CustomerService } from '@services/customers';
import { ProductService } from '@services/products';
import { OrderService, formatOrderNumber, formatYmdToDisplay, getLocalDateYmd } from '@services/orders';
import { CompanyContextService } from '@services/company-context';
import { AuthService } from '@services/auth';
import { OfflineSyncService } from '@services/offline-sync';
import { IndexedDbService } from '@services/indexed-db';
import { PriceTierService } from '@services/price-tiers';
import { CompanySettingsService } from '@services/company-settings';
import { UserRolesCompanyService } from '@services/user-roles-company';
import { ProductVariantsService } from '@services/product-variants';
import { CompanyShippingCarriersService } from '@services/company-shipping-carriers';
import { CompanyShippingCarrierInterface } from '@interfaces/company-shipping-carrier';
import { CustomerFormModal, CustomerModalData } from '@components/customer-form-modal/customer-form-modal';
import { CustomerSearchSelect } from '@components/customer-search-select/customer-search-select';
import { DriverAssignmentMode, OrderCreateInput, OrderStatus, PaymentMethod } from '@interfaces/order';
import { PriceTierInterface } from '@interfaces/price-tier';
import { CustomerInterface, CustomerStreetSide } from '@interfaces/customer';
import { ProductVariantInterface } from '@interfaces/product-variant';

export type PriceTierCode = 'A' | 'B' | 'C' | string;

export interface PosCustomer {
  id: string;
  name: string;
  tier: PriceTierCode;
  address: string;
  phone: string;
  contactName?: string | null;
  businessHours?: string | null;
  streetSide?: CustomerStreetSide | null;
  requiresInvoice?: boolean;
  lat?: number | null;
  lng?: number | null;
  distanceMeters?: number;
}

export interface PosVariant {
  id: string;
  sku?: string | null;
  size?: string | null;
  color?: string | null;
  stock: number;
  prices: Record<string, number>;
}

export interface PosProduct {
  id: string;
  name: string;
  stock: number;
  reservedStock: number;
  availableStock: number;
  prices: Record<string, number>;
  rawPrices?: any[];
  variants?: PosVariant[];
}

export interface CartItem {
  productId: string;
  variantId?: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

@Component({
  selector: 'app-new-order',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerFormModal, CustomerSearchSelect],
  templateUrl: './new-order.component.html',
  styleUrl: './new-order.component.scss'
})
export class NewOrderComponent implements OnInit, OnDestroy {
  private readonly _router = inject(Router);
  private readonly _customerService = inject(CustomerService);
  private readonly _productService = inject(ProductService);
  private readonly _orderService = inject(OrderService);
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _authService = inject(AuthService);
  private readonly _offlineSync = inject(OfflineSyncService);
  private readonly _indexedDb = inject(IndexedDbService);
  private readonly _priceTierService = inject(PriceTierService);
  private readonly _companySettingsService = inject(CompanySettingsService);
  private readonly _userRolesCompanyService = inject(UserRolesCompanyService);
  private readonly _productVariantService = inject(ProductVariantsService);
  private readonly _companyShippingCarriersService = inject(CompanyShippingCarriersService);

  // Estado de carga y feedback
  readonly isLoading = signal<boolean>(false);
  readonly isSubmitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<{ type: 'ONLINE' | 'OFFLINE'; text: string } | null>(null);
  readonly isSuccessFading = signal<boolean>(false);

  private _successTimer: any = null;
  private _fadeTimer: any = null;

  // Clientes cargados para POS
  readonly customers = signal<PosCustomer[]>([]);
  readonly priceTiers = signal<PriceTierInterface[]>([]);
  readonly selectedCustomerId = signal<string>('');
  readonly isDetectingLocation = signal<boolean>(false);
  readonly nearestCustomerNotice = signal<{ name: string; distanceFormatted: string } | null>(null);

  // Modalidad de venta y catálogo
  readonly salesMode = signal<'PRODUCT' | 'VARIANT'>('PRODUCT');
  readonly isVariantMode = computed<boolean>(() => this.salesMode() === 'VARIANT');
  readonly expandedProductIds = signal<Set<string>>(new Set<string>());

  // Catálogo de Productos con Matriz de Precios
  readonly products = signal<PosProduct[]>([]);

  // Cantidades ingresadas en el borrador
  readonly draftQuantities = signal<Record<string, number>>({});

  readonly orderStatus = signal<string>('PENDIENTE DE ENTREGA');
  readonly paymentMethod = signal<PaymentMethod>('EFECTIVO');
  readonly cashAmount = signal<number>(0);
  readonly transferAmount = computed<number>(() =>
    Math.max(0, Number((this.totalAmount() - this.cashAmount()).toFixed(2)))
  );
  readonly orderNotes = signal<string>('');
  readonly orderRequiresInvoice = signal<boolean>(false);
  readonly scheduledDate = signal<string>(getLocalDateYmd());
  readonly isSeller = this._companyContext.isSeller;

  // Company drivers and configurable driver assignment mode
  readonly drivers = signal<{ id: string; name: string }[]>([]);
  readonly driverAssignmentMode = signal<DriverAssignmentMode>('ADMIN_ONLY');
  readonly allowNegativeStock = signal<boolean>(false);
  readonly selectedDriverUuid = signal<string>('');
  readonly showDriverSelector = computed<boolean>(
    () => this.driverAssignmentMode() !== 'DRIVER_SELF_CLAIM' && this.drivers().length > 0
  );

  readonly isFutureScheduledDate = computed<boolean>(() => {
    const selected = this.scheduledDate();
    return Boolean(selected && selected > getLocalDateYmd());
  });

  readonly scheduledDateDisplay = computed<string>(() =>
    formatYmdToDisplay(this.scheduledDate())
  );
  readonly enabledDeliveryModes = signal<string[]>(['REPARTO_PROPIO']);
  readonly selectedDeliveryMode = signal<string>('REPARTO_PROPIO');
  readonly shippingCarrier = signal<string>('');
  readonly trackingCode = signal<string>('');
  readonly shippingCost = signal<number>(0);
  readonly companyShippingCarriers = signal<CompanyShippingCarrierInterface[]>([]);

  // Modal Alta Rápida de Cliente (Componente Reutilizable)
  readonly showQuickCustomerModal = signal<boolean>(false);

  // Computed Signals
  readonly selectedCustomer = computed<PosCustomer | undefined>(() => {
    const id = this.selectedCustomerId();
    return this.customers().find((c) => c.id === id) ?? this.customers()[0];
  });

  readonly activePriceTier = computed<PriceTierCode>(
    () => this.selectedCustomer()?.tier ?? 'C'
  );

  readonly cartItems = computed<CartItem[]>(() => {
    const tier = this.activePriceTier();
    const quantities = this.draftQuantities();
    const isVar = this.isVariantMode();
    const items: CartItem[] = [];

    for (const p of this.products()) {
      if (isVar && p.variants && p.variants.length > 0) {
        for (const v of p.variants) {
          const key = `${p.id}__${v.id}`;
          const qty = quantities[key] || 0;
          if (qty > 0) {
            const unitPrice = v.prices[tier] || p.prices[tier] || 0;
            const labelParts = [p.name];
            if (v.size) labelParts.push(v.size);
            if (v.color) labelParts.push(`[${v.color}]`);
            items.push({
              productId: p.id,
              variantId: v.id,
              productName: labelParts.join(' '),
              quantity: qty,
              unitPrice,
              subtotal: qty * unitPrice
            });
          }
        }
      } else {
        const qty = quantities[p.id] || 0;
        if (qty > 0) {
          const unitPrice = p.prices[tier] || 0;
          items.push({
            productId: p.id,
            productName: p.name,
            quantity: qty,
            unitPrice,
            subtotal: qty * unitPrice
          });
        }
      }
    }

    return items;
  });

  readonly totalBags = computed<number>(() =>
    this.cartItems().reduce((acc, item) => acc + item.quantity, 0)
  );

  readonly totalAmount = computed<number>(() => {
    const itemsTotal = this.cartItems().reduce((acc, item) => acc + item.subtotal, 0);
    const shipping = this.selectedDeliveryMode() === 'CORREO' ? (Number(this.shippingCost()) || 0) : 0;
    return itemsTotal + shipping;
  });

  readonly isStockExceeded = computed<boolean>(() => {
    const quantities = this.draftQuantities();
    const isVar = this.isVariantMode();
    if (isVar) {
      return this.products().some((p) => {
        if (p.variants && p.variants.length > 0) {
          const totalVariantQty = p.variants.reduce(
            (sum, v) => sum + (quantities[`${p.id}__${v.id}`] || 0),
            0
          );
          return totalVariantQty > p.availableStock;
        }
        return (quantities[p.id] || 0) > p.availableStock;
      });
    }
    return this.products().some((p) => (quantities[p.id] || 0) > p.availableStock);
  });

  readonly canSubmit = computed<boolean>(
    () =>
      this.totalBags() > 0 &&
      (!this.isStockExceeded() || this.allowNegativeStock()) &&
      !!this.selectedCustomerId() &&
      !this.isSubmitting()
  );

  constructor() {
    // Reaccionar ante cambios de compañía activa
    effect(() => {
      const comp = this._companyContext.activeCompany();
      if (comp?.cmp_uuid) {
        this.loadInitialData();
      }
    });
  }

  public ngOnInit(): void {
    this.loadInitialData();
  }

  public ngOnDestroy(): void {
    this._clearSuccessTimers();
  }

  private _clearSuccessTimers(): void {
    if (this._successTimer) {
      clearTimeout(this._successTimer);
      this._successTimer = null;
    }
    if (this._fadeTimer) {
      clearTimeout(this._fadeTimer);
      this._fadeTimer = null;
    }
  }

  public dismissSuccessMessage(): void {
    this._clearSuccessTimers();
    this.isSuccessFading.set(false);
    this.successMessage.set(null);
  }

  private _showSuccessFeedback(type: 'ONLINE' | 'OFFLINE', text: string): void {
    this._clearSuccessTimers();
    this.isSuccessFading.set(false);
    this.successMessage.set({ type, text });

    // Se oculta automáticamente a los 4 segundos con animación de fade-out
    this._successTimer = setTimeout(() => {
      this.isSuccessFading.set(true);
      this._fadeTimer = setTimeout(() => {
        this.successMessage.set(null);
        this.isSuccessFading.set(false);
      }, 400);
    }, 4000);
  }

  public loadInitialData(): void {
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmp_uuid) {
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);

    // Cargar Listas de Precios
    this._priceTierService.getPriceTiers(cmp_uuid).subscribe({
      next: (res) => {
        if (res?.data && Array.isArray(res.data)) {
          this.priceTiers.set(res.data);
        }
      },
      error: (err) => {
        console.warn('No se pudieron cargar las listas de precios en POS:', err);
      }
    });

    this._loadDriverAssignmentMode(cmp_uuid);
    this._loadAllowNegativeStock(cmp_uuid);
    this._loadDrivers(cmp_uuid);

    // Cargar Configuración de Modalidad de Venta
    this._companySettingsService.getCompanySettings(cmp_uuid).subscribe({
      next: (res) => {
        if (res?.data && Array.isArray(res.data)) {
          const modeSetting = res.data.find((s) => s.cmps_key === 'PRODUCT_SALES_MODE');
          if (modeSetting && modeSetting.cmps_value === 'VARIANT') {
            this.salesMode.set('VARIANT');
            this._loadVariants(cmp_uuid);
          } else {
            this.salesMode.set('PRODUCT');
          }

          const deliverySetting = res.data.find((s) => s.cmps_key === 'ENABLED_DELIVERY_MODES');
          if (deliverySetting?.cmps_value) {
            const modes = String(deliverySetting.cmps_value)
              .split(',')
              .map((m: string) => m.trim().toUpperCase())
              .filter(Boolean);
            if (modes.length > 0) {
              this.enabledDeliveryModes.set(modes);
              this.selectedDeliveryMode.set(modes[0]);
            }
          }
        }
      },
      error: (err) => {
        console.warn('No se pudo cargar la configuración de ventas de la empresa:', err);
      }
    });

    this._companyShippingCarriersService.getCompanyCarriers(cmp_uuid).subscribe({
      next: (res) => {
        const active = (res?.data || []).filter((c) => c.cmpshc_active);
        this.companyShippingCarriers.set(active);
      }
    });

    // Cargar Clientes
    this._customerService.getCustomers(cmp_uuid).subscribe({
      next: (res) => {
        if (res?.data && Array.isArray(res.data)) {
          this._handleCustomersLoaded(cmp_uuid, res.data);
          this._indexedDb.saveCustomers(cmp_uuid, res.data);
        }
      },
      error: async (err) => {
        console.warn('Network error loading customers, falling back to IndexedDB:', err);
        const cached = await this._indexedDb.getCustomers(cmp_uuid);
        if (cached && cached.length > 0) {
          this._handleCustomersLoaded(cmp_uuid, cached);
        }
      }
    });

    // Cargar Productos con Precios
    this._productService.getProducts(cmp_uuid).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res?.data && Array.isArray(res.data)) {
          this._handleProductsLoaded(cmp_uuid, res.data);
          this._indexedDb.saveProducts(cmp_uuid, res.data);
        }
      },
      error: async (err) => {
        this.isLoading.set(false);
        console.warn('Network error loading products, falling back to IndexedDB:', err);
        const cached = await this._indexedDb.getProducts(cmp_uuid);
        if (cached && cached.length > 0) {
          this._handleProductsLoaded(cmp_uuid, cached);
        } else {
          this.errorMessage.set('No se pudo cargar el catálogo de productos ni la caché local.');
        }
      }
    });
  }

  private _handleCustomersLoaded(cmp_uuid: string, data: any[]): void {
    const mappedCustomers: PosCustomer[] = data
      .filter((c) => c.cus_active !== false)
      .map((c) => {
        const rawTier = (c.priceTier?.prct_code || 'C').toUpperCase();
        const tierCode: PriceTierCode = ['A', 'B', 'C'].includes(rawTier)
          ? (rawTier as PriceTierCode)
          : 'C';

        return {
          id: c.cus_uuid,
          name: c.cus_name,
          tier: tierCode,
          address: c.cus_address || '',
          phone: c.cus_phone || '',
          contactName: c.cus_contactname || null,
          businessHours: c.cus_businesshours || null,
          streetSide: c.cus_streetside || null,
          requiresInvoice: Boolean(c.cus_requiresinvoice),
          lat: c.cus_lat !== undefined && c.cus_lat !== null ? Number(c.cus_lat) : null,
          lng: c.cus_lng !== undefined && c.cus_lng !== null ? Number(c.cus_lng) : null
        };
      });
    this.customers.set(mappedCustomers);
    if (mappedCustomers.length > 0 && !this.selectedCustomerId()) {
      this.selectedCustomerId.set(mappedCustomers[0].id);
      this.orderRequiresInvoice.set(Boolean(mappedCustomers[0].requiresInvoice));
    } else if (this.selectedCustomerId()) {
      const current = mappedCustomers.find((c) => c.id === this.selectedCustomerId());
      if (current) {
        this.orderRequiresInvoice.set(Boolean(current.requiresInvoice));
      }
    }
  }

  private _handleProductsLoaded(cmp_uuid: string, data: any[]): void {
    const sellableProducts = data.filter(
      (p) => p.prd_type === 'FINISHED' && p.prd_active !== false
    );
    const mappedProducts: PosProduct[] = sellableProducts.map((p) => {
      const priceMap: Record<PriceTierCode, number> = { A: 0, B: 0, C: 0 };
      if (p.prices && Array.isArray(p.prices)) {
        for (const pr of p.prices) {
          const code = (pr.priceTier?.prct_code || 'C').toUpperCase() as PriceTierCode;
          if (code === 'A' || code === 'B' || code === 'C') {
            priceMap[code] = Number(pr.prdprc_price) || 0;
          }
        }
      }
      const stock = Number(p.prd_currentstock) || 0;
      const reservedStock = Number(p.prd_reservedstock || 0);
      const availableStock = Number(p.prd_availablestock ?? p.prd_currentstock ?? 0);
      return {
        id: p.prd_uuid,
        name: p.prd_name,
        stock,
        reservedStock,
        availableStock,
        prices: priceMap,
        rawPrices: p.prices || []
      };
    });

    this.products.set(mappedProducts);

    // Inicializar borrador
    const initialDraft: Record<string, number> = {};
    for (const prod of mappedProducts) {
      initialDraft[prod.id] = 0;
    }
    this.draftQuantities.set(initialDraft);

    if (this.isVariantMode()) {
      this._loadVariants(cmp_uuid);
    }
  }

  private _loadVariants(cmp_uuid: string): void {
    this._productVariantService.getVariants(cmp_uuid, 1, 500).subscribe({
      next: (res) => {
        if (res?.data && Array.isArray(res.data)) {
          const variantsByProduct: Record<string, ProductVariantInterface[]> = {};
          for (const v of res.data) {
            if (!variantsByProduct[v.prd_uuid]) {
              variantsByProduct[v.prd_uuid] = [];
            }
            variantsByProduct[v.prd_uuid].push(v);
          }

          this.products.update((currentProds) => {
            return currentProds.map((prod) => {
              const pVars = variantsByProduct[prod.id] || [];
              const mappedVariants: PosVariant[] = pVars.map((v) => {
                const varPriceMap: Record<string, number> = {};
                if (prod.rawPrices && Array.isArray(prod.rawPrices)) {
                  for (const pr of prod.rawPrices) {
                    if (pr.prdv_uuid === v.prdv_uuid) {
                      const code = (pr.priceTier?.prct_code || pr.priceTier?.prct_name || 'C').toUpperCase();
                      varPriceMap[code] = Number(pr.prdprc_price) || 0;
                    }
                  }
                }
                return {
                  id: v.prdv_uuid,
                  sku: v.prdv_sku,
                  size: v.prdv_size,
                  color: v.prdv_color,
                  stock: v.product?.prd_currentstock || 0,
                  prices: varPriceMap
                };
              });

              return {
                ...prod,
                variants: mappedVariants
              };
            });
          });
        }
      },
      error: (err) => console.warn('Error al cargar variantes en POS:', err)
    });
  }

  public toggleProductExpansion(productId: string): void {
    this.expandedProductIds.update((current) => {
      const next = new Set(current);
      if (next.has(productId)) {
        next.delete(productId);
      } else {
        next.add(productId);
      }
      return next;
    });
  }

  public isProductExpanded(productId: string): boolean {
    return this.expandedProductIds().has(productId);
  }

  public onShippingCarrierSelect(shpcUuid: string): void {
    if (!shpcUuid) return;
    const found = this.companyShippingCarriers().find((c) => c.shpc_uuid === shpcUuid);
    if (found) {
      this.shippingCarrier.set(found.shippingCarrier?.shpc_name || '');
      this.shippingCost.set(Number(found.cmpshc_basecost) || 0);
    }
  }

  private _loadDriverAssignmentMode(cmp_uuid: string): void {
    this._companySettingsService.getCompanySettings(cmp_uuid, 'DRIVER_ASSIGNMENT_MODE').subscribe({
      next: (res) => {
        const setting = (res.data || []).find((s) => s.cmps_key === 'DRIVER_ASSIGNMENT_MODE');
        const value = setting?.cmps_value;
        if (value === 'DRIVER_SELF_CLAIM' || value === 'BOTH' || value === 'ADMIN_ONLY') {
          this.driverAssignmentMode.set(value);
          if (value === 'DRIVER_SELF_CLAIM') {
            this.selectedDriverUuid.set('');
          }
        } else {
          this.driverAssignmentMode.set('ADMIN_ONLY');
        }
      },
      error: () => this.driverAssignmentMode.set('ADMIN_ONLY')
    });
  }

  private _loadAllowNegativeStock(cmp_uuid: string): void {
    this._companySettingsService.getCompanySettings(cmp_uuid, 'ALLOW_NEGATIVE_STOCK').subscribe({
      next: (res) => {
        const setting = (res.data || []).find((s) => s.cmps_key === 'ALLOW_NEGATIVE_STOCK');
        const val = String(setting?.cmps_value ?? '').trim().toLowerCase();
        this.allowNegativeStock.set(val === 'true' || val === '1');
      },
      error: () => this.allowNegativeStock.set(false)
    });
  }

  private _loadDrivers(cmp_uuid: string): void {
    this._userRolesCompanyService.getUserRolesCompany(cmp_uuid).subscribe({
      next: (res) => {
        const driverMap = new Map<string, string>();
        if (res?.data && Array.isArray(res.data)) {
          res.data.forEach((urc: any) => {
            const roleName = (urc.rol_name || urc.rol?.rol_name || '').toLowerCase();
            const isDriverRole =
              roleName.includes('chofer') ||
              roleName.includes('repartidor') ||
              roleName.includes('driver') ||
              roleName.includes('logistica') ||
              roleName.includes('entrega');

            if (isDriverRole && urc.usr_uuid) {
              const name = urc.usr
                ? `${urc.usr.usr_name} ${urc.usr.usr_surname || ''}`.trim()
                : urc.usr_name || 'Chofer';
              driverMap.set(urc.usr_uuid, name);
            }
          });
        }
        this.drivers.set(Array.from(driverMap.entries()).map(([id, name]) => ({ id, name })));
      },
      error: (err) => console.warn('No se pudieron cargar los choferes en POS:', err)
    });
  }

  public resetOrderForm(): void {
    const initialDraft: Record<string, number> = {};
    for (const prod of this.products()) {
      initialDraft[prod.id] = 0;
    }
    this.draftQuantities.set(initialDraft);
    this.orderNotes.set('');
    this.shippingCarrier.set('');
    this.trackingCode.set('');
    this.shippingCost.set(0);
    this.orderStatus.set('PENDIENTE DE ENTREGA');
    this.paymentMethod.set('EFECTIVO');
    this.cashAmount.set(0);
    this.scheduledDate.set(getLocalDateYmd());
    this.selectedDriverUuid.set('');
    this.orderRequiresInvoice.set(Boolean(this.selectedCustomer()?.requiresInvoice));
  }

  public setScheduledToday(): void {
    this.scheduledDate.set(getLocalDateYmd());
  }

  public setScheduledTomorrow(): void {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    this.scheduledDate.set(getLocalDateYmd(tomorrow));
  }

  public updateQuantity(productId: string, delta: number): void {
    if (this.successMessage()) this.successMessage.set(null);
    this.draftQuantities.update((curr) => {
      const currentVal = curr[productId] || 0;
      const nextVal = Math.max(0, currentVal + delta);
      return { ...curr, [productId]: nextVal };
    });
  }

  public setQuantity(productId: string, val: number | string): void {
    if (this.successMessage()) this.successMessage.set(null);
    const parsed = typeof val === 'number' ? val : parseInt(val, 10);
    const safeVal = isNaN(parsed) ? 0 : Math.max(0, parsed);
    this.draftQuantities.update((curr) => ({
      ...curr,
      [productId]: safeVal
    }));
  }

  public onCustomerChange(newId: string): void {
    this.selectedCustomerId.set(newId);
    this.nearestCustomerNotice.set(null);
    const chosen = this.customers().find((c) => c.id === newId);
    this.orderRequiresInvoice.set(Boolean(chosen?.requiresInvoice));
  }

  /**
   * Calcula la distancia geodésica en metros entre dos coordenadas geográficas
   * utilizando la fórmula de Haversine.
   */
  public calculateHaversineDistance(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    const R = 6371000; // Radio medio de la Tierra en metros
    const toRad = (deg: number) => (deg * Math.PI) / 180;

    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const rLat1 = toRad(lat1);
    const rLat2 = toRad(lat2);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.sin(dLon / 2) * Math.sin(dLon / 2) * Math.cos(rLat1) * Math.cos(rLat2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }

  /**
   * Formatea la distancia calculada a metros o kilómetros legibles.
   */
  public formatDistance(meters: number): string {
    if (meters < 1000) {
      return `${Math.round(meters)} m`;
    }
    return `${(meters / 1000).toFixed(1)} km`;
  }

  /**
   * Consulta el GPS del dispositivo, calcula la distancia a todos los clientes
   * con coordenadas y auto-selecciona el cliente más cercano.
   */
  public detectNearestCustomer(): void {
    if (!navigator.geolocation) {
      this.errorMessage.set('La geolocalización no está disponible en este dispositivo.');
      return;
    }

    const customersWithCoords = this.customers().filter((c) => c.lat != null && c.lng != null);
    if (customersWithCoords.length === 0) {
      this.errorMessage.set(
        'Ninguno de los clientes registrados posee coordenadas GPS asignadas.'
      );
      return;
    }

    this.isDetectingLocation.set(true);
    this.errorMessage.set(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        this.isDetectingLocation.set(false);
        const userLat = position.coords.latitude;
        const userLng = position.coords.longitude;

        // Calcular distancia para cada cliente
        const updatedList = this.customers().map((cus) => {
          if (cus.lat != null && cus.lng != null) {
            const dist = this.calculateHaversineDistance(userLat, userLng, cus.lat, cus.lng);
            return { ...cus, distanceMeters: dist };
          }
          return { ...cus, distanceMeters: undefined };
        });

        // Ordenar clientes: primero los que tienen distancia menor, luego los que no tienen coordenadas
        updatedList.sort((a, b) => {
          if (a.distanceMeters != null && b.distanceMeters != null) {
            return a.distanceMeters - b.distanceMeters;
          }
          if (a.distanceMeters != null) return -1;
          if (b.distanceMeters != null) return 1;
          return a.name.localeCompare(b.name);
        });

        this.customers.set(updatedList);

        // El primero de la lista es el más cercano
        const nearest = updatedList[0];
        if (nearest && nearest.distanceMeters != null) {
          this.selectedCustomerId.set(nearest.id);
          this.nearestCustomerNotice.set({
            name: nearest.name,
            distanceFormatted: this.formatDistance(nearest.distanceMeters)
          });
        }
      },
      (error) => {
        this.isDetectingLocation.set(false);
        let msg = 'No se pudo obtener la posición GPS actual.';
        if (error.code === error.PERMISSION_DENIED) {
          msg = 'Permiso denegado para acceder a la ubicación. Habilitalo en el navegador.';
        } else if (error.code === error.POSITION_UNAVAILABLE) {
          msg = 'La señal de GPS no está disponible en este momento.';
        } else if (error.code === error.TIMEOUT) {
          msg = 'Se agotó el tiempo de espera para obtener la ubicación GPS.';
        }
        this.errorMessage.set(msg);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      }
    );
  }

  public async submitOrder(): Promise<void> {
    if (!this.canSubmit()) {
      return;
    }

    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    const seller_uuid = this._authService.currentUser()?.usr_uuid;
    const cus_uuid = this.selectedCustomerId();

    if (!cmp_uuid || !cus_uuid || !seller_uuid) {
      this.errorMessage.set('Datos incompletos para registrar el pedido.');
      return;
    }

    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    // Mapeo de estado a convención del backend
    // Regla de negocio: el vendedor solo levanta pedidos (PENDIENTE_DE_ENTREGA), no cobra.
    let backendStatus: OrderStatus = 'PENDIENTE_DE_ENTREGA';
    if (!this.isSeller()) {
      const rawStatus = this.orderStatus();
      if (rawStatus === 'PAGADO') backendStatus = 'PAGADO';
      if (rawStatus === 'ENTREGADO DEBE') backendStatus = 'ENTREGADO_DEBE';
    }

    let ord_paymentmethod: PaymentMethod | undefined;
    let ord_cashamount: number | undefined;
    let ord_transferamount: number | undefined;
    if (backendStatus === 'PAGADO') {
      const total = this.totalAmount();
      const method = this.paymentMethod();
      ord_paymentmethod = method;
      if (method === 'EFECTIVO') {
        ord_cashamount = total;
        ord_transferamount = 0;
      } else if (method === 'TRANSFERENCIA') {
        ord_cashamount = 0;
        ord_transferamount = total;
      } else {
        const cash = Number(this.cashAmount()) || 0;
        const transfer = Number(this.transferAmount()) || 0;
        if (cash <= 0 || transfer <= 0 || Math.abs(cash + transfer - total) >= 0.01) {
          this.isSubmitting.set(false);
          this.errorMessage.set('En pago mixto, Efectivo y Transferencia deben ser mayores a 0 y sumar el total.');
          return;
        }
        ord_cashamount = cash;
        ord_transferamount = transfer;
      }
    }

    const orderPayload: OrderCreateInput = {
      cmp_uuid,
      cus_uuid,
      usr_uuid_seller: seller_uuid,
      usr_uuid_driver: this.showDriverSelector() ? this.selectedDriverUuid() || null : null,
      ord_scheduleddate: this.scheduledDate() || getLocalDateYmd(),
      ord_requiresinvoice: this.orderRequiresInvoice(),
      ord_notes: this.orderNotes().trim() || null,
      ord_deliverymode: this.selectedDeliveryMode(),
      ord_shippingcarrier: this.selectedDeliveryMode() === 'CORREO' ? (this.shippingCarrier().trim() || null) : null,
      ord_trackingcode: this.selectedDeliveryMode() === 'CORREO' ? (this.trackingCode().trim() || null) : null,
      ord_shippingcost: this.selectedDeliveryMode() === 'CORREO' ? (Number(this.shippingCost()) || 0) : 0,
      ord_status: backendStatus,
      ...(backendStatus === 'PAGADO'
        ? { ord_paymentmethod, ord_cashamount, ord_transferamount }
        : {}),
      details: this.cartItems().map((item) => ({
        prd_uuid: item.productId,
        prdv_uuid: item.variantId || null,
        ordd_quantity: item.quantity,
        ordd_unitprice: item.unitPrice,
        ordd_subtotal: item.subtotal
      }))
    };

    // Si estamos sin conexión, encolar directamente en IndexedDB
    if (!this._offlineSync.isOnline()) {
      try {
        await this._offlineSync.enqueueOrderCreation(cmp_uuid, orderPayload);
        this.isSubmitting.set(false);
        this.resetOrderForm();
        this._showSuccessFeedback(
          'OFFLINE',
          'Pedido guardado localmente (Modo Offline). Se subirá al servidor automáticamente al recuperar la señal.'
        );
      } catch (e: any) {
        this.isSubmitting.set(false);
        this.errorMessage.set('No se pudo guardar el pedido offline en el dispositivo.');
      }
      return;
    }

    // Si estamos con conexión, enviar al backend con fallback a cola local ante fallo de red
    this._orderService.saveOrder(orderPayload).subscribe({
      next: (res) => {
        const scheduledLabel = this.isFutureScheduledDate()
          ? ` (programado para el ${this.scheduledDateDisplay()})`
          : '';
        const orderRef = res?.data ? ` ${formatOrderNumber(res.data)}` : '';
        this.isSubmitting.set(false);
        this.resetOrderForm();
        this._showSuccessFeedback(
          'ONLINE',
          `¡Pedido${orderRef} registrado y confirmado con éxito${scheduledLabel}!`
        );
      },
      error: async (err) => {
        if (!navigator.onLine || err.status === 0) {
          try {
            await this._offlineSync.enqueueOrderCreation(cmp_uuid, orderPayload);
            this.isSubmitting.set(false);
            this.resetOrderForm();
            this._showSuccessFeedback(
              'OFFLINE',
              'Se perdió la señal: el pedido fue guardado localmente (Modo Offline) y se subirá automáticamente.'
            );
            return;
          } catch {
            // Continúa a mostrar el error estándar
          }
        }
        this.isSubmitting.set(false);
        this.dismissSuccessMessage();
        const msg =
          err.error?.error || err.error?.message || 'Error al persistir el pedido en el servidor.';
        this.errorMessage.set(msg);
      }
    });
  }

  public openQuickCustomerModal(): void {
    this.showQuickCustomerModal.set(true);
  }

  public onQuickCustomerClosed(): void {
    this.showQuickCustomerModal.set(false);
  }

  public onQuickCustomerSaved(savedCus: CustomerInterface): void {
    if (savedCus && savedCus.cus_uuid) {
      const rawTier = (savedCus.priceTier?.prct_code || 'C').toUpperCase();
      const tierCode: PriceTierCode = ['A', 'B', 'C'].includes(rawTier)
        ? (rawTier as PriceTierCode)
        : 'C';

      const newCus: PosCustomer = {
        id: savedCus.cus_uuid,
        name: savedCus.cus_name,
        address: savedCus.cus_address,
        phone: savedCus.cus_phone || '',
        contactName: savedCus.cus_contactname || null,
        businessHours: savedCus.cus_businesshours || null,
        streetSide: savedCus.cus_streetside || null,
        requiresInvoice: Boolean(savedCus.cus_requiresinvoice),
        lat: savedCus.cus_lat !== undefined && savedCus.cus_lat !== null ? Number(savedCus.cus_lat) : null,
        lng: savedCus.cus_lng !== undefined && savedCus.cus_lng !== null ? Number(savedCus.cus_lng) : null,
        tier: tierCode
      };

      this.customers.update((list) => [newCus, ...list]);
      this.selectedCustomerId.set(newCus.id);
      this.orderRequiresInvoice.set(Boolean(newCus.requiresInvoice));
      this.showQuickCustomerModal.set(false);

      const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
      if (cmp_uuid) {
        this._indexedDb.saveCustomers(cmp_uuid, [savedCus]);
      }
    }
  }

  public onExistingCustomerSelected(customer: CustomerModalData): void {
    const existingId = customer.id || customer.cus_uuid;
    if (existingId) {
      this.onCustomerChange(existingId);
    }
    this.showQuickCustomerModal.set(false);
  }

  public formatMoney(amount: number): string {
    return '$' + amount.toLocaleString('es-AR');
  }
}
