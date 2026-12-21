import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { CompanyContextService } from '@services/company-context';
import { AuthService } from '@services/auth';
import { ProductService } from '@services/products';
import {
  OrderFilters,
  OrderPeriod,
  OrderService,
  OrderStockDeficitInfo,
  computeOrdersStockDeficit,
  extractScheduledDateYmd,
  formatOrderNumber,
  formatYmdToDisplay,
  getLocalDateYmd
} from '@services/orders';
import { ProductionOrderService } from '@services/production-orders';
import { MachineService } from '@services/machines';
import { MenusService } from '@services/menus';
import { CompanyMenusService } from '@services/company-menus';
import { CustomerService } from '@services/customers';
import { CustomerInterface } from '@interfaces/customer';
import { MapComponent, MapMarker, HeatPoint } from '@components/map/map';
import {
  OrderCommissionType,
  OrderInterface,
  OrderStatus as BackendOrderStatus,
  PaymentMethod
} from '@interfaces/order';
import { ProductionOrderInterface } from '@interfaces/production-order';
import { MachineInterface } from '@interfaces/machine';
import { ProductInterface } from '@interfaces/product';
import { MenuItemTree, MenuInterface } from '@interfaces/menu';
import { CompanyMenuInterface } from '@interfaces/company-menu';

export interface DashboardStockItem {
  id: string;
  name: string;
  stock: number;
  reserved: number;
  available: number;
  shortfall: number;
  minStock: number;
}

export type OrderStatus =
  | 'PENDIENTE DE ENTREGA'
  | 'ENTREGADO DEBE'
  | 'PAGADO'
  | 'CUENTA CORRIENTE'
  | 'CANCELADO';

export interface DashboardOrderItem {
  id: string;
  orderNumber: string;
  scheduledDate: string;
  scheduledDateDisplay: string;
  isFutureScheduled: boolean;
  customerName: string;
  customerTier: 'A' | 'B' | 'C';
  address: string;
  itemsSummary: string;
  total: number;
  totalUnits: number;
  status: OrderStatus;
  rawStatus: BackendOrderStatus | string;
  paymentMethod?: PaymentMethod | null;
  cashAmount: number;
  transferAmount: number;
  commissionType: OrderCommissionType;
  commissionRate: number;
  commissionAmount: number;
}

export interface DashboardProductionLog {
  id: string;
  machine: string;
  productName: string;
  qty: number;
  waste: number;
  time: string;
}

export interface DashboardShortcutItem {
  key: string;
  route: string;
  title: string;
  icon: string;
  order: number;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink, MapComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _authService = inject(AuthService);
  private readonly _productService = inject(ProductService);
  private readonly _orderService = inject(OrderService);
  private readonly _productionOrderService = inject(ProductionOrderService);
  private readonly _machineService = inject(MachineService);
  private readonly _menusService = inject(MenusService);
  private readonly _companyMenusService = inject(CompanyMenusService);
  private readonly _customerService = inject(CustomerService);
  private readonly _route = inject(ActivatedRoute);

  readonly isOwner = this._companyContext.isOwner;
  readonly isSeller = this._companyContext.isSeller;
  readonly isProduction = this._companyContext.isProduction;
  readonly showProduction = this._companyContext.canProduce;
  readonly showSales = this._companyContext.hasSales;
  readonly role = this._companyContext.activeRole;

  // Permisos según rol operativo
  readonly showOrdersHistory = computed<boolean>(
    () => this.showSales() && (this.isOwner() || this.isSeller())
  );
  readonly showCustomers = computed<boolean>(
    () => this.showSales() && (this.isOwner() || this.isSeller())
  );
  readonly showProducts = computed<boolean>(
    () => this.isOwner() || this.isSeller()
  );
  readonly showPriceTiers = computed<boolean>(() => this.isOwner());
  readonly showMachines = computed<boolean>(
    () => this.showProduction() && this.isOwner()
  );
  readonly showStockMovements = computed<boolean>(() => this.isOwner());
  readonly showTeam = computed<boolean>(() => this.isOwner());

  // Estados de carga y feedback
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  // Estado de Stock en Cámara
  readonly stockItems = signal<DashboardStockItem[]>([]);
  readonly rawFinishedProducts = signal<ProductInterface[]>([]);

  // Pedidos del Día
  readonly orders = signal<DashboardOrderItem[]>([]);

  // Filtro de período para órdenes y KPIs
  readonly selectedPeriod = signal<OrderPeriod | 'range'>('day');
  readonly customStartDate = signal<string>(getLocalDateYmd());
  readonly customEndDate = signal<string>(getLocalDateYmd());

  // Déficit FIFO por pedido pendiente
  readonly orderDeficitMap = computed<Record<string, OrderStockDeficitInfo>>(() =>
    computeOrdersStockDeficit(this.rawOrders(), this.rawFinishedProducts())
  );

  // Lotes recientes de Producción
  readonly productionLogs = signal<DashboardProductionLog[]>([]);

  // Inteligencia Comercial y Mapa de Calor (Owner)
  readonly rawCustomers = signal<CustomerInterface[]>([]);
  readonly rawOrders = signal<OrderInterface[]>([]);
  readonly activeCommercialMapView = signal<'HEATMAP' | 'COLD_ZONES' | 'ALL_CUSTOMERS'>('HEATMAP');

  // Centro del mapa según coordenadas de la empresa o clientes
  readonly commercialMapCenter = computed<[number, number]>(() => {
    const comp = this._companyContext.activeCompany();
    if (comp?.cmp_lng != null && comp?.cmp_lat != null) {
      return [Number(comp.cmp_lng), Number(comp.cmp_lat)];
    }
    const firstGeo = this.rawCustomers().find((c) => c.cus_lat != null && c.cus_lng != null);
    if (firstGeo?.cus_lng != null && firstGeo?.cus_lat != null) {
      return [Number(firstGeo.cus_lng), Number(firstGeo.cus_lat)];
    }
    return [-64.1888, -31.4201];
  });

  // Métricas geocomerciales
  readonly totalCustomersCount = computed<number>(() => this.rawCustomers().length);
  readonly geocodedCustomersCount = computed<number>(() =>
    this.rawCustomers().filter((c) => c.cus_lat != null && c.cus_lng != null).length
  );
  readonly coveragePercentage = computed<number>(() => {
    const total = this.totalCustomersCount();
    if (total === 0) return 0;
    return Math.round((this.geocodedCustomersCount() / total) * 100);
  });

  // Mapa de facturación acumulada por cliente
  readonly customerSalesMap = computed<Map<string, number>>(() => {
    const map = new Map<string, number>();
    const ords = this.rawOrders();
    ords.forEach((ord: any) => {
      const cId = ord.cus_uuid || ord.customer?.cus_uuid;
      if (cId) {
        const current = map.get(cId) || 0;
        const total = Number(ord.ord_totalamount) || Number(ord.ord_total) || 0;
        map.set(cId, current + total);
      }
    });
    return map;
  });

  // Puntos para la capa de calor de ventas (Heatmap)
  readonly commercialHeatPoints = computed<HeatPoint[]>(() => {
    const customers = this.rawCustomers();
    const salesMap = this.customerSalesMap();

    return customers
      .filter((c) => c.cus_lat != null && c.cus_lng != null)
      .map((c) => {
        const totalPurchased = salesMap.get(c.cus_uuid) || 0;
        return {
          lng: Number(c.cus_lng),
          lat: Number(c.cus_lat),
          weight: totalPurchased > 0 ? totalPurchased : 100,
          title: `${c.cus_name} (${this.formatMoney(totalPurchased)})`
        };
      });
  });

  // Clientes en "Zona Fría" (geolocalizados pero sin compras para mandar preventistas)
  readonly coldZoneCustomers = computed<CustomerInterface[]>(() => {
    const customers = this.rawCustomers();
    const salesMap = this.customerSalesMap();

    return customers
      .filter((c) => c.cus_lat != null && c.cus_lng != null)
      .filter((c) => (salesMap.get(c.cus_uuid) || 0) === 0);
  });

  // Marcadores de paradas o clientes según la vista activa
  readonly commercialMarkers = computed<MapMarker[]>(() => {
    const view = this.activeCommercialMapView();
    const salesMap = this.customerSalesMap();
    const customers = this.rawCustomers().filter((c) => c.cus_lat != null && c.cus_lng != null);

    if (view === 'HEATMAP') {
      return customers.map((c) => {
        const sales = salesMap.get(c.cus_uuid) || 0;
        return {
          id: c.cus_uuid,
          lng: Number(c.cus_lng),
          lat: Number(c.cus_lat),
          color: '#ef4444',
          label: '🔥',
          title: c.cus_name,
          popupHtml: `
            <div class="p-1">
              <span class="badge bg-danger mb-1">🔥 Cliente Activo</span>
              <strong class="d-block text-dark">${c.cus_name}</strong>
              <small class="text-muted d-block">${c.cus_address || 'Sin dirección'}</small>
              <div class="fw-bold text-success mt-1">Facturación: ${this.formatMoney(sales)}</div>
            </div>
          `
        };
      });
    }

    if (view === 'COLD_ZONES') {
      return this.coldZoneCustomers().map((c) => ({
        id: c.cus_uuid,
        lng: Number(c.cus_lng),
        lat: Number(c.cus_lat),
        color: '#3b82f6',
        label: '❄',
        title: c.cus_name,
        popupHtml: `
          <div class="p-1">
            <span class="badge bg-primary-subtle text-primary mb-1">Zona Fría / Preventa</span>
            <strong class="d-block text-dark">${c.cus_name}</strong>
            <small class="text-muted d-block">${c.cus_address || 'Sin dirección'}</small>
            <div class="small text-danger fw-semibold mt-1">Sin compras registradas</div>
            ${c.cus_phone ? `<div class="small mt-1"><i class="bi bi-telephone"></i> ${c.cus_phone}</div>` : ''}
          </div>
        `
      }));
    }

    return customers.map((c) => {
      const sales = salesMap.get(c.cus_uuid) || 0;
      const isCold = sales === 0;
      return {
        id: c.cus_uuid,
        lng: Number(c.cus_lng),
        lat: Number(c.cus_lat),
        color: isCold ? '#3b82f6' : '#10b981',
        label: isCold ? '❄' : '✓',
        title: c.cus_name,
        popupHtml: `
          <div class="p-1">
            <strong class="d-block text-dark">${c.cus_name}</strong>
            <small class="text-muted d-block">${c.cus_address || 'Sin dirección'}</small>
            <div class="small fw-bold mt-1 ${isCold ? 'text-secondary' : 'text-success'}">
              ${isCold ? 'Sin compras' : 'Total: ' + this.formatMoney(sales)}
            </div>
          </div>
        `
      };
    });
  });

  public setCommercialMapView(view: 'HEATMAP' | 'COLD_ZONES' | 'ALL_CUSTOMERS'): void {
    this.activeCommercialMapView.set(view);
  }

  // Menús y Overrides para Atajos de Dashboard
  private rawMenuTree = signal<MenuItemTree[]>([]);
  private rawCompanyOverrides = signal<CompanyMenuInterface[]>([]);

  // Fallback vacío por defecto (ningún atajo visible hasta que la empresa lo marque explícitamente)
  private defaultShortcuts: DashboardShortcutItem[] = [];

  // Atajos computados y filtrados dinámicamente
  readonly shortcuts = computed<DashboardShortcutItem[]>(() => {
    const rawTree = this.rawMenuTree();
    const overrides = this.rawCompanyOverrides();

    if (!rawTree || rawTree.length === 0) {
      return [];
    }

    const ovMap = new Map<string, CompanyMenuInterface>();
    overrides.forEach((ov) => ovMap.set(ov.mnu_uuid, ov));

    const list: DashboardShortcutItem[] = [];

    const processNode = (node: MenuItemTree) => {
      const ov = ovMap.get(node.mnu_uuid);

      // Por defecto la visibilidad en Dashboard es false a menos que el override de la empresa lo active explícitamente en true
      const showOnDash = (ov && ov.cmpmnu_showondashboard !== null && ov.cmpmnu_showondashboard !== undefined)
        ? !!ov.cmpmnu_showondashboard
        : false;

      const active = (ov && ov.cmpmnu_active !== null && ov.cmpmnu_active !== undefined)
        ? ov.cmpmnu_active
        : node.mnu_active;

      if (showOnDash && active) {
        const title = (ov && (ov.cmpmnu_dashboardtitle || ov.cmpmnu_title))
          ? (ov.cmpmnu_dashboardtitle || ov.cmpmnu_title)!
          : (node.mnu_dashboardtitle || node.mnu_title);

        const icon = (ov && (ov.cmpmnu_dashboardicon || ov.cmpmnu_icon))
          ? (ov.cmpmnu_dashboardicon || ov.cmpmnu_icon)!
          : (node.mnu_dashboardicon || node.mnu_icon || 'bi-grid-fill');

        const order = (ov && ov.cmpmnu_order !== null && ov.cmpmnu_order !== undefined)
          ? ov.cmpmnu_order
          : node.mnu_order;

        let cleanRoute = (node.mnu_route || '').trim();
        if (cleanRoute.startsWith('/admin/user/')) {
          cleanRoute = cleanRoute.replace('/admin/user/', '');
        } else if (cleanRoute.startsWith('/')) {
          cleanRoute = cleanRoute.substring(1);
        }

        if (cleanRoute && cleanRoute !== 'dashboard') {
          list.push({
            key: node.mnu_cod || cleanRoute || node.mnu_uuid,
            route: `/admin/user/${cleanRoute}`,
            title,
            icon,
            order,
          });
        }
      }

      if (node.items && node.items.length > 0) {
        node.items.forEach((child) => processNode(child));
      }
    };

    rawTree.forEach((root) => processNode(root));

    if (list.length === 0) {
      return [];
    }

    const filtered = this._filterShortcutsByRbac(list);
    filtered.sort((a, b) => a.order - b.order);
    return filtered;
  });

  // KPIs Financieros y de Despacho Reactivos (excluyendo pedidos CANCELADO)
  readonly kpiTotalBags = computed<number>(() =>
    this.orders()
      .filter((order) => order.rawStatus !== 'CANCELADO')
      .reduce((acc, order) => acc + order.totalUnits, 0)
  );

  readonly kpiPaidAmount = computed<number>(() =>
    this.orders()
      .filter((order) => order.rawStatus === 'PAGADO')
      .reduce((acc, order) => acc + order.total, 0)
  );

  readonly kpiCashCollected = computed<number>(() =>
    this.orders()
      .filter((order) => order.rawStatus === 'PAGADO')
      .reduce((acc, order) => {
        if (order.cashAmount > 0) return acc + order.cashAmount;
        if (order.paymentMethod === 'EFECTIVO' || !order.paymentMethod) return acc + order.total;
        return acc;
      }, 0)
  );

  readonly kpiTransferCollected = computed<number>(() =>
    this.orders()
      .filter((order) => order.rawStatus === 'PAGADO')
      .reduce((acc, order) => {
        if (order.transferAmount > 0) return acc + order.transferAmount;
        if (order.paymentMethod === 'TRANSFERENCIA') return acc + order.total;
        return acc;
      }, 0)
  );

  readonly kpiPendingAmount = signal<number>(0);

  // Seller Commission KPIs (excluding CANCELADO orders)
  readonly kpiCommissionPaid = computed<number>(() =>
    this.orders()
      .filter((order) => order.rawStatus === 'PAGADO')
      .reduce((acc, order) => acc + order.commissionAmount, 0)
  );

  readonly kpiCommissionPending = computed<number>(() =>
    this.orders()
      .filter((order) => order.rawStatus !== 'PAGADO' && order.rawStatus !== 'CANCELADO')
      .reduce((acc, order) => acc + order.commissionAmount, 0)
  );

  readonly kpiCommissionTotal = computed<number>(
    () => this.kpiCommissionPaid() + this.kpiCommissionPending()
  );

  constructor() {
    const qp = this._route.snapshot.queryParamMap;
    const periodParam = qp.get('period');
    if (
      periodParam === 'day' ||
      periodParam === 'week' ||
      periodParam === 'month' ||
      periodParam === 'year' ||
      periodParam === 'range'
    ) {
      this.selectedPeriod.set(periodParam);
    }
    const startParam = qp.get('startDate');
    const endParam = qp.get('endDate');
    if (startParam) this.customStartDate.set(startParam);
    if (endParam) this.customEndDate.set(endParam);

    // Reaccionar automáticamente ante cambios de compañía activa, rol activo o usuario autenticado
    effect(() => {
      const comp = this._companyContext.activeCompany();
      this._companyContext.activeRole();
      this._authService.currentUser();

      if (comp?.cmp_uuid) {
        untracked(() => {
          this.loadDashboardData();
          this.loadMenuShortcuts(comp.cmp_uuid);
        });
      }
    });
  }

  private loadMenuShortcuts(cmpUuid: string): void {
    forkJoin({
      tree: this._menusService.getMenuTree().pipe(catchError(() => of({ data: [] }))),
      overrides: this._companyMenusService.getCompanyMenus(cmpUuid).pipe(catchError(() => of({ data: [] }))),
    }).subscribe({
      next: ({ tree, overrides }) => {
        this.rawMenuTree.set(tree.data || []);
        this.rawCompanyOverrides.set(overrides.data || []);
      },
    });
  }

  private _filterShortcutsByRbac(items: DashboardShortcutItem[]): DashboardShortcutItem[] {
    return items.filter((item) => {
      const r = item.route.toLowerCase();

      if (r.includes('production') && !this.showProduction()) return false;
      if (r.includes('new-order') && !this.showSales()) return false;
      if (r.includes('delivery') && !this._companyContext.canDeliver()) return false;
      if (r.includes('orders') && !this.showOrdersHistory()) return false;
      if (r.includes('customers') && !this.showCustomers()) return false;
      if (r.includes('products') && !this.showProducts()) return false;
      if (r.includes('price-tiers') && !this.showPriceTiers()) return false;
      if (r.includes('machines') && !this.showMachines()) return false;
      if (r.includes('stock-movements') && !this.showStockMovements()) return false;
      if (r.includes('team') && !this.showTeam()) return false;

      return true;
    });
  }

  public loadDashboardData(): void {
    const cmp_uuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmp_uuid) {
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);

    // Cargar Stock de Productos Terminados en Cámara
    this._productService.getProducts(cmp_uuid).subscribe({
      next: (res) => {
        if (res?.data && Array.isArray(res.data)) {
          const rawFinished = res.data.filter(
            (p) => p.prd_type === 'FINISHED' && p.prd_active !== false
          );
          this.rawFinishedProducts.set(rawFinished);
          const finishedProducts = rawFinished.map((p) => {
            const stock = Number(p.prd_currentstock) || 0;
            const reserved = Number(p.prd_reservedstock) || 0;
            const available =
              p.prd_availablestock !== undefined
                ? Number(p.prd_availablestock) || 0
                : Math.max(0, stock - reserved);
            const shortfall =
              p.prd_shortfall !== undefined
                ? Number(p.prd_shortfall) || 0
                : Math.max(0, reserved - stock);
            return {
              id: p.prd_uuid,
              name: p.prd_name,
              stock,
              reserved,
              available,
              shortfall,
              minStock: Number(p.prd_minstockalert) || 0
            };
          });
          this.stockItems.set(finishedProducts);
        }
      },
      error: (err) => console.warn('Error al cargar stock para dashboard:', err)
    });

    // Cargar Pedidos (filtrados por período/fechas y por vendedor si el rol activo es SELLER)
    const isSellerRole = this.isSeller();
    const currentUserUuid = this._authService.currentUser()?.usr_uuid;
    const period = this.selectedPeriod();
    const orderFilters: OrderFilters = {
      dateField: 'delivery',
      ...(period === 'range'
        ? {
            startDate: this.customStartDate() || undefined,
            endDate: this.customEndDate() || undefined
          }
        : { period }),
      ...(isSellerRole && currentUserUuid ? { usr_uuid_seller: currentUserUuid } : {})
    };

    if (isSellerRole && !currentUserUuid) {
      this.orders.set([]);
      this.rawOrders.set([]);
      this.kpiPendingAmount.set(0);
      this.isLoading.set(false);
    } else {
      const sellerFilter =
        isSellerRole && currentUserUuid ? { usr_uuid_seller: currentUserUuid } : {};

      forkJoin({
        ctaCte: this._orderService
          .getOrders(cmp_uuid, { status: 'CUENTA_CORRIENTE', ...sellerFilter })
          .pipe(catchError(() => of(null))),
        debe: this._orderService
          .getOrders(cmp_uuid, { status: 'ENTREGADO_DEBE', ...sellerFilter })
          .pipe(catchError(() => of(null)))
      }).subscribe(({ ctaCte, debe }) => {
        const pendingOrders = [
          ...(Array.isArray(ctaCte?.data) ? ctaCte.data : []),
          ...(Array.isArray(debe?.data) ? debe.data : [])
        ];
        const totalPending = pendingOrders.reduce(
          (sum, ord) => sum + (Number(ord.ord_totalamount) || 0),
          0
        );
        this.kpiPendingAmount.set(totalPending);
      });

      this._orderService.getOrders(cmp_uuid, orderFilters).subscribe({
        next: (res) => {
          this.isLoading.set(false);
          if (res?.data && Array.isArray(res.data)) {
            const mappedOrders: DashboardOrderItem[] = res.data.map((ord: OrderInterface) => {
              const rawDetails = (ord as any).details || [];
              const totalUnits = rawDetails.reduce(
                (acc: number, d: any) => acc + (Number(d.ordd_quantity) || 0),
                0
              );
              const summaryParts = rawDetails.map(
                (d: any) => `${d.ordd_quantity}x ${d.product?.prd_name || 'Bolsa'}`
              );

              const scheduledYmd = extractScheduledDateYmd(ord);

              return {
                id: ord.ord_uuid,
                orderNumber: formatOrderNumber(ord),
                scheduledDate: scheduledYmd,
                scheduledDateDisplay: formatYmdToDisplay(scheduledYmd),
                isFutureScheduled: scheduledYmd > getLocalDateYmd(),
                customerName: (ord as any).customer?.cus_name || 'Cliente sin nombre',
                customerTier: 'C',
                address: (ord as any).customer?.cus_address || 'Sin dirección',
                itemsSummary: summaryParts.join(', ') || 'Sin detalle',
                total: Number(ord.ord_totalamount) || 0,
                totalUnits: totalUnits || 0,
                status: this._mapToDashboardStatus(ord.ord_status as BackendOrderStatus),
                rawStatus: ord.ord_status,
                paymentMethod: ord.ord_paymentmethod || null,
                cashAmount: Number(ord.ord_cashamount) || 0,
                transferAmount: Number(ord.ord_transferamount) || 0,
                commissionType: (ord.ord_commissiontype || 'NONE') as OrderCommissionType,
                commissionRate: Number(ord.ord_commissionrate) || 0,
                commissionAmount: Number(ord.ord_commissionamount) || 0
              };
            });

            this.orders.set(mappedOrders);
            this.rawOrders.set(res.data);
          }
        },
        error: (err) => {
          this.isLoading.set(false);
          this.errorMessage.set('No se pudieron consultar los pedidos de la jornada.');
          console.warn('Error al cargar pedidos para dashboard:', err);
        }
      });
    }

    // Cargar Clientes para Inteligencia Comercial y Mapa de Calor (solo Dueño / Sysadmin)
    if (this.isOwner() && this.showSales()) {
      this._customerService.getCustomers(cmp_uuid).subscribe({
        next: (res) => {
          if (res?.data && Array.isArray(res.data)) {
            this.rawCustomers.set(res.data);
          }
        },
        error: (err) => console.warn('Error al cargar clientes para heatmap:', err)
      });
    } else {
      this.rawCustomers.set([]);
    }

    // Cargar Lotes de Producción si la empresa tiene producción activa
    if (this.showProduction()) {
      forkJoin({
        orders: this._productionOrderService.getProductionOrders(cmp_uuid),
        machines: this._machineService.getMachines(cmp_uuid),
        products: this._productService.getProducts(cmp_uuid)
      }).subscribe({
        next: ({ orders, machines, products }) => {
          const rawOrders: ProductionOrderInterface[] =
            (orders as any)?.data || (Array.isArray(orders) ? orders : []);
          const rawMachines: MachineInterface[] =
            (machines as any)?.data || (Array.isArray(machines) ? machines : []);
          const rawProducts: ProductInterface[] =
            (products as any)?.data || (Array.isArray(products) ? products : []);

          const sortedOrders = [...rawOrders].sort((a, b) => {
            const dateA = new Date(a.prdord_productiondate || a.prdord_createdat || 0).getTime();
            const dateB = new Date(b.prdord_productiondate || b.prdord_createdat || 0).getTime();
            return dateB - dateA;
          });

          const logs: DashboardProductionLog[] = sortedOrders.slice(0, 5).map((ord) => {
            const pDate = ord.prdord_productiondate
              ? new Date(ord.prdord_productiondate)
              : ord.prdord_createdat
              ? new Date(ord.prdord_createdat)
              : new Date();
            const hours = String(pDate.getHours()).padStart(2, '0');
            const minutes = String(pDate.getMinutes()).padStart(2, '0');
            const time = `${hours}:${minutes}`;

            const machineName =
              rawMachines.find((m) => m.mch_uuid === ord.mch_uuid)?.mch_name || 'Línea de Envasado';
            const productName =
              rawProducts.find((p) => p.prd_uuid === ord.prd_uuid)?.prd_name || 'Bolsa de Hielo';

            return {
              id: ord.prdord_uuid,
              machine: machineName,
              productName: productName,
              qty: Number(ord.prdord_producedqty) || 0,
              waste: Number(ord.prdord_wasteqty) || 0,
              time
            };
          });

          this.productionLogs.set(logs);
        },
        error: (err) => console.warn('Error al cargar lotes de producción para dashboard:', err)
      });
    }
  }

  public getStatusBadgeClass(status: OrderStatus): string {
    const badgeMap: Record<OrderStatus, string> = {
      'PENDIENTE DE ENTREGA': 'badge-pendiente',
      'ENTREGADO DEBE': 'badge-debe',
      'PAGADO': 'badge-pagado',
      'CUENTA CORRIENTE': 'badge-ctacte',
      'CANCELADO': 'bg-danger-subtle text-danger border border-danger-subtle'
    };
    return badgeMap[status] ?? 'badge-pendiente';
  }

  public onPeriodChange(period: OrderPeriod | 'range'): void {
    this.selectedPeriod.set(period);
    if (period !== 'range') {
      this._reloadDashboardOrders();
    }
  }

  public onCustomStartDateChange(value: string): void {
    this.customStartDate.set(value);
  }

  public onCustomEndDateChange(value: string): void {
    this.customEndDate.set(value);
  }

  public applyCustomDateRange(): void {
    if (this.selectedPeriod() === 'range') {
      this._reloadDashboardOrders();
    }
  }

  private _reloadDashboardOrders(): void {
    this.loadDashboardData();
  }

  public formatMoney(amount: number): string {
    return (
      '$' +
      amount.toLocaleString('es-AR', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2
      })
    );
  }

  private _mapToDashboardStatus(backendStatus: BackendOrderStatus | string): OrderStatus {
    switch (backendStatus) {
      case 'PAGADO':
        return 'PAGADO';
      case 'ENTREGADO_DEBE':
        return 'ENTREGADO DEBE';
      case 'CUENTA_CORRIENTE':
        return 'CUENTA CORRIENTE';
      case 'CANCELADO':
        return 'CANCELADO';
      default:
        return 'PENDIENTE DE ENTREGA';
    }
  }
}
