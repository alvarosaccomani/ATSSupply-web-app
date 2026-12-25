import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
import { CompanyContextService } from '@services/company-context';
import { AuthService } from '@services/auth';
import {
  OrderService,
  OrderFilters,
  OrderStockDeficitInfo,
  computeOrdersStockDeficit,
  extractScheduledDateYmd,
  formatOrderNumber,
  formatYmdToDisplay,
  getLocalDateYmd
} from '@services/orders';
import { CustomerService } from '@services/customers';
import { ProductService } from '@services/products';
import { OrderHistoryService } from '@services/order-history';
import { UserRolesCompanyService } from '@services/user-roles-company';
import { OrdersCalendar } from '@components/orders-calendar/orders-calendar';
import { OrderInterface, OrderStatus, PaymentMethod } from '@interfaces/order';
import { CustomerInterface } from '@interfaces/customer';
import { ProductInterface } from '@interfaces/product';
import { OrderHistoryInterface } from '@interfaces/order-history';
import { UserRolCompanyInterface } from '@interfaces/user-rol-company';

@Component({
  selector: 'app-orders',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, OrdersCalendar],
  templateUrl: './orders.html',
  styleUrl: './orders.scss'
})
export class Orders implements OnInit {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _authService = inject(AuthService);
  private readonly _orderService = inject(OrderService);
  private readonly _customerService = inject(CustomerService);
  private readonly _productService = inject(ProductService);
  private readonly _orderHistoryService = inject(OrderHistoryService);
  private readonly _userRolesCompanyService = inject(UserRolesCompanyService);
  private readonly _router = inject(Router);

  // Empresa activa y permisos por rol
  readonly activeCompany = this._companyContext.activeCompany;
  readonly isSeller = this._companyContext.isSeller;
  readonly canManageOrderPayments = computed<boolean>(() => !this.isSeller());

  // Estados de carga y alertas
  readonly isLoading = signal<boolean>(false);
  readonly isActionLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  // Listados principales
  readonly rawOrders = signal<OrderInterface[]>([]);
  readonly customers = signal<CustomerInterface[]>([]);
  readonly products = signal<ProductInterface[]>([]);
  readonly rawCompanyMembers = signal<UserRolCompanyInterface[]>([]);

  readonly drivers = computed<{ id: string; name: string }[]>(() => {
    const driverMap = new Map<string, string>();
    for (const urc of this.rawCompanyMembers()) {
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
    }

    for (const ord of this.rawOrders()) {
      if (ord.usr_uuid_driver && !driverMap.has(ord.usr_uuid_driver)) {
        const drv = ord.driver;
        const name = drv?.usr_name
          ? `${drv.usr_name} ${drv.usr_surname || drv.usr_lastname || ''}`.trim()
          : 'Chofer';
        driverMap.set(ord.usr_uuid_driver, name);
      }
    }

    return Array.from(driverMap.entries()).map(([id, name]) => ({ id, name }));
  });

  readonly sellers = computed<{ id: string; name: string }[]>(() => {
    const sellerMap = new Map<string, string>();
    const memberNameByUuid = new Map<string, string>();

    for (const urc of this.rawCompanyMembers()) {
      if (!urc.usr_uuid) continue;
      const name = urc.usr
        ? `${urc.usr.usr_name} ${urc.usr.usr_surname || ''}`.trim()
        : urc.usr_name || 'Vendedor';
      memberNameByUuid.set(urc.usr_uuid, name);

      const roleName = (urc.rol_name || urc.rol?.rol_name || '').toLowerCase();
      const isSellerRole =
        roleName.includes('vendedor') ||
        roleName.includes('seller') ||
        roleName.includes('ventas') ||
        roleName.includes('preventista') ||
        (urc.usrrolcmp_commissiontype && urc.usrrolcmp_commissiontype !== 'NONE');

      if (isSellerRole) {
        sellerMap.set(urc.usr_uuid, name);
      }
    }

    for (const ord of this.rawOrders()) {
      if (ord.usr_uuid_seller && !sellerMap.has(ord.usr_uuid_seller)) {
        const slr = ord.seller;
        const name = slr?.usr_name
          ? `${slr.usr_name} ${slr.usr_surname || slr.usr_lastname || ''}`.trim()
          : memberNameByUuid.get(ord.usr_uuid_seller) || 'Vendedor';
        sellerMap.set(ord.usr_uuid_seller, name);
      }
    }

    return Array.from(sellerMap.entries()).map(([id, name]) => ({ id, name }));
  });

  // Historial de cambios de estado del pedido seleccionado
  readonly orderHistory = signal<OrderHistoryInterface[]>([]);
  readonly isLoadingHistory = signal<boolean>(false);

  // Modo de visualización: Lista o Calendario de entregas programadas
  readonly activeViewMode = signal<'LIST' | 'CALENDAR'>('LIST');

  // Filtros reactivos
  readonly selectedStatus = signal<string>('');
  readonly selectedPaymentMethod = signal<PaymentMethod | ''>('');
  readonly selectedCustomerUuid = signal<string>('');
  readonly selectedDriverUuid = signal<string>('');
  readonly selectedSellerUuid = signal<string>('');
  readonly invoiceFilter = signal<'ALL' | 'WITH_INVOICE' | 'WITHOUT_INVOICE'>('ALL');
  readonly onlyDeficitFilter = signal<boolean>(false);
  readonly dateFilterField = signal<'scheduled' | 'order'>('scheduled');
  readonly startDate = signal<string>(this._getOffsetDateYmd(-30));
  readonly endDate = signal<string>(this._getOffsetDateYmd(0));

  private _getOffsetDateYmd(daysOffset: number): string {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  readonly searchQuery = signal<string>('');

  // Modal de Detalle
  readonly isDetailModalOpen = signal<boolean>(false);
  readonly selectedOrder = signal<OrderInterface | null>(null);
  readonly isFetchingDetail = signal<boolean>(false);

  // Modal de Confirmación de Cancelación
  readonly isCancelModalOpen = signal<boolean>(false);
  readonly orderToCancel = signal<OrderInterface | null>(null);

  // Déficit FIFO por pedido pendiente
  readonly orderDeficitMap = computed<Record<string, OrderStockDeficitInfo>>(() =>
    computeOrdersStockDeficit(this.rawOrders(), this.products())
  );

  readonly deficitOrdersCount = computed<number>(
    () =>
      Object.values(this.orderDeficitMap()).filter(
        (d) => d.status === 'PARTIAL' || d.status === 'NO_STOCK'
      ).length
  );

  // Pedidos filtrados localmente
  readonly filteredOrders = computed<OrderInterface[]>(() => {
    const list = this.rawOrders();
    const status = this.selectedStatus();
    const cusUuid = this.selectedCustomerUuid();
    const driverUuid = this.selectedDriverUuid();
    const sellerUuid = this.selectedSellerUuid();
    const invoiceMode = this.invoiceFilter();
    const onlyDeficit = this.onlyDeficitFilter();
    const deficitMap = this.orderDeficitMap();
    const query = this.searchQuery().trim().toLowerCase();
    const dateField = this.dateFilterField();
    const start = this.startDate();
    const end = this.endDate();

    return list.filter((ord) => {
      // Filtro rápido: Para Producir (déficit de stock)
      if (onlyDeficit) {
        const def = deficitMap[ord.ord_uuid];
        if (!def || (def.status !== 'PARTIAL' && def.status !== 'NO_STOCK')) return false;
      }

      // Filtro por Estado
      if (status && ord.ord_status !== status) return false;

      // Filtro por Cliente
      if (cusUuid && ord.cus_uuid !== cusUuid) return false;

      // Filtro por Vendedor (Owner/Admin)
      if (!this.isSeller() && sellerUuid && ord.usr_uuid_seller !== sellerUuid) return false;

      // Filtro por Chofer
      if (driverUuid === 'UNASSIGNED') {
        if (ord.usr_uuid_driver) return false;
      } else if (driverUuid) {
        if (ord.usr_uuid_driver !== driverUuid) return false;
      }

      // Filtro por Facturación
      const requiresInv = Boolean(ord.ord_requiresinvoice || ord.customer?.cus_requiresinvoice);
      if (invoiceMode === 'WITH_INVOICE' && !requiresInv) return false;
      if (invoiceMode === 'WITHOUT_INVOICE' && requiresInv) return false;

      // Filtro por Fecha (Entrega Programada o Toma de Pedido)
      if (start || end) {
        if (dateField === 'scheduled') {
          const schedYmd = extractScheduledDateYmd(ord);
          if (start && schedYmd < start) return false;
          if (end && schedYmd > end) return false;
        } else {
          const orderYmd = getLocalDateYmd(ord.ord_orderdate || ord.ord_createdat);
          if (start && orderYmd < start) return false;
          if (end && orderYmd > end) return false;
        }
      }

      // Búsqueda por texto (N° de pedido, nombre de cliente, dirección, notas o UUID)
      if (query) {
        const customer = (ord as any).customer || this.customers().find((c) => c.cus_uuid === ord.cus_uuid);
        const cusName = (customer?.cus_name || '').toLowerCase();
        const cusAddress = (customer?.cus_address || '').toLowerCase();
        const notes = (ord.ord_notes || '').toLowerCase();
        const uuid = (ord.ord_uuid || '').toLowerCase();
        const orderNum = formatOrderNumber(ord).toLowerCase();
        const rawNum = ord.ord_number != null ? String(ord.ord_number) : '';
        const driverName = this.getDriverName(ord).toLowerCase();
        const sellerName = this.getSellerName(ord).toLowerCase();
        const matches =
          cusName.includes(query) ||
          cusAddress.includes(query) ||
          notes.includes(query) ||
          uuid.includes(query) ||
          orderNum.includes(query) ||
          rawNum.includes(query.replace(/^#/, '')) ||
          driverName.includes(query) ||
          sellerName.includes(query);
        if (!matches) return false;
      }

      return true;
    });
  });

  // KPIs Comerciales Computados
  readonly kpiTotalAmount = computed<number>(() => {
    return this.filteredOrders()
      .filter((o) => o.ord_status !== 'CANCELADO')
      .reduce((sum, o) => sum + Number(o.ord_totalamount || 0), 0);
  });

  readonly kpiTotalPaid = computed<number>(() => {
    return this.filteredOrders()
      .filter((o) => o.ord_status === 'PAGADO')
      .reduce((sum, o) => sum + Number(o.ord_totalamount || 0), 0);
  });

  readonly kpiCashCollected = computed<number>(() => {
    return this.filteredOrders()
      .filter((o) => o.ord_status === 'PAGADO')
      .reduce((sum, o) => {
        const cash = Number(o.ord_cashamount || 0);
        if (cash > 0) return sum + cash;
        if (o.ord_paymentmethod === 'EFECTIVO' || !o.ord_paymentmethod) {
          return sum + Number(o.ord_totalamount || 0);
        }
        return sum;
      }, 0);
  });

  readonly kpiTransferCollected = computed<number>(() => {
    return this.filteredOrders()
      .filter((o) => o.ord_status === 'PAGADO')
      .reduce((sum, o) => {
        const transfer = Number(o.ord_transferamount || 0);
        if (transfer > 0) return sum + transfer;
        if (o.ord_paymentmethod === 'TRANSFERENCIA') {
          return sum + Number(o.ord_totalamount || 0);
        }
        return sum;
      }, 0);
  });

  readonly kpiTotalPending = computed<number>(() => {
    return this.filteredOrders()
      .filter((o) => o.ord_status === 'PENDIENTE_DE_ENTREGA' || o.ord_status === 'ENTREGADO_DEBE' || o.ord_status === 'CUENTA_CORRIENTE')
      .reduce((sum, o) => sum + Number(o.ord_totalamount || 0), 0);
  });

  readonly kpiTotalUnits = computed<number>(() => {
    return this.filteredOrders()
      .filter((o) => o.ord_status !== 'CANCELADO')
      .reduce((sum, o) => sum + this.getOrderTotalUnits(o), 0);
  });

  // Seller Commission KPIs (excluding CANCELADO orders)
  readonly kpiCommissionPaid = computed<number>(() => {
    return this.filteredOrders()
      .filter((o) => o.ord_status === 'PAGADO')
      .reduce((sum, o) => sum + Number(o.ord_commissionamount || 0), 0);
  });

  readonly kpiCommissionPending = computed<number>(() => {
    return this.filteredOrders()
      .filter((o) => o.ord_status !== 'PAGADO' && o.ord_status !== 'CANCELADO')
      .reduce((sum, o) => sum + Number(o.ord_commissionamount || 0), 0);
  });

  readonly kpiCommissionTotal = computed<number>(() => {
    return this.kpiCommissionPaid() + this.kpiCommissionPending();
  });

  readonly invoiceOrdersCount = computed<number>(() => {
    return this.rawOrders().filter(
      (o) => o.ord_status !== 'CANCELADO' && Boolean(o.ord_requiresinvoice || o.customer?.cus_requiresinvoice)
    ).length;
  });

  constructor() {
    effect(() => {
      const comp = this._companyContext.activeCompany();
      this._companyContext.activeRole();
      this._authService.currentUser();

      if (comp?.cmp_uuid) {
        untracked(() => this.loadData());
      }
    });
  }

  public ngOnInit(): void {
    this.loadData();
  }

  public loadData(): void {
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid) return;

    this.isLoading.set(true);
    this.errorMessage.set(null);

    // 1. Cargar clientes para enriquecer selector y nombres
    this._customerService.getCustomers(cmp.cmp_uuid).subscribe({
      next: (res) => {
        const list = Array.isArray(res) ? res : (res as any)?.data || [];
        this.customers.set(list);
      },
      error: (err) => console.warn('Aviso: no se pudieron cargar clientes:', err)
    });

    // 2. Cargar productos para mapear nombres de ítems en el modal
    this._productService.getProducts(cmp.cmp_uuid).subscribe({
      next: (res) => {
        const list = Array.isArray(res) ? res : (res as any)?.data || [];
        this.products.set(list);
      },
      error: (err) => console.warn('Aviso: no se pudieron cargar productos:', err)
    });

    // 3. Cargar choferes de la empresa
    this.loadDrivers(cmp.cmp_uuid);

    // 4. Cargar pedidos
    this.fetchOrders(cmp.cmp_uuid);
  }

  public loadDrivers(cmpUuid: string): void {
    this._userRolesCompanyService.getUserRolesCompany(cmpUuid).subscribe({
      next: (res) => {
        const list = Array.isArray(res?.data) ? res.data : [];
        this.rawCompanyMembers.set(list);
      },
      error: (err) => console.warn('Aviso: no se pudieron cargar colaboradores:', err)
    });
  }

  public fetchOrders(cmpUuid: string): void {
    const filters: OrderFilters = {};

    if (this.isSeller()) {
      const sellerUuid = this._authService.currentUser()?.usr_uuid;
      if (!sellerUuid) {
        this.rawOrders.set([]);
        this.isLoading.set(false);
        return;
      }
      filters.usr_uuid_seller = sellerUuid;
    } else if (this.selectedSellerUuid()) {
      filters.usr_uuid_seller = this.selectedSellerUuid();
    }

    if (this.selectedStatus()) filters.status = this.selectedStatus();
    if (this.selectedPaymentMethod()) filters.paymentMethod = this.selectedPaymentMethod();
    if (this.selectedCustomerUuid()) filters.cus_uuid = this.selectedCustomerUuid();
    if (this.selectedDriverUuid() && this.selectedDriverUuid() !== 'UNASSIGNED') {
      filters.usr_uuid_driver = this.selectedDriverUuid();
    }
    if (this.invoiceFilter() === 'WITH_INVOICE') filters.requiresInvoice = true;
    if (this.invoiceFilter() === 'WITHOUT_INVOICE') filters.requiresInvoice = false;
    if (this.startDate() || this.endDate()) {
      filters.dateField = this.dateFilterField();
      if (this.startDate()) filters.startDate = this.startDate();
      if (this.endDate()) filters.endDate = this.endDate();
    }

    this._orderService.getOrders(cmpUuid, filters).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        const list = Array.isArray(res) ? res : (res as any)?.data || [];
        // Ordenar desc por fecha
        list.sort((a: any, b: any) => {
          const dateA = new Date(a.ord_orderdate || a.ord_createdat || 0).getTime();
          const dateB = new Date(b.ord_orderdate || b.ord_createdat || 0).getTime();
          return dateB - dateA;
        });
        this.rawOrders.set(list);
      },
      error: (err) => {
        this.isLoading.set(false);
        console.error('Error al recuperar pedidos:', err);
        this.errorMessage.set(err.error?.message || 'No se pudieron recuperar los pedidos.');
      }
    });
  }

  public onFilterChange(): void {
    const cmp = this.activeCompany();
    if (cmp?.cmp_uuid) {
      this.fetchOrders(cmp.cmp_uuid);
    }
  }

  public resetFilters(): void {
    this.selectedStatus.set('');
    this.selectedPaymentMethod.set('');
    this.selectedCustomerUuid.set('');
    this.selectedDriverUuid.set('');
    this.selectedSellerUuid.set('');
    this.invoiceFilter.set('ALL');
    this.startDate.set('');
    this.endDate.set('');
    this.searchQuery.set('');
    this.onFilterChange();
  }

  public orderRequiresInvoice(order?: OrderInterface | null): boolean {
    if (!order) return false;
    return Boolean(order.ord_requiresinvoice || order.customer?.cus_requiresinvoice);
  }

  public openDetailModal(order: OrderInterface): void {
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid) return;

    this.isDetailModalOpen.set(true);
    this.selectedOrder.set(order);
    this.isFetchingDetail.set(true);
    this.loadOrderHistory(order.ord_uuid);

    // Obtener detalle completo desde el backend para garantizar ítems
    this._orderService.getOrderById(cmp.cmp_uuid, order.ord_uuid).subscribe({
      next: (res) => {
        this.isFetchingDetail.set(false);
        const detail = (res as any)?.data || res;
        this.selectedOrder.set(detail);
      },
      error: (err) => {
        this.isFetchingDetail.set(false);
        console.warn('Aviso: se usa el detalle local del pedido:', err);
      }
    });
  }

  public closeDetailModal(): void {
    this.isDetailModalOpen.set(false);
    this.selectedOrder.set(null);
    this.orderHistory.set([]);
  }

  public loadOrderHistory(ord_uuid: string): void {
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid || !ord_uuid) return;

    this.isLoadingHistory.set(true);
    this.orderHistory.set([]);

    this._orderHistoryService.getOrderHistory(cmp.cmp_uuid, ord_uuid).subscribe({
      next: (res) => {
        this.isLoadingHistory.set(false);
        if (res?.data && Array.isArray(res.data)) {
          this.orderHistory.set(res.data);
        }
      },
      error: (err) => {
        this.isLoadingHistory.set(false);
        console.warn('No se pudo cargar el historial del pedido:', err);
      }
    });
  }

  public openCancelConfirmation(order: OrderInterface): void {
    if (!this.canManageOrderPayments()) return;
    this.orderToCancel.set(order);
    this.isCancelModalOpen.set(true);
  }

  public closeCancelModal(): void {
    this.isCancelModalOpen.set(false);
    this.orderToCancel.set(null);
  }

  public confirmCancelOrder(): void {
    if (!this.canManageOrderPayments()) return;
    const cmp = this.activeCompany();
    const ord = this.orderToCancel();
    if (!cmp?.cmp_uuid || !ord) return;

    this.isActionLoading.set(true);
    this._orderService
      .updateOrder(cmp.cmp_uuid, ord.ord_uuid, { ord_status: 'CANCELADO' })
      .subscribe({
        next: () => {
          this.isActionLoading.set(false);
          this.closeCancelModal();
          this.closeDetailModal();
          this.successMessage.set(`El pedido ${formatOrderNumber(ord)} fue cancelado y su stock reintegrado.`);
          this.loadData();
          setTimeout(() => this.successMessage.set(null), 5000);
        },
        error: (err) => {
          this.isActionLoading.set(false);
          console.error('Error al cancelar pedido:', err);
          this.errorMessage.set(err.error?.message || 'No se pudo cancelar el pedido.');
        }
      });
  }

  readonly orderToReactivate = signal<OrderInterface | null>(null);
  readonly reactivateDate = signal<string>('');
  readonly reactivateUseToday = signal<boolean>(false);

  public openReactivateModal(order: OrderInterface): void {
    this.orderToReactivate.set(order);
    this.reactivateUseToday.set(false);
    this.reactivateDate.set(this._getDefaultReactivateDate(order));
  }

  public closeReactivateModal(): void {
    this.orderToReactivate.set(null);
  }

  public onReactivateUseTodayChange(checked: boolean): void {
    this.reactivateUseToday.set(checked);
    if (checked) {
      this.reactivateDate.set(getLocalDateYmd());
    } else {
      const ord = this.orderToReactivate();
      if (ord) {
        this.reactivateDate.set(this._getDefaultReactivateDate(ord));
      }
    }
  }

  private _getDefaultReactivateDate(order: OrderInterface): string {
    const scheduled = (order.ord_scheduleddate || '').toString().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(scheduled)) return scheduled;
    const cancelledAt = (order.ord_updatedat || '').toString().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(cancelledAt)) return cancelledAt;
    return getLocalDateYmd();
  }

  public confirmReactivateOrder(): void {
    if (!this.canManageOrderPayments()) return;
    const cmp = this.activeCompany();
    const ord = this.orderToReactivate();
    const targetDate = this.reactivateDate();
    if (!cmp?.cmp_uuid || !ord || !targetDate) return;

    this.isActionLoading.set(true);
    this._orderService
      .updateOrder(cmp.cmp_uuid, ord.ord_uuid, {
        ord_status: 'PENDIENTE_DE_ENTREGA',
        ord_scheduleddate: targetDate
      })
      .subscribe({
        next: () => {
          this.isActionLoading.set(false);
          this.closeReactivateModal();
          this.successMessage.set(
            `El pedido ${formatOrderNumber(ord)} fue reactivado a Pendiente de Entrega para el ${targetDate}.`
          );
          this.loadData();
          setTimeout(() => this.successMessage.set(null), 5000);
        },
        error: (err) => {
          this.isActionLoading.set(false);
          this.errorMessage.set(err.error?.message || 'No se pudo reactivar el pedido.');
        }
      });
  }

  public markAsPaid(order: OrderInterface): void {
    if (!this.canManageOrderPayments()) return;
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid) return;

    this.isActionLoading.set(true);
    this._orderService
      .updateOrder(cmp.cmp_uuid, order.ord_uuid, { ord_status: 'PAGADO' })
      .subscribe({
        next: () => {
          this.isActionLoading.set(false);
          this.successMessage.set(`¡Pedido ${formatOrderNumber(order)} marcado como PAGADO!`);
          this.loadData();
          if (this.selectedOrder()?.ord_uuid === order.ord_uuid) {
            this.selectedOrder.update((curr) => curr ? { ...curr, ord_status: 'PAGADO' } : null);
          }
          setTimeout(() => this.successMessage.set(null), 4000);
        },
        error: (err) => {
          this.isActionLoading.set(false);
          console.error('Error al actualizar estado:', err);
          this.errorMessage.set(err.error?.message || 'No se pudo actualizar el estado del pedido.');
        }
      });
  }

  public formatOrderNum(order?: OrderInterface | null): string {
    return formatOrderNumber(order);
  }

  public formatScheduledDate(order?: OrderInterface | null): string {
    if (!order) return '-';
    return formatYmdToDisplay(extractScheduledDateYmd(order));
  }

  public isScheduledFuture(order: OrderInterface): boolean {
    return extractScheduledDateYmd(order) > getLocalDateYmd();
  }

  public isScheduledOverdue(order: OrderInterface): boolean {
    return (
      order.ord_status === 'PENDIENTE_DE_ENTREGA' &&
      extractScheduledDateYmd(order) < getLocalDateYmd()
    );
  }

  public goToCustomerCheckingAccount(order: OrderInterface): void {
    if (this.selectedOrder()) {
      this.closeDetailModal();
    }
    this._router.navigate(['/admin/user/customers'], {
      queryParams: {
        cus_uuid: order.cus_uuid,
        openStatement: 'true'
      }
    });
  }

  public getCustomerName(order: OrderInterface): string {
    const rawCus = (order as any).customer;
    if (rawCus?.cus_name) return rawCus.cus_name;
    const found = this.customers().find((c) => c.cus_uuid === order.cus_uuid);
    return found ? found.cus_name : 'Cliente no especificado';
  }

  public getCustomerAddress(order: OrderInterface): string {
    const rawCus = (order as any).customer;
    if (rawCus?.cus_address) return rawCus.cus_address;
    const found = this.customers().find((c) => c.cus_uuid === order.cus_uuid);
    return found?.cus_address || 'Sin dirección';
  }

  public getDriverName(order: OrderInterface): string {
    if (order.driver?.usr_name) {
      return `${order.driver.usr_name} ${order.driver.usr_surname || order.driver.usr_lastname || ''}`.trim();
    }
    if (order.usr_uuid_driver) {
      const found = this.drivers().find((d) => d.id === order.usr_uuid_driver);
      return found ? found.name : 'Chofer asignado';
    }
    return 'Sin asignar';
  }

  public getSellerName(order: OrderInterface): string {
    if (order.seller?.usr_name) {
      return `${order.seller.usr_name} ${order.seller.usr_surname || order.seller.usr_lastname || ''}`.trim();
    }
    if (order.usr_uuid_seller) {
      const found = this.sellers().find((s) => s.id === order.usr_uuid_seller);
      if (found) return found.name;
      const member = this.rawCompanyMembers().find((m) => m.usr_uuid === order.usr_uuid_seller);
      if (member) {
        return member.usr
          ? `${member.usr.usr_name} ${member.usr.usr_surname || ''}`.trim()
          : member.usr_name || 'Vendedor';
      }
      return 'Vendedor';
    }
    return 'Sin asignar';
  }

  public formatCommissionRule(ord?: OrderInterface | null): string {
    if (!ord || !ord.ord_commissiontype || ord.ord_commissiontype === 'NONE') {
      return '—';
    }
    const rate = Number(ord.ord_commissionrate || 0);
    if (ord.ord_commissiontype === 'FIXED_PER_UNIT' && rate === 0) {
      return 'Por artículo';
    }
    if (rate <= 0) {
      return '—';
    }
    const formattedRate = rate.toLocaleString('es-AR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    });
    if (ord.ord_commissiontype === 'PERCENTAGE') {
      return `${formattedRate}%`;
    }
    if (ord.ord_commissiontype === 'FIXED_PER_UNIT') {
      return `$${formattedRate}/u`;
    }
    return '—';
  }

  public getOrderTotalUnits(order: OrderInterface): number {
    const details = order.details || (order as any).items;
    if (!details || !Array.isArray(details)) return 0;
    return details.reduce((acc: number, d: any) => acc + (Number(d.ordd_quantity) || Number(d.qty) || 0), 0);
  }

  public getProductName(prdUuid: string): string {
    const found = this.products().find((p) => p.prd_uuid === prdUuid);
    return found ? `${found.prd_name} (${found.prd_unitlabel || 'u.'})` : 'Producto';
  }

  public formatOrderDate(dateStr?: Date | string): string {
    if (!dateStr) return '-';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return String(dateStr);
    }
  }

  public getStatusBadgeClass(status: OrderStatus | string): string {
    switch (status) {
      case 'PAGADO':
        return 'badge bg-success-subtle text-success border border-success-subtle';
      case 'PENDIENTE_DE_ENTREGA':
        return 'badge bg-warning-subtle text-warning-emphasis border border-warning-subtle';
      case 'ENTREGADO_DEBE':
        return 'badge bg-info-subtle text-info-emphasis border border-info-subtle';
      case 'CUENTA_CORRIENTE':
        return 'badge bg-purple-subtle text-purple border border-purple-subtle';
      case 'CANCELADO':
        return 'badge bg-danger-subtle text-danger border border-danger-subtle';
      default:
        return 'badge bg-secondary-subtle text-secondary border border-secondary-subtle';
    }
  }

  public getStatusLabel(status: OrderStatus | string): string {
    switch (status) {
      case 'PAGADO':
        return 'Pagado';
      case 'PENDIENTE_DE_ENTREGA':
        return 'Pendiente de Entrega';
      case 'ENTREGADO_DEBE':
        return 'Entregado (Debe)';
      case 'CUENTA_CORRIENTE':
        return 'Cuenta Corriente';
      case 'CANCELADO':
        return 'Cancelado';
      default:
        return String(status);
    }
  }

  public getStatusDotClass(status: string): string {
    return 'dot-' + (status || '').toLowerCase();
  }

  public getStatusIcon(status: string): string {
    switch (status) {
      case 'PAGADO':
        return 'bi-check2';
      case 'CUENTA_CORRIENTE':
        return 'bi-journal-check';
      case 'ENTREGADO_DEBE':
        return 'bi-clock-history';
      case 'CANCELADO':
        return 'bi-x-lg';
      default:
        return 'bi-box-seam';
    }
  }
}
