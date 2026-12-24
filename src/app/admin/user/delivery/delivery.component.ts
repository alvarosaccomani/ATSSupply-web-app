import { Component, OnDestroy, OnInit, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import {
  OrderService,
  extractScheduledDateYmd,
  formatOrderNumber,
  formatYmdToDisplay,
  getLocalDateYmd
} from '@services/orders';
import { ProductService } from '@services/products';
import { CompanyContextService } from '@services/company-context';
import { OfflineSyncService } from '@services/offline-sync';
import { StockMovementsService } from '@services/stock-movements';
import { ProductionOrderService } from '@services/production-orders';
import { CompanySettingsService } from '@services/company-settings';
import { UserRolesCompanyService } from '@services/user-roles-company';
import { AuthService } from '@services/auth';
import { RouteOptimizerService, RouteOptimizationResult } from '@services/route-optimizer';
import { DepositsService } from '@services/deposits';
import { MapComponent, MapMarker } from '@components/map/map';
import { DriverAssignmentMode, OrderInterface, OrderStatus, OrderUpdateInput, PaymentMethod } from '@interfaces/order';
import { ProductInterface } from '@interfaces/product';
import { CustomerStreetSide } from '@interfaces/customer';
import { DepositInterface } from '@interfaces/deposit';

export type DeliveryStatus = 'PENDIENTE DE ENTREGA' | 'PAGADO' | 'ENTREGADO DEBE' | 'CUENTA CORRIENTE';

export interface DeliveryOrderItemLine {
  productId: string;
  productName: string;
  qty: number;
  unitPrice: number;
}

export interface DeliveryProductCatalogItem {
  id: string;
  name: string;
  prices: { prct_uuid: string; price: number }[];
}

export interface DeliveryOrderItem {
  id: string;
  orderNumber: string;
  scheduledDate: string;
  customerName: string;
  customerPriceTierUuid?: string | null;
  address: string;
  phone?: string;
  lat?: number | null;
  lng?: number | null;
  detailSummary: string;
  notes?: string;
  customerNotes?: string | null;
  customerBusinessHours?: string | null;
  customerStreetSide?: CustomerStreetSide | null;
  requiresInvoice: boolean;
  total: number;
  status: DeliveryStatus;
  paymentMethod?: PaymentMethod | null;
  cashAmount?: number;
  transferAmount?: number;
  hasCredit: boolean;
  driverUuid?: string | null;
  driverName?: string | null;
  updatedAt?: string | null;
  items: DeliveryOrderItemLine[];
}

export interface TruckLoadItem {
  productId: string;
  productName: string;
  totalBags: number;
}

export interface TruckRemainingItem {
  productId: string;
  productName: string;
  loaded: number;
  delivered: number;
  remainingInTruck: number;
  neededForPending: number;
  shortfallInTruck: number;
  cameraStock: number;
  cameraShortfall: number;
  cameraHasEnough: boolean;
  qtyToProduce: number;
}

export interface TruckOrderCoverageInfo {
  status: 'COVERED' | 'PARTIAL' | 'NO_STOCK';
  totalMissing: number;
  totalCovered: number;
  totalRequested: number;
}

@Component({
  selector: 'app-delivery',
  standalone: true,
  imports: [CommonModule, MapComponent],
  templateUrl: './delivery.component.html',
  styleUrl: './delivery.component.scss'
})
export class DeliveryComponent implements OnInit, OnDestroy {
  @ViewChild(MapComponent) mapComponent?: MapComponent;

  private readonly _router = inject(Router);
  private readonly _orderService = inject(OrderService);
  private readonly _productService = inject(ProductService);
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _offlineSync = inject(OfflineSyncService);
  private readonly _stockMovementsService = inject(StockMovementsService);
  private readonly _productionOrderService = inject(ProductionOrderService);
  private readonly _companySettingsService = inject(CompanySettingsService);
  private readonly _userRolesCompanyService = inject(UserRolesCompanyService);
  private readonly _authService = inject(AuthService);
  private readonly _routeOptimizer = inject(RouteOptimizerService);

  // Modo de visualización: 'LIST' (solo lista), 'MAP' (solo mapa), 'SPLIT' (lista y mapa en pantalla)
  readonly activeDeliveryView = signal<'LIST' | 'MAP' | 'SPLIT'>('SPLIT');

  // Parada seleccionada/enfocada
  readonly selectedOrderForMap = signal<string | null>(null);

  // Geolocalización del chofer y detección de proximidad GPS
  readonly driverLocation = signal<{ lat: number; lng: number } | null>(null);
  readonly isLocatingDriver = signal<boolean>(false);
  readonly driverGpsError = signal<string | null>(null);

  // Optimización inteligente de ruta (TSP)
  readonly isRouteOptimized = signal<boolean>(false);
  readonly routeOptimizationStats = signal<RouteOptimizationResult<DeliveryOrderItem> | null>(null);
  private _originalOrdersBackup: DeliveryOrderItem[] = [];

  // Estados de carga y feedback
  readonly isLoading = signal<boolean>(false);
  readonly isActionProcessing = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<{ type: 'ONLINE' | 'OFFLINE'; text: string } | null>(null);
  readonly isSuccessFading = signal<boolean>(false);

  private _successTimer: any = null;
  private _fadeTimer: any = null;

  // Catálogo de productos para consolidar la estiba y permitir modificaciones en reparto
  readonly products = signal<DeliveryProductCatalogItem[]>([]);

  // Pedidos asignados a la hoja de ruta
  readonly orders = signal<DeliveryOrderItem[]>([]);

  // Choferes registrados para el reparto
  readonly drivers = signal<{ id: string; name: string }[]>([]);

  // Chofer seleccionado en el filtro ('ALL' | 'UNASSIGNED' | uuid)
  readonly selectedDriverId = signal<string | null>(null);

  // Modo de descuento de stock de la empresa ('ON_DELIVERY' | 'ON_TRUCK_LOAD')
  readonly stockDeductionMode = signal<'ON_DELIVERY' | 'ON_TRUCK_LOAD'>('ON_DELIVERY');

  // Configurable per-company driver assignment mode
  readonly driverAssignmentMode = signal<DriverAssignmentMode>('ADMIN_ONLY');
  readonly canDriverSelfClaim = computed<boolean>(
    () =>
      this.driverAssignmentMode() === 'DRIVER_SELF_CLAIM' ||
      this.driverAssignmentMode() === 'BOTH'
  );
  readonly canAdminAssign = computed<boolean>(
    () => !this.isDriver() && this.drivers().length > 0
  );
  readonly driverAssignmentModeLabel = computed<string>(() => {
    switch (this.driverAssignmentMode()) {
      case 'DRIVER_SELF_CLAIM':
        return 'Auto-asignación habilitada';
      case 'BOTH':
        return 'Modo mixto';
      default:
        return 'Solo administración';
    }
  });

  // Driver self-claim tab and per-order action loading states
  readonly driverTab = signal<'MY_ORDERS' | 'UNASSIGNED'>('MY_ORDERS');
  readonly claimingOrderIds = signal<Set<string>>(new Set());
  readonly releasingOrderIds = signal<Set<string>>(new Set());

  // Admin bulk driver assignment state
  readonly selectedOrderIds = signal<Set<string>>(new Set());
  readonly bulkDriverId = signal<string>('');
  readonly isBulkAssigning = signal<boolean>(false);

  // Estado de despacho del camión en el día
  readonly isTruckDispatched = signal<boolean>(false);
  readonly truckLoadedItems = signal<Record<string, number>>({});
  readonly dispatchedAt = signal<string | null>(null);
  readonly cameraProducts = signal<ProductInterface[]>([]);
  readonly isOnline = computed<boolean>(() => this._offlineSync.isOnline());
  readonly creatingProdOrderIds = signal<Set<string>>(new Set());
  readonly createdProdOrderIds = signal<Set<string>>(new Set());

  // Modal para liquidar regreso
  readonly isReconcileModalOpen = signal<boolean>(false);

  // Modal para modificar bolsas, reprogramar fecha y cobrar en reparto
  readonly isEditModalOpen = signal<boolean>(false);
  readonly editingOrder = signal<DeliveryOrderItem | null>(null);
  readonly editDraftItems = signal<DeliveryOrderItemLine[]>([]);
  readonly editScheduledDate = signal<string>('');
  readonly editChangeReason = signal<string>('');
  readonly editSelectedProductToAdd = signal<string>('');
  readonly editErrorMessage = signal<string | null>(null);
  readonly isSavingEdit = signal<boolean>(false);

  readonly editDraftTotal = computed<number>(() =>
    this.editDraftItems().reduce((sum, item) => sum + item.qty * item.unitPrice, 0)
  );

  readonly editDraftTotalBags = computed<number>(() =>
    this.editDraftItems().reduce((sum, item) => sum + item.qty, 0)
  );

  readonly editTotalDiff = computed<number>(() => {
    const orig = this.editingOrder()?.total ?? 0;
    return this.editDraftTotal() - orig;
  });

  readonly availableProductsToAdd = computed<DeliveryProductCatalogItem[]>(() => {
    const existingIds = new Set(this.editDraftItems().map((item) => item.productId));
    return this.products().filter((prod) => !existingIds.has(prod.id));
  });

  // Roles del usuario activo
  readonly isDriver = computed<boolean>(() => this._companyContext.isDriver());
  readonly isOwner = computed<boolean>(() => this._companyContext.isOwner());

  // Nombre del chofer logueado
  readonly currentDriverName = computed<string>(() => {
    const user = this._authService.currentUser();
    if (!user) return 'Chofer';
    return `${user.usr_name} ${user.usr_surname || ''}`.trim();
  });

  readonly currentUserUuid = computed<string | null>(
    () => this._authService.currentUser()?.usr_uuid || null
  );

  // Filtro por fecha programada de reparto (por defecto Hoy, ocultando futuros para no mezclar carga)
  readonly selectedDeliveryDate = signal<string>(getLocalDateYmd());
  readonly includeFutureScheduled = signal<boolean>(false);

  // Pedidos futuros programados (pendientes posteriores a la fecha seleccionada)
  readonly upcomingScheduledCount = computed<number>(() => {
    const targetDate = this.selectedDeliveryDate();
    return this.orders().filter(
      (o) => o.status === 'PENDIENTE DE ENTREGA' && o.scheduledDate > targetDate
    ).length;
  });

  // Base orders matching the active delivery date filter
  readonly dateFilteredOrders = computed<DeliveryOrderItem[]>(() => {
    const targetDate = this.selectedDeliveryDate();
    const showFuture = this.includeFutureScheduled();
    return this.orders().filter((o) => {
      if (showFuture) return true;
      if (o.scheduledDate === targetDate) return true;
      // Mostrar pendientes atrasados de días anteriores para que no se pierdan
      if (o.status === 'PENDIENTE DE ENTREGA' && o.scheduledDate < targetDate) return true;
      return false;
    });
  });

  readonly myAssignedOrdersCount = computed<number>(() => {
    const myId = this.currentUserUuid();
    if (!myId) return 0;
    return this.dateFilteredOrders().filter((o) => o.driverUuid === myId).length;
  });

  readonly unassignedOrdersCount = computed<number>(() =>
    this.dateFilteredOrders().filter(
      (o) => !o.driverUuid && o.status === 'PENDIENTE DE ENTREGA'
    ).length
  );

  // Pedidos visibles según fecha de reparto y chofer seleccionado
  readonly visibleOrders = computed<DeliveryOrderItem[]>(() => {
    const list = this.dateFilteredOrders();
    const selDriver = this.selectedDriverId();
    const totalDrivers = this.drivers().length;

    // Si el usuario logueado es un chofer
    if (this.isDriver()) {
      const myId = this.currentUserUuid();
      if (!myId) return list;
      if (this.canDriverSelfClaim() && this.driverTab() === 'UNASSIGNED') {
        return list.filter((o) => !o.driverUuid && o.status === 'PENDIENTE DE ENTREGA');
      }
      return list.filter((o) => o.driverUuid === myId);
    }

    // Administrador / Dueño: Si no hay selección o es 'ALL'
    if (!selDriver || selDriver === 'ALL') {
      return list;
    }

    // Pedidos sin chofer asignado
    if (selDriver === 'UNASSIGNED') {
      return list.filter((o) => !o.driverUuid);
    }

    // Si la empresa tiene exactamente 1 chofer cargado y está autoseleccionado:
    // mostramos los asignados a él más los pedidos no asignados aún
    if (totalDrivers === 1 && selDriver === this.drivers()[0]?.id) {
      return list.filter((o) => o.driverUuid === selDriver || !o.driverUuid);
    }

    // Si hay múltiples choferes: filtrar estrictamente por el chofer elegido
    return list.filter((o) => o.driverUuid === selDriver);
  });

  // Computed Signals
  readonly pendingDeliveries = computed<DeliveryOrderItem[]>(() =>
    this.visibleOrders().filter((o) => o.status === 'PENDIENTE DE ENTREGA')
  );

  readonly allVisiblePendingSelected = computed<boolean>(() => {
    const pending = this.pendingDeliveries();
    const selected = this.selectedOrderIds();
    return pending.length > 0 && pending.every((o) => selected.has(o.id));
  });

  readonly completedDeliveries = computed<DeliveryOrderItem[]>(() =>
    this.visibleOrders().filter((o) => o.status !== 'PENDIENTE DE ENTREGA')
  );

  readonly truckLoadSummary = computed<TruckLoadItem[]>(() => {
    const pending = this.pendingDeliveries();
    const productMap: Record<string, number> = {};

    pending.forEach((o) => {
      o.items.forEach((i) => {
        productMap[i.productId] = (productMap[i.productId] || 0) + i.qty;
      });
    });

    return this.products().map((p) => ({
      productId: p.id,
      productName: p.name,
      totalBags: productMap[p.id] || 0
    }));
  });

  // Sobrante devuelto calculado automáticamente (Bolsas de pedidos no entregados / pendientes)
  readonly returnedSurplusSummary = computed<TruckLoadItem[]>(() => {
    return this.truckLoadSummary().filter((item) => item.totalBags > 0);
  });

  // Live truck remaining stock vs pending deliveries and camera availability
  readonly truckRemainingSummary = computed<TruckRemainingItem[]>(() => {
    if (!this.isTruckDispatched()) return [];
    const loadedMap = this.truckLoadedItems();
    if (Object.keys(loadedMap).length === 0) return [];

    const dispatchTs = this.dispatchedAt() ? new Date(this.dispatchedAt()!).getTime() : NaN;
    const deliveredMap: Record<string, number> = {};
    for (const order of this.completedDeliveries()) {
      const orderTs = order.updatedAt ? new Date(order.updatedAt).getTime() : NaN;
      const includeDelivery =
        Number.isNaN(dispatchTs) || Number.isNaN(orderTs) || orderTs >= dispatchTs;
      if (!includeDelivery) continue;
      for (const item of order.items) {
        deliveredMap[item.productId] = (deliveredMap[item.productId] || 0) + item.qty;
      }
    }

    const neededMap: Record<string, number> = {};
    for (const order of this.pendingDeliveries()) {
      for (const item of order.items) {
        neededMap[item.productId] = (neededMap[item.productId] || 0) + item.qty;
      }
    }

    const camMap = new Map<string, ProductInterface>();
    for (const p of this.cameraProducts()) {
      camMap.set(p.prd_uuid, p);
    }

    return this.products()
      .map((p) => {
        const loaded = Math.max(0, Number(loadedMap[p.id]) || 0);
        const delivered = Math.max(0, Number(deliveredMap[p.id]) || 0);
        const remainingInTruck = Math.max(0, loaded - delivered);
        const neededForPending = Math.max(0, Number(neededMap[p.id]) || 0);
        const shortfallInTruck = Math.max(0, neededForPending - remainingInTruck);

        const camProd = camMap.get(p.id);
        const cameraStock = Math.max(0, Number(camProd?.prd_currentstock) || 0);
        const cameraShortfall = Math.max(0, Number(camProd?.prd_shortfall) || 0);
        const cameraHasEnough = cameraStock >= shortfallInTruck && cameraShortfall === 0;
        const qtyToProduce = cameraHasEnough
          ? 0
          : Math.max(cameraShortfall, shortfallInTruck - cameraStock, 1);

        return {
          productId: p.id,
          productName: p.name,
          loaded,
          delivered,
          remainingInTruck,
          neededForPending,
          shortfallInTruck,
          cameraStock,
          cameraShortfall,
          cameraHasEnough,
          qtyToProduce
        };
      })
      .filter((item) => item.loaded > 0 || item.neededForPending > 0);
  });

  readonly hasTruckShortfall = computed<boolean>(() =>
    this.truckRemainingSummary().some((item) => item.shortfallInTruck > 0)
  );

  // Per-order coverage walking pendingDeliveries() in exact current route order
  readonly truckCoverageMap = computed<Record<string, TruckOrderCoverageInfo>>(() => {
    if (!this.isTruckDispatched()) return {};
    const summary = this.truckRemainingSummary();
    if (summary.length === 0) return {};

    const remaining = new Map<string, number>();
    for (const item of summary) {
      remaining.set(item.productId, item.remainingInTruck);
    }

    const coverage: Record<string, TruckOrderCoverageInfo> = {};
    for (const order of this.pendingDeliveries()) {
      let totalRequested = 0;
      let totalCovered = 0;
      let totalMissing = 0;

      for (const item of order.items) {
        const req = Math.max(0, Number(item.qty) || 0);
        const avail = remaining.get(item.productId) ?? 0;
        const cov = Math.min(avail, req);
        const miss = Math.max(0, req - cov);
        remaining.set(item.productId, Math.max(0, avail - cov));

        totalRequested += req;
        totalCovered += cov;
        totalMissing += miss;
      }

      const status: 'COVERED' | 'PARTIAL' | 'NO_STOCK' =
        totalMissing === 0 ? 'COVERED' : totalCovered === 0 ? 'NO_STOCK' : 'PARTIAL';

      coverage[order.id] = {
        status,
        totalMissing,
        totalCovered,
        totalRequested
      };
    }

    return coverage;
  });

  readonly totalTruckBags = computed<number>(() =>
    this.truckLoadSummary().reduce((acc, item) => acc + item.totalBags, 0)
  );

  readonly dispatchStockShortfalls = computed<
    { productId: string; productName: string; needed: number; cameraStock: number; missing: number }[]
  >(() => {
    const camProducts = this.cameraProducts();
    if (camProducts.length === 0) return [];

    const camMap = new Map<string, ProductInterface>();
    for (const p of camProducts) {
      camMap.set(p.prd_uuid, p);
    }

    const shortfalls: {
      productId: string;
      productName: string;
      needed: number;
      cameraStock: number;
      missing: number;
    }[] = [];

    for (const item of this.truckLoadSummary()) {
      if (item.totalBags <= 0) continue;
      const camProd = camMap.get(item.productId);
      const cameraStock = Math.max(0, Number(camProd?.prd_currentstock) || 0);
      if (cameraStock <= 0 || cameraStock < item.totalBags) {
        shortfalls.push({
          productId: item.productId,
          productName: item.productName,
          needed: item.totalBags,
          cameraStock,
          missing: Math.max(0, item.totalBags - cameraStock)
        });
      }
    }

    return shortfalls;
  });

  readonly canDispatchTruck = computed<boolean>(
    () => this.totalTruckBags() > 0 && this.dispatchStockShortfalls().length === 0
  );

  public isOrderBlockedByNoStock(orderId: string): boolean {
    return this.truckCoverageMap()[orderId]?.status === 'NO_STOCK';
  }

  readonly totalPendingAmount = computed<number>(() =>
    this.pendingDeliveries().reduce((acc, o) => acc + o.total, 0)
  );

  readonly totalCollectedAmount = computed<number>(() =>
    this.visibleOrders()
      .filter((o) => o.status === 'PAGADO')
      .reduce((acc, o) => acc + o.total, 0)
  );

  // Pedidos pendientes que no tienen coordenadas GPS fijadas
  readonly pendingWithoutGps = computed<DeliveryOrderItem[]>(() =>
    this.pendingDeliveries().filter((o) => o.lat == null || o.lng == null)
  );

  // Pedido pendiente más cercano al chofer según su GPS
  readonly closestPendingDelivery = computed<{
    order: DeliveryOrderItem;
    distanceKm: number;
    distanceFormatted: string;
  } | null>(() => {
    const loc = this.driverLocation();
    if (!loc) return null;

    const pending = this.pendingDeliveries().filter(
      (o) => o.lat != null && o.lng != null
    );
    if (pending.length === 0) return null;

    let closest: DeliveryOrderItem | null = null;
    let minDistance = Infinity;

    for (const order of pending) {
      const dist = this._routeOptimizer.haversineDistance(
        loc.lat,
        loc.lng,
        order.lat!,
        order.lng!
      );
      if (dist < minDistance) {
        minDistance = dist;
        closest = order;
      }
    }

    if (!closest) return null;

    const distanceFormatted =
      minDistance < 1
        ? `${Math.round(minDistance * 1000)} metros`
        : `${minDistance.toFixed(1)} km`;

    return {
      order: closest,
      distanceKm: minDistance,
      distanceFormatted
    };
  });

  // Marcadores interactivos para el mapa de ruta
  readonly routeMarkers = computed<MapMarker[]>(() => {
    const markers: MapMarker[] = [];
    const selectedId = this.selectedOrderForMap();

    // Marcador del depósito de salida seleccionado
    const deposit = this.deposits().find((d) => d.dep_uuid === this.selectedDepositUuid());
    if (deposit && deposit.dep_lat != null && deposit.dep_lng != null) {
      markers.push({
        id: `deposit-${deposit.dep_uuid}`,
        lng: Number(deposit.dep_lng),
        lat: Number(deposit.dep_lat),
        title: deposit.dep_name,
        label: '🏭',
        color: '#6366f1',
        popupHtml: `
          <div class="p-1">
            <span class="badge bg-indigo text-white mb-1" style="background-color:#6366f1;">Depósito de Salida</span>
            <strong class="d-block text-dark">${deposit.dep_name}</strong>
            ${deposit.dep_address ? `<small class="text-muted d-block">${deposit.dep_address}</small>` : ''}
          </div>
        `
      });
    }

    // Marcador del vehículo del chofer en vivo
    const driverLoc = this.driverLocation();
    if (driverLoc) {
      markers.push({
        id: 'driver-truck-position',
        lng: driverLoc.lng,
        lat: driverLoc.lat,
        title: 'Mi Camioneta / Ubicación en Vivo',
        label: '🚚',
        color: '#f59e0b',
        popupHtml: `
          <div class="p-1">
            <span class="badge bg-warning text-dark mb-1">Mi Vehículo</span>
            <strong class="d-block text-dark">${this.currentDriverName()}</strong>
            <small class="text-muted d-block">Ubicación GPS actual</small>
          </div>
        `
      });
    }

    // 1. Entregas pendientes (numeradas: 1, 2, 3...)
    this.pendingDeliveries().forEach((o, index) => {
      if (o.lat != null && o.lng != null) {
        const isSelected = selectedId === o.id;
        markers.push({
          id: o.id,
          lng: o.lng,
          lat: o.lat,
          title: o.customerName,
          label: String(index + 1),
          color: isSelected ? '#ef4444' : '#0284c7',
          popupHtml: `
            <div class="p-1">
              <span class="badge bg-primary mb-1">Parada #${index + 1}</span>
              <strong class="d-block text-dark">${o.customerName}</strong>
              <small class="text-muted d-block mb-1">${o.address}</small>
              <div class="fw-bold text-success mb-1">${this.formatMoney(o.total)}</div>
              <div class="small text-secondary fst-italic">${o.detailSummary}</div>
            </div>
          `
        });
      }
    });

    // 2. Entregas completadas hoy (tilde verde)
    this.completedDeliveries().forEach((o) => {
      if (o.lat != null && o.lng != null) {
        markers.push({
          id: o.id,
          lng: o.lng,
          lat: o.lat,
          title: o.customerName,
          label: '✓',
          color: '#10b981',
          popupHtml: `
            <div class="p-1">
              <span class="badge bg-success mb-1">Entregado</span>
              <strong class="d-block text-dark">${o.customerName}</strong>
              <small class="text-muted d-block mb-1">${o.address}</small>
              <div class="fw-bold text-dark">${this.formatMoney(o.total)}</div>
            </div>
          `
        });
      }
    });

    return markers;
  });

  // Trazado de línea GeoJSON conectando las paradas pendientes en orden
  readonly routeCoordinates = computed<[number, number][]>(() => {
    return this.pendingDeliveries()
      .filter((o) => o.lng != null && o.lat != null)
      .map((o) => [o.lng!, o.lat!] as [number, number]);
  });

  // Centro dinámico del mapa
  readonly deliveryMapCenter = computed<[number, number]>(() => {
    const selectedId = this.selectedOrderForMap();
    if (selectedId) {
      const order = this.orders().find((o) => o.id === selectedId);
      if (order?.lng != null && order?.lat != null) {
        return [order.lng, order.lat];
      }
    }

    const dLoc = this.driverLocation();
    if (dLoc) {
      return [dLoc.lng, dLoc.lat];
    }

    const firstWithGps = this.visibleOrders().find((o) => o.lng != null && o.lat != null);
    if (firstWithGps && firstWithGps.lng && firstWithGps.lat) {
      return [firstWithGps.lng, firstWithGps.lat];
    }

    return [-64.1888, -31.4201];
  });

  private readonly _depositsService = inject(DepositsService);

  readonly deposits = signal<DepositInterface[]>([]);
  readonly selectedDepositUuid = signal<string>('');

  constructor() {
    // Reaccionar automáticamente ante cambios de compañía activa, rol activo o usuario
    effect(() => {
      const comp = this._companyContext.activeCompany();
      const activeRole = this._companyContext.activeRole();
      this._authService.currentUser();

      if (!comp?.cmp_uuid) return;

      untracked(() => {
        if (!this._companyContext.canDeliver()) {
          this._router.navigate(['/admin/user/dashboard']);
          return;
        }

        if (activeRole === 'DRIVER') {
          this.selectedDriverId.set(this._authService.currentUser()?.usr_uuid || null);
        } else {
          this.selectedDriverId.set(null);
        }

        this.driverTab.set('MY_ORDERS');
        this.selectedOrderIds.set(new Set());
        this.loadDeliveryData();
        this.loadStockDeductionMode(comp.cmp_uuid);
        this.loadDriverAssignmentMode(comp.cmp_uuid);
        this.loadDrivers(comp.cmp_uuid);
        this.loadDeposits(comp.cmp_uuid);
      });
    });
  }

  private loadDeposits(cmpUuid: string): void {
    this._depositsService.getDeposits(cmpUuid, true).subscribe({
      next: (res) => {
        const list = res.data || [];
        this.deposits.set(list);
        if (list.length > 0) {
          const def = list.find((d) => d.dep_isdefault) || list[0];
          this.selectedDepositUuid.set(def.dep_uuid);
        } else {
          this.selectedDepositUuid.set('');
        }
      },
      error: () => {
        this.deposits.set([]);
        this.selectedDepositUuid.set('');
      },
    });
  }

  public ngOnInit(): void {
    this.detectDriverLocation(true);
  }

  public onDeliveryDateChange(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.selectedDeliveryDate.set(val || getLocalDateYmd());
  }

  public setDeliveryToday(): void {
    this.selectedDeliveryDate.set(getLocalDateYmd());
  }

  public toggleIncludeFutureScheduled(): void {
    this.includeFutureScheduled.update((prev) => !prev);
  }

  public formatScheduledDisplay(ymd?: string | null): string {
    return formatYmdToDisplay(ymd);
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

    this._successTimer = setTimeout(() => {
      this.isSuccessFading.set(true);
      this._fadeTimer = setTimeout(() => {
        this.successMessage.set(null);
        this.isSuccessFading.set(false);
      }, 400);
    }, 4000);
  }

  public loadStockDeductionMode(cmp_uuid: string): void {
    this._companySettingsService.getCompanySettings(cmp_uuid, 'STOCK_DEDUCTION_MODE').subscribe({
      next: (res) => {
        const setting = (res.data || []).find((s) => s.cmps_key === 'STOCK_DEDUCTION_MODE');
        if (setting && setting.cmps_value === 'ON_TRUCK_LOAD') {
          this.stockDeductionMode.set('ON_TRUCK_LOAD');
        } else {
          this.stockDeductionMode.set('ON_DELIVERY');
        }
      },
      error: () => this.stockDeductionMode.set('ON_DELIVERY'),
    });
  }

  public loadDriverAssignmentMode(cmp_uuid: string): void {
    this._companySettingsService.getCompanySettings(cmp_uuid, 'DRIVER_ASSIGNMENT_MODE').subscribe({
      next: (res) => {
        const setting = (res.data || []).find((s) => s.cmps_key === 'DRIVER_ASSIGNMENT_MODE');
        const value = setting?.cmps_value;
        if (value === 'DRIVER_SELF_CLAIM' || value === 'BOTH' || value === 'ADMIN_ONLY') {
          this.driverAssignmentMode.set(value);
          if (value === 'ADMIN_ONLY') {
            this.driverTab.set('MY_ORDERS');
          }
        } else {
          this.driverAssignmentMode.set('ADMIN_ONLY');
          this.driverTab.set('MY_ORDERS');
        }
      },
      error: () => {
        this.driverAssignmentMode.set('ADMIN_ONLY');
        this.driverTab.set('MY_ORDERS');
      }
    });
  }

  public loadCameraProducts(cmp_uuid: string): void {
    this._productService.getProducts(cmp_uuid).subscribe({
      next: (res) => {
        if (res?.data && Array.isArray(res.data)) {
          const finished = res.data.filter((p) => p.prd_type === 'FINISHED' && p.prd_active !== false);
          this.cameraProducts.set(finished);
          const prods: DeliveryProductCatalogItem[] = finished.map((p) => ({
            id: p.prd_uuid,
            name: p.prd_name,
            prices: (p.prices || []).map((pr) => ({
              prct_uuid: pr.prct_uuid,
              price: Number(pr.prdprc_price) || 0
            }))
          }));
          this.products.set(prods);
        }
      },
      error: (err) => console.warn('Error al cargar productos:', err)
    });
  }

  public isCreatingProdOrder(productId: string): boolean {
    return this.creatingProdOrderIds().has(productId);
  }

  public isProdOrderCreated(productId: string): boolean {
    return this.createdProdOrderIds().has(productId);
  }

  public createProductionOrderFromDelivery(item: TruckRemainingItem): void {
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    const usr_uuid = this.currentUserUuid();
    if (!cmp_uuid || !usr_uuid || item.qtyToProduce <= 0) return;
    if (this.isCreatingProdOrder(item.productId) || this.isProdOrderCreated(item.productId)) return;

    this.creatingProdOrderIds.update((prev) => {
      const next = new Set(prev);
      next.add(item.productId);
      return next;
    });
    this.errorMessage.set(null);

    this._productionOrderService
      .saveProductionOrder({
        cmp_uuid,
        prd_uuid: item.productId,
        usr_uuid,
        prdord_producedqty: item.qtyToProduce,
        prdord_wasteqty: 0,
        prdord_status: 'IN_PROGRESS',
        mch_uuid: null,
        prdord_notes: 'Generada desde reparto por faltante de stock en recorrido'
      })
      .subscribe({
        next: () => {
          this.creatingProdOrderIds.update((prev) => {
            const next = new Set(prev);
            next.delete(item.productId);
            return next;
          });
          this.createdProdOrderIds.update((prev) => {
            const next = new Set(prev);
            next.add(item.productId);
            return next;
          });
          this._showSuccessFeedback(
            'ONLINE',
            `Orden de producción creada para ${item.productName} (${item.qtyToProduce} u.).`
          );
        },
        error: (err) => {
          this.creatingProdOrderIds.update((prev) => {
            const next = new Set(prev);
            next.delete(item.productId);
            return next;
          });
          this.errorMessage.set(
            err?.error?.message || 'No se pudo crear la orden de producción.'
          );
        }
      });
  }

  public loadDeliveryData(): void {
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmp_uuid) {
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);

    // Cargar Catálogo de Productos
    this.loadCameraProducts(cmp_uuid);

    // Cargar Pedidos de la Empresa
    this._orderService.getOrders(cmp_uuid).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res?.data && Array.isArray(res.data)) {
          const mappedOrders: DeliveryOrderItem[] = res.data
            .filter((ord: OrderInterface) => ord.ord_status !== 'CANCELADO')
            .map((ord: OrderInterface) => {
            const rawDetails = (ord as any).details || [];
            const summaryParts = rawDetails.map((d: any) => {
              const prodName = d.product?.prd_name || 'Bolsa';
              return `${d.ordd_quantity}x ${prodName}`;
            });

            const driverUser = (ord as any).driver;
            const driverName = driverUser
              ? `${driverUser.usr_name} ${driverUser.usr_surname || ''}`.trim()
              : null;

            return {
              id: ord.ord_uuid,
              orderNumber: formatOrderNumber(ord),
              scheduledDate: extractScheduledDateYmd(ord),
              customerName: (ord as any).customer?.cus_name || 'Cliente sin nombre',
              customerPriceTierUuid: (ord as any).customer?.prct_uuid || null,
              address: (ord as any).customer?.cus_address || 'Sin dirección',
              phone: (ord as any).customer?.cus_phone || '',
              lat: (ord as any).customer?.cus_lat ? Number((ord as any).customer.cus_lat) : null,
              lng: (ord as any).customer?.cus_lng ? Number((ord as any).customer.cus_lng) : null,
              detailSummary: summaryParts.join(', ') || 'Sin detalle de ítems',
              notes: ord.ord_notes || '',
              customerNotes: (ord as any).customer?.cus_notes || null,
              customerBusinessHours: (ord as any).customer?.cus_businesshours || null,
              customerStreetSide: (ord as any).customer?.cus_streetside || null,
              requiresInvoice: Boolean(ord.ord_requiresinvoice || (ord as any).customer?.cus_requiresinvoice),
              total: Number(ord.ord_totalamount) || 0,
              status: this._mapToDeliveryStatus(ord.ord_status as OrderStatus),
              paymentMethod: ord.ord_paymentmethod || null,
              cashAmount: Number(ord.ord_cashamount) || 0,
              transferAmount: Number(ord.ord_transferamount) || 0,
              hasCredit: Boolean((ord as any).customer?.cus_hascredit),
              driverUuid: ord.usr_uuid_driver || null,
              driverName,
              updatedAt: ord.ord_updatedat ? String(ord.ord_updatedat) : null,
              items: rawDetails.map((d: any) => ({
                productId: d.prd_uuid,
                productName: d.product?.prd_name || 'Bolsa',
                qty: Number(d.ordd_quantity) || 0,
                unitPrice: Number(d.ordd_unitprice) || 0
              }))
            };
          });

          this.orders.set(mappedOrders);
          const pendingIds = new Set(
            mappedOrders
              .filter((o) => o.status === 'PENDIENTE DE ENTREGA')
              .map((o) => o.id)
          );
          this.selectedOrderIds.update((prev) => {
            const next = new Set<string>();
            prev.forEach((id) => {
              if (pendingIds.has(id)) next.add(id);
            });
            return next;
          });
          this.isRouteOptimized.set(false);
          this.routeOptimizationStats.set(null);
          this._originalOrdersBackup = [];
          this.loadDrivers(cmp_uuid);
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.errorMessage.set('No se pudieron obtener los pedidos para el reparto.');
        console.warn('Error al consultar pedidos:', err);
      }
    });
  }

  /**
   * Carga los choferes de la empresa y ejecuta la auto-selección inteligente.
   */
  public loadDrivers(cmp_uuid: string): void {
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

        // Agregar también choferes asignados en los pedidos cargados
        this.orders().forEach((o) => {
          if (o.driverUuid && !driverMap.has(o.driverUuid)) {
            driverMap.set(o.driverUuid, o.driverName || 'Chofer');
          }
        });

        const list = Array.from(driverMap.entries()).map(([id, name]) => ({ id, name }));
        this.drivers.set(list);

        // Auto-selección según rol y cantidad de choferes
        if (this.isDriver()) {
          const myId = this._authService.currentUser()?.usr_uuid || null;
          this.selectedDriverId.set(myId);
          this.checkDriverDispatchStatus(cmp_uuid, myId);
        } else {
          // Si es Dueño o Administrador
          if (list.length === 1) {
            // REGLA: Si tiene un solo chofer cargado, se autoselecciona el único chofer
            this.selectedDriverId.set(list[0].id);
            this.checkDriverDispatchStatus(cmp_uuid, list[0].id);
          } else if (list.length > 1) {
            const current = this.selectedDriverId();
            const isValid =
              current &&
              (current === 'ALL' || current === 'UNASSIGNED' || list.some((d) => d.id === current));
            if (!isValid) {
              this.selectedDriverId.set(list[0].id);
              this.checkDriverDispatchStatus(cmp_uuid, list[0].id);
            } else {
              this.checkDriverDispatchStatus(cmp_uuid, current);
            }
          } else {
            this.selectedDriverId.set('ALL');
            this.checkDriverDispatchStatus(cmp_uuid, undefined);
          }
        }
      },
      error: (err) => {
        console.warn('Error al consultar choferes de la empresa:', err);
        this.checkDriverDispatchStatus(cmp_uuid, undefined);
      }
    });
  }

  /**
   * Consulta el estado de despacho de camión para un chofer específico o general.
   */
  public checkDriverDispatchStatus(cmp_uuid: string, driverId?: string | null): void {
    const effectiveDriver =
      driverId && driverId !== 'ALL' && driverId !== 'UNASSIGNED' ? driverId : undefined;

    this._stockMovementsService.getDispatchStatus(cmp_uuid, effectiveDriver).subscribe({
      next: (res) => {
        if (res?.success && res.data) {
          this.isTruckDispatched.set(res.data.isDispatched);
          this.dispatchedAt.set(res.data.dispatchedAt || null);
          const loadedMap: Record<string, number> = {};
          if (res.data.isDispatched && Array.isArray(res.data.loadedItems)) {
            for (const item of res.data.loadedItems) {
              loadedMap[item.prd_uuid] = (loadedMap[item.prd_uuid] || 0) + (Number(item.loadedQty) || 0);
            }
          }
          this.truckLoadedItems.set(loadedMap);
          const key = `ats_truck_dispatched_${cmp_uuid}_${effectiveDriver || 'default'}`;
          if (res.data.isDispatched) {
            localStorage.setItem(key, 'true');
          } else {
            localStorage.removeItem(key);
          }
        }
      },
      error: () => {
        const key = `ats_truck_dispatched_${cmp_uuid}_${effectiveDriver || 'default'}`;
        const local = localStorage.getItem(key);
        this.isTruckDispatched.set(local === 'true');
      }
    });
  }

  public onDriverSelectChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const value = select.value;
    this.selectedDriverId.set(value);
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (cmpUuid) {
      this.checkDriverDispatchStatus(cmpUuid, value);
    }
  }

  public onOrderDriverChange(orderId: string, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const driverId = select.value ? select.value : null;
    this.assignDriverToOrder(orderId, driverId);
  }

  public assignDriverToOrder(orderId: string, driverId: string | null): void {
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmp_uuid) return;

    this._orderService.assignDriverToOrders(cmp_uuid, [orderId], driverId).subscribe({
      next: () => {
        const driverName = this.drivers().find((d) => d.id === driverId)?.name || null;
        this.orders.update((list) =>
          list.map((o) => (o.id === orderId ? { ...o, driverUuid: driverId, driverName } : o))
        );
        this._showSuccessFeedback('ONLINE', 'Chofer asignado al pedido con éxito.');
      },
      error: (err) => {
        this.errorMessage.set(err?.error?.message || 'Error al asignar chofer al pedido.');
      }
    });
  }

  public setDriverTab(tab: 'MY_ORDERS' | 'UNASSIGNED'): void {
    this.driverTab.set(tab);
    this.errorMessage.set(null);
  }

  public isOrderClaiming(orderId: string): boolean {
    return this.claimingOrderIds().has(orderId);
  }

  public isOrderReleasing(orderId: string): boolean {
    return this.releasingOrderIds().has(orderId);
  }

  public onClaimOrder(orderId: string): void {
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    const myId = this.currentUserUuid();
    if (!cmp_uuid || !myId || this.isOrderClaiming(orderId)) return;

    this.errorMessage.set(null);
    this.claimingOrderIds.update((prev) => {
      const next = new Set(prev);
      next.add(orderId);
      return next;
    });

    this._orderService.claimOrder(cmp_uuid, orderId).subscribe({
      next: () => {
        this.claimingOrderIds.update((prev) => {
          const next = new Set(prev);
          next.delete(orderId);
          return next;
        });
        const myName = this.currentDriverName();
        this.orders.update((list) =>
          list.map((o) =>
            o.id === orderId ? { ...o, driverUuid: myId, driverName: myName } : o
          )
        );
        this._showSuccessFeedback('ONLINE', 'Pedido tomado y asignado a su hoja de ruta.');
      },
      error: (err) => {
        this.claimingOrderIds.update((prev) => {
          const next = new Set(prev);
          next.delete(orderId);
          return next;
        });
        if (err?.status === 409) {
          this.errorMessage.set('Este pedido ya fue tomado por otro chofer');
          this.loadDeliveryData();
        } else {
          this.errorMessage.set(
            err?.error?.message || err?.error?.error || 'No se pudo tomar el pedido.'
          );
        }
      }
    });
  }

  public onReleaseOrder(orderId: string): void {
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmp_uuid || this.isOrderReleasing(orderId)) return;

    this.errorMessage.set(null);
    this.releasingOrderIds.update((prev) => {
      const next = new Set(prev);
      next.add(orderId);
      return next;
    });

    this._orderService.releaseOrder(cmp_uuid, orderId).subscribe({
      next: () => {
        this.releasingOrderIds.update((prev) => {
          const next = new Set(prev);
          next.delete(orderId);
          return next;
        });
        this.orders.update((list) =>
          list.map((o) =>
            o.id === orderId ? { ...o, driverUuid: null, driverName: null } : o
          )
        );
        this._showSuccessFeedback('ONLINE', 'Pedido liberado y devuelto a disponibles.');
      },
      error: (err) => {
        this.releasingOrderIds.update((prev) => {
          const next = new Set(prev);
          next.delete(orderId);
          return next;
        });
        this.errorMessage.set(
          err?.error?.message || err?.error?.error || 'No se pudo soltar el pedido.'
        );
      }
    });
  }

  public isOrderSelected(orderId: string): boolean {
    return this.selectedOrderIds().has(orderId);
  }

  public toggleOrderSelection(orderId: string): void {
    this.selectedOrderIds.update((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) {
        next.delete(orderId);
      } else {
        next.add(orderId);
      }
      return next;
    });
  }

  public selectAllVisibleOrders(): void {
    const visibleIds = this.pendingDeliveries().map((o) => o.id);
    this.selectedOrderIds.set(new Set(visibleIds));
  }

  public clearOrderSelection(): void {
    this.selectedOrderIds.set(new Set());
  }

  public onBulkDriverChange(event: Event): void {
    this.bulkDriverId.set((event.target as HTMLSelectElement).value);
  }

  public applyBulkDriverAssignment(): void {
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    const ids = Array.from(this.selectedOrderIds());
    if (!cmp_uuid || ids.length === 0 || this.isBulkAssigning()) return;

    const targetDriverId = this.bulkDriverId() || null;
    this.isBulkAssigning.set(true);
    this.errorMessage.set(null);

    this._orderService.assignDriverToOrders(cmp_uuid, ids, targetDriverId).subscribe({
      next: () => {
        const driverName = targetDriverId
          ? this.drivers().find((d) => d.id === targetDriverId)?.name || null
          : null;
        const idSet = new Set(ids);
        this.orders.update((list) =>
          list.map((o) =>
            idSet.has(o.id) ? { ...o, driverUuid: targetDriverId, driverName } : o
          )
        );
        this.selectedOrderIds.set(new Set());
        this.isBulkAssigning.set(false);
        const msg = targetDriverId
          ? `Chofer asignado a ${ids.length} pedido(s) con éxito.`
          : `Se quitó la asignación de chofer en ${ids.length} pedido(s).`;
        this._showSuccessFeedback('ONLINE', msg);
      },
      error: (err) => {
        this.isBulkAssigning.set(false);
        this.errorMessage.set(
          err?.error?.message || err?.error?.error || 'Error al asignar chofer a los pedidos seleccionados.'
        );
      }
    });
  }

  // Despachar Carga de Camioneta (Descuenta de Cámara en modo ON_TRUCK_LOAD)
  public dispatchTruck(): void {
    if (!this.canDispatchTruck()) {
      this.errorMessage.set(
        'No se puede despachar la camioneta: el stock disponible en cámara es insuficiente para cubrir la carga.'
      );
      return;
    }

    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    const items = this.truckLoadSummary()
      .filter((i) => i.totalBags > 0)
      .map((i) => ({ prd_uuid: i.productId, quantity: i.totalBags }));

    if (!cmp_uuid || items.length === 0) return;

    const selDriver = this.selectedDriverId();
    const effectiveDriver =
      selDriver && selDriver !== 'ALL' && selDriver !== 'UNASSIGNED' ? selDriver : undefined;

    this.isActionProcessing.set(true);
    this._stockMovementsService.dispatchTruckLoad(cmp_uuid, items, undefined, effectiveDriver, this.selectedDepositUuid() || null).subscribe({
      next: () => {
        this.isActionProcessing.set(false);
        this.isTruckDispatched.set(true);
        this.dispatchedAt.set(new Date().toISOString());
        const loadedMap: Record<string, number> = {};
        for (const item of items) {
          loadedMap[item.prd_uuid] = (loadedMap[item.prd_uuid] || 0) + item.quantity;
        }
        this.truckLoadedItems.set(loadedMap);
        const key = `ats_truck_dispatched_${cmp_uuid}_${effectiveDriver || 'default'}`;
        localStorage.setItem(key, 'true');
        if (this.isOnline()) {
          this.loadCameraProducts(cmp_uuid);
        }
        this._showSuccessFeedback(
          'ONLINE',
          '¡Camioneta despachada! El stock de estiba ha sido descontado de la cámara.'
        );
      },
      error: (err) => {
        this.isActionProcessing.set(false);
        this.errorMessage.set(err?.error?.message || 'Error al despachar y descontar carga de camioneta.');
      }
    });
  }

  // Abrir Modal de Cierre y Liquidación de Reparto
  public openReconcileModal(): void {
    this.isReconcileModalOpen.set(true);
  }

  public closeReconcileModal(): void {
    this.isReconcileModalOpen.set(false);
  }

  // Abrir Modal de Modificación / Reprogramación / Cobro en Reparto
  public openEditOrderModal(order: DeliveryOrderItem): void {
    if (this.isOrderBlockedByNoStock(order.id)) return;
    this.editingOrder.set(order);
    this.editDraftItems.set(order.items.map((item) => ({ ...item })));
    this.editScheduledDate.set(order.scheduledDate || getLocalDateYmd());
    this.editChangeReason.set('');
    this.editSelectedProductToAdd.set('');
    this.editPaymentMethod.set(order.paymentMethod || 'EFECTIVO');
    this.editCashAmount.set(order.cashAmount || 0);
    this.editErrorMessage.set(null);
    this.isEditModalOpen.set(true);
  }

  public closeEditOrderModal(): void {
    if (this.isSavingEdit()) return;
    this.isEditModalOpen.set(false);
    this.editingOrder.set(null);
    this.editDraftItems.set([]);
    this.editChangeReason.set('');
    this.editSelectedProductToAdd.set('');
    this.editPaymentMethod.set('EFECTIVO');
    this.editCashAmount.set(0);
    this.editErrorMessage.set(null);
  }

  public resolveProductPriceForOrder(prod: DeliveryProductCatalogItem): number {
    const tierUuid = this.editingOrder()?.customerPriceTierUuid;
    if (tierUuid) {
      const matched = prod.prices.find((p) => p.prct_uuid === tierUuid);
      if (matched) return matched.price;
    }
    return prod.prices[0]?.price ?? 0;
  }

  public adjustEditItemQty(productId: string, delta: number): void {
    this.editDraftItems.update((items) =>
      items.map((item) =>
        item.productId === productId
          ? { ...item, qty: Math.max(1, item.qty + delta) }
          : item
      )
    );
    this.editErrorMessage.set(null);
  }

  public onEditItemQtyInput(productId: string, event: Event): void {
    const rawVal = Number((event.target as HTMLInputElement).value);
    const parsedQty = Number.isFinite(rawVal) ? Math.max(0, Math.floor(rawVal)) : 0;
    this.editDraftItems.update((items) =>
      items.map((item) =>
        item.productId === productId ? { ...item, qty: parsedQty } : item
      )
    );
    this.editErrorMessage.set(null);
  }

  public removeEditItem(productId: string): void {
    this.editDraftItems.update((items) => items.filter((item) => item.productId !== productId));
    this.editErrorMessage.set(null);
  }

  public onSelectProductToAdd(event: Event): void {
    this.editSelectedProductToAdd.set((event.target as HTMLSelectElement).value);
  }

  public addProductToEditOrder(): void {
    const prodId = this.editSelectedProductToAdd();
    if (!prodId) return;

    const prod = this.products().find((p) => p.id === prodId);
    if (!prod) return;

    const unitPrice = this.resolveProductPriceForOrder(prod);
    this.editDraftItems.update((items) => [
      ...items,
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPrice
      }
    ]);
    this.editSelectedProductToAdd.set('');
    this.editErrorMessage.set(null);
  }

  public onEditScheduledDateChange(event: Event): void {
    this.editScheduledDate.set((event.target as HTMLInputElement).value);
    this.editErrorMessage.set(null);
  }

  public setEditScheduledToday(): void {
    this.editScheduledDate.set(getLocalDateYmd());
    this.editErrorMessage.set(null);
  }

  public setEditScheduledTomorrow(): void {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const year = tomorrow.getFullYear();
    const month = String(tomorrow.getMonth() + 1).padStart(2, '0');
    const day = String(tomorrow.getDate()).padStart(2, '0');
    this.editScheduledDate.set(`${year}-${month}-${day}`);
    this.editErrorMessage.set(null);
  }

  public onEditChangeReasonInput(event: Event): void {
    this.editChangeReason.set((event.target as HTMLInputElement).value);
  }

  public readonly isMixedPaymentModalOpen = signal<boolean>(false);
  public readonly mixedPaymentOrder = signal<DeliveryOrderItem | null>(null);
  public readonly mixedCashAmount = signal<number>(0);
  public readonly mixedTransferAmount = computed<number>(() => {
    const ord = this.mixedPaymentOrder();
    if (!ord) return 0;
    return Math.max(0, Number((ord.total - this.mixedCashAmount()).toFixed(2)));
  });
  public readonly mixedPaymentError = signal<string | null>(null);

  public readonly editPaymentMethod = signal<PaymentMethod>('EFECTIVO');
  public readonly editCashAmount = signal<number>(0);
  public readonly editTransferAmount = computed<number>(() =>
    Math.max(0, Number((this.editDraftTotal() - this.editCashAmount()).toFixed(2)))
  );

  public openMixedPaymentModal(order: DeliveryOrderItem): void {
    this.mixedPaymentOrder.set(order);
    this.mixedCashAmount.set(Math.floor(order.total / 2));
    this.mixedPaymentError.set(null);
    this.isMixedPaymentModalOpen.set(true);
  }

  public closeMixedPaymentModal(): void {
    this.isMixedPaymentModalOpen.set(false);
    this.mixedPaymentOrder.set(null);
    this.mixedPaymentError.set(null);
  }

  public onMixedCashInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.mixedCashAmount.set(Number.isFinite(val) && val >= 0 ? val : 0);
    this.mixedPaymentError.set(null);
  }

  public confirmMixedPayment(): void {
    const order = this.mixedPaymentOrder();
    if (!order) return;
    const cash = Number(this.mixedCashAmount()) || 0;
    const transfer = Number(this.mixedTransferAmount()) || 0;
    if (cash <= 0 || transfer <= 0 || Math.abs(cash + transfer - order.total) >= 0.01) {
      this.mixedPaymentError.set('Efectivo y Transferencia deben ser mayores a 0 y sumar el total.');
      return;
    }
    this.closeMixedPaymentModal();
    this.markDeliveryStatus(order.id, 'PAGADO', 'MIXTO', cash, transfer);
  }

  public setEditPaymentMethod(method: PaymentMethod): void {
    this.editPaymentMethod.set(method);
    if (method === 'MIXTO' && this.editCashAmount() <= 0) {
      this.editCashAmount.set(Math.floor(this.editDraftTotal() / 2));
    }
  }

  public onEditCashInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.editCashAmount.set(Number.isFinite(val) && val >= 0 ? val : 0);
  }

  public submitOrderModification(targetStatus?: DeliveryStatus): void {
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    const order = this.editingOrder();
    if (!cmp_uuid || !order) return;
    if (this.isOrderBlockedByNoStock(order.id)) return;

    if (!this._offlineSync.isOnline()) {
      this.editErrorMessage.set(
        'Para modificar bolsas o reprogramar la fecha de entrega se requiere conexión a internet.'
      );
      return;
    }

    const validItems = this.editDraftItems().filter((item) => item.qty > 0);
    if (validItems.length === 0) {
      this.editErrorMessage.set('El pedido debe tener al menos 1 producto con cantidad mayor a cero.');
      return;
    }

    const payload: OrderUpdateInput = {
      ord_scheduleddate: this.editScheduledDate() || undefined,
      change_reason: this.editChangeReason().trim() || undefined,
      details: validItems.map((item) => ({
        prd_uuid: item.productId,
        ordd_quantity: item.qty,
        ordd_unitprice: item.unitPrice
      }))
    };

    if (targetStatus) {
      payload.ord_status = this._mapToBackendStatus(targetStatus);
      if (targetStatus === 'PAGADO') {
        const total = this.editDraftTotal();
        const method = this.editPaymentMethod();
        let cash = method === 'EFECTIVO' ? total : 0;
        let transfer = method === 'TRANSFERENCIA' ? total : 0;
        if (method === 'MIXTO') {
          cash = Number(this.editCashAmount()) || 0;
          transfer = Number(this.editTransferAmount()) || 0;
          if (cash <= 0 || transfer <= 0 || Math.abs(cash + transfer - total) >= 0.01) {
            this.editErrorMessage.set('En pago mixto, Efectivo y Transferencia deben ser mayores a 0 y sumar el total.');
            return;
          }
        }
        payload.ord_paymentmethod = method;
        payload.ord_cashamount = cash;
        payload.ord_transferamount = transfer;
      }
    }

    this.isSavingEdit.set(true);
    this.editErrorMessage.set(null);

    this._orderService.updateOrder(cmp_uuid, order.id, payload).subscribe({
      next: () => {
        this.isSavingEdit.set(false);
        this.closeEditOrderModal();
        this.loadDeliveryData();

        const feedbackText = targetStatus
          ? `Pedido ${order.orderNumber} actualizado y marcado como "${targetStatus}".`
          : `Cambios del pedido ${order.orderNumber} guardados y registrados en el historial.`;
        this._showSuccessFeedback('ONLINE', feedbackText);
      },
      error: (err) => {
        this.isSavingEdit.set(false);
        this.editErrorMessage.set(
          err?.error?.message || 'No se pudieron guardar los cambios del pedido.'
        );
      }
    });
  }

  // Reconciliar y Reingresar Mercadería Sobrante al Regreso
  public confirmReconcileReturn(): void {
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    const items = this.returnedSurplusSummary().map((i) => ({
      prd_uuid: i.productId,
      quantity: i.totalBags
    }));

    if (!cmp_uuid) return;

    const selDriver = this.selectedDriverId();
    const effectiveDriver =
      selDriver && selDriver !== 'ALL' && selDriver !== 'UNASSIGNED' ? selDriver : undefined;

    this.isActionProcessing.set(true);
    this._stockMovementsService.reconcileTruckReturn(cmp_uuid, items, undefined, effectiveDriver, this.selectedDepositUuid() || null).subscribe({
      next: () => {
        this.isActionProcessing.set(false);
        this.isTruckDispatched.set(false);
        this.truckLoadedItems.set({});
        this.dispatchedAt.set(null);
        const key = `ats_truck_dispatched_${cmp_uuid}_${effectiveDriver || 'default'}`;
        localStorage.removeItem(key);
        this.closeReconcileModal();
        const msg =
          items.length > 0
            ? '¡Reparto liquidado! El sobrante devuelto ha sido reingresado a la cámara.'
            : '¡Reparto finalizado con éxito! 100% de los pedidos entregados.';
        this._showSuccessFeedback('ONLINE', msg);
        this.loadDeliveryData();
      },
      error: (err) => {
        this.isActionProcessing.set(false);
        this.errorMessage.set(err?.error?.message || 'Error al cerrar el reparto.');
      }
    });
  }

  public markDeliveryStatus(
    orderId: string,
    status: DeliveryStatus,
    paymentMethod?: PaymentMethod,
    cashAmount?: number,
    transferAmount?: number
  ): void {
    if (this.stockDeductionMode() === 'ON_TRUCK_LOAD' && !this.isTruckDispatched()) {
      this.errorMessage.set('Primero debés despachar la camioneta para habilitar las entregas.');
      return;
    }
    if (this.isOrderBlockedByNoStock(orderId)) return;
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmp_uuid) return;

    const previousOrder = this.orders().find((o) => o.id === orderId);
    const previousStatus = previousOrder?.status;
    const orderTotal = previousOrder?.total || 0;
    const effectiveMethod: PaymentMethod | undefined =
      status === 'PAGADO' ? paymentMethod || 'EFECTIVO' : undefined;
    const effectiveCash =
      effectiveMethod === 'EFECTIVO'
        ? orderTotal
        : effectiveMethod === 'MIXTO'
          ? Number(cashAmount) || 0
          : 0;
    const effectiveTransfer =
      effectiveMethod === 'TRANSFERENCIA'
        ? orderTotal
        : effectiveMethod === 'MIXTO'
          ? Number(transferAmount) || 0
          : 0;

    // Actualización optimista en memoria
    const nowIso = new Date().toISOString();
    this.orders.update((list) =>
      list.map((order) =>
        order.id === orderId
          ? {
              ...order,
              status,
              updatedAt: nowIso,
              ...(effectiveMethod
                ? {
                    paymentMethod: effectiveMethod,
                    cashAmount: effectiveCash,
                    transferAmount: effectiveTransfer
                  }
                : {})
            }
          : order
      )
    );

    // Mapeo a convención del backend
    const backendStatus: OrderStatus = this._mapToBackendStatus(status);

    if (!this._offlineSync.isOnline()) {
      this._offlineSync.enqueueOrderStatusUpdate(cmp_uuid, orderId, backendStatus);
      this._showSuccessFeedback(
        'OFFLINE',
        `Entrega marcada como "${status}" (Modo Offline). Se subirá al servidor al recuperar la señal.`
      );
      return;
    }

    const updatePayload: OrderUpdateInput = {
      ord_status: backendStatus,
      ...(effectiveMethod
        ? {
            ord_paymentmethod: effectiveMethod,
            ord_cashamount: effectiveCash,
            ord_transferamount: effectiveTransfer
          }
        : {})
    };

    this._orderService.updateOrder(cmp_uuid, orderId, updatePayload).subscribe({
      next: () => {
        if (this.isOnline()) {
          this.loadCameraProducts(cmp_uuid);
        }
        this._showSuccessFeedback('ONLINE', `Entrega registrada exitosamente como "${status}".`);
      },
      error: (err) => {
        console.error('Error al actualizar estado del pedido:', err);
        this.orders.update((list) =>
          list.map((order) => (order.id === orderId ? { ...order, status: previousStatus! } : order))
        );
        this.errorMessage.set('No se pudo confirmar la entrega. Se restauró el estado original.');
      }
    });
  }

  public getStatusBadgeClass(status: DeliveryStatus): string {
    switch (status) {
      case 'PAGADO':
        return 'badge-pagado';
      case 'ENTREGADO DEBE':
        return 'badge-debe';
      case 'CUENTA CORRIENTE':
        return 'badge-ctacte';
      default:
        return 'badge-pendiente';
    }
  }

  public formatMoney(amount: number): string {
    return '$' + amount.toLocaleString('es-AR');
  }

  public setDeliveryView(view: 'LIST' | 'MAP' | 'SPLIT'): void {
    this.activeDeliveryView.set(view);
    setTimeout(() => this.mapComponent?.resize(), 100);
  }

  public focusOrderOnMap(order: DeliveryOrderItem): void {
    if (order.lng == null || order.lat == null) return;
    this.selectedOrderForMap.set(order.id);
    if (this.activeDeliveryView() === 'LIST') {
      this.activeDeliveryView.set('SPLIT');
    }
    setTimeout(() => {
      this.mapComponent?.resize();
      this.mapComponent?.map?.flyTo({
        center: [order.lng!, order.lat!],
        zoom: 15,
        essential: true
      });
    }, 150);
  }

  public onMapMarkerClick(marker: MapMarker): void {
    this.selectedOrderForMap.set(String(marker.id));
  }

  /**
   * Ordena inteligentemente las paradas pendientes para minimizar distancia y tiempo de recorrido (TSP).
   */
  public optimizeDeliveryRoute(): void {
    const activeComp = this._companyContext.activeCompany();
    const currentOrders = this.orders();

    if (currentOrders.length <= 1) {
      return;
    }

    // Respaldar orden original de carga si no fue respaldado previamente
    if (!this.isRouteOptimized()) {
      this._originalOrdersBackup = [...currentOrders];
    }

    // Origen: Depósito seleccionado si tiene lat/lng, sino base de la empresa
    const selectedDeposit = this.deposits().find((d) => d.dep_uuid === this.selectedDepositUuid());
    const origin =
      selectedDeposit?.dep_lat != null && selectedDeposit?.dep_lng != null
        ? { lat: Number(selectedDeposit.dep_lat), lng: Number(selectedDeposit.dep_lng) }
        : activeComp?.cmp_lat != null && activeComp?.cmp_lng != null
          ? { lat: Number(activeComp.cmp_lat), lng: Number(activeComp.cmp_lng) }
          : null;

    // Solo optimizamos las paradas aún pendientes de entrega
    const pending = currentOrders.filter(
      (o) => o.status === 'PENDIENTE DE ENTREGA'
    );
    const completed = currentOrders.filter(
      (o) => o.status !== 'PENDIENTE DE ENTREGA'
    );

    const result = this._routeOptimizer.optimizeRoute(origin, pending);

    this.orders.set([...result.orderedStops, ...completed]);
    this.isRouteOptimized.set(true);
    this.routeOptimizationStats.set(result);

    setTimeout(() => this.mapComponent?.resize(), 100);
  }

  /**
   * Obtiene la posición GPS en vivo del chofer para detectar y enfocar la parada más cercana.
   */
  public detectDriverLocation(autoFocus = false): void {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      this.driverGpsError.set('Geolocalización no soportada en este navegador.');
      return;
    }

    this.isLocatingDriver.set(true);
    this.driverGpsError.set(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.isLocatingDriver.set(false);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        this.driverLocation.set({ lat, lng });

        if (autoFocus) {
          const closest = this.closestPendingDelivery();
          if (closest) {
            this.focusOrderOnMap(closest.order);
          } else {
            setTimeout(() => {
              this.mapComponent?.resize();
              this.mapComponent?.map?.flyTo({ center: [lng, lat], zoom: 15 });
            }, 100);
          }
        }
      },
      (err) => {
        this.isLocatingDriver.set(false);
        console.warn('GPS chofer no disponible:', err.message);
        if (err.code === err.PERMISSION_DENIED) {
          this.driverGpsError.set('Permiso de GPS denegado.');
        } else {
          this.driverGpsError.set('No se pudo obtener la posición del dispositivo.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 15000
      }
    );
  }

  /**
   * Restaura la lista de pedidos al orden original de carga.
   */
  public restoreOriginalRoute(): void {
    if (this._originalOrdersBackup.length > 0) {
      this.orders.set([...this._originalOrdersBackup]);
      this._originalOrdersBackup = [];
    }
    this.isRouteOptimized.set(false);
    this.routeOptimizationStats.set(null);
    setTimeout(() => this.mapComponent?.resize(), 100);
  }

  private _mapToDeliveryStatus(backendStatus: OrderStatus): DeliveryStatus {
    switch (backendStatus) {
      case 'PAGADO':
        return 'PAGADO';
      case 'ENTREGADO_DEBE':
        return 'ENTREGADO DEBE';
      case 'CUENTA_CORRIENTE':
        return 'CUENTA CORRIENTE';
      default:
        return 'PENDIENTE DE ENTREGA';
    }
  }

  private _mapToBackendStatus(status: DeliveryStatus): OrderStatus {
    switch (status) {
      case 'PAGADO':
        return 'PAGADO';
      case 'ENTREGADO DEBE':
        return 'ENTREGADO_DEBE';
      case 'CUENTA CORRIENTE':
        return 'CUENTA_CORRIENTE';
      default:
        return 'PENDIENTE_DE_ENTREGA';
    }
  }
}
