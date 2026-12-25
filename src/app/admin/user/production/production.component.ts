import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CompanyContextService } from '@services/company-context';
import { MachineService } from '@services/machines';
import { ProductionOrderService } from '@services/production-orders';
import { OrderService } from '@services/orders';
import { ProductService } from '@services/products';
import { DepositsService } from '@services/deposits';
import { MachineInterface } from '@interfaces/machine';
import { ProductInterface } from '@interfaces/product';
import { ProductionOrderInterface } from '@interfaces/production-order';
import { DepositInterface } from '@interfaces/deposit';

export interface ProductionSupplyItem {
  id: string;
  name: string;
  productId: string;
  stock: number;
  minStock: number;
}

export interface ProductionBatchLog {
  id: string;
  machine: string;
  productName: string;
  qty: number;
  waste: number;
  time: string;
  date?: string;
}

@Component({
  selector: 'app-production',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './production.component.html',
  styleUrl: './production.component.scss'
})
export class ProductionComponent implements OnInit {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _machineService = inject(MachineService);
  private readonly _productionOrderService = inject(ProductionOrderService);
  private readonly _orderService = inject(OrderService);
  private readonly _productService = inject(ProductService);

  // Estados de carga
  readonly isLoading = signal<boolean>(false);
  readonly isSubmitting = signal<boolean>(false);
  readonly batchSuccessMessage = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);

  // Máquinas y Líneas de Producción
  readonly machines = signal<MachineInterface[]>([]);

  // Productos terminados fabricables
  readonly products = signal<ProductInterface[]>([]);

  // Inventario de insumos (recetas / BOM) desde la API
  readonly supplies = signal<ProductionSupplyItem[]>([]);

  // Historial de lotes del día
  readonly productionLogs = signal<ProductionBatchLog[]>([]);

  // Órdenes de producción pendientes (IN_PROGRESS)
  readonly pendingOrders = signal<ProductionOrderInterface[]>([]);
  readonly completingOrderUuid = signal<string | null>(null);

  // Formulario reactivo
  readonly selectedMachineUuid = signal<string>('');
  readonly selectedProductId = signal<string>('');
  readonly batchQty = signal<number>(100);
  readonly wasteQty = signal<number>(0);

  // Productos terminados con faltante por pedidos pendientes
  readonly shortfallProducts = computed<ProductInterface[]>(() =>
    this.products().filter((p) => (Number(p.prd_shortfall) || 0) > 0)
  );

  // Computed Signals
  readonly selectedProduct = computed<ProductInterface | undefined>(() =>
    this.products().find((p) => p.prd_uuid === this.selectedProductId()) ?? this.products()[0]
  );

  readonly selectedMachine = computed<MachineInterface | undefined>(() =>
    this.machines().find((m) => m.mch_uuid === this.selectedMachineUuid()) ?? this.machines()[0]
  );

  readonly associatedSupply = computed<ProductionSupplyItem | undefined>(() => {
    if (this.supplies().length === 0) return undefined;
    return this.supplies().find((s) => s.productId === this.selectedProductId()) ?? this.supplies()[0];
  });

  readonly totalConsumedSupplies = computed<number>(
    () => (this.batchQty() || 0) + (this.wasteQty() || 0)
  );

  readonly hasEnoughSupplies = computed<boolean>(() => {
    // Si la empresa aún no registró insumos en su catálogo, no se bloquea la producción
    if (this.supplies().length === 0) return true;
    const supply = this.associatedSupply();
    if (!supply) return true;
    return this.totalConsumedSupplies() <= supply.stock;
  });

  readonly canSubmitBatch = computed<boolean>(
    () =>
      !this.isSubmitting() &&
      (this.batchQty() || 0) > 0 &&
      !!this.selectedProductId() &&
      this.hasEnoughSupplies()
  );

  readonly totalProducedToday = computed<number>(() => {
    const todayStr = new Date().toDateString();
    return this.productionLogs()
      .filter((log) => {
        if (!log.date) return true;
        return new Date(log.date).toDateString() === todayStr;
      })
      .reduce((acc, log) => acc + log.qty, 0);
  });

  readonly totalWasteToday = computed<number>(() => {
    const todayStr = new Date().toDateString();
    return this.productionLogs()
      .filter((log) => {
        if (!log.date) return true;
        return new Date(log.date).toDateString() === todayStr;
      })
      .reduce((acc, log) => acc + log.waste, 0);
  });

  private readonly _depositsService = inject(DepositsService);

  readonly deposits = signal<DepositInterface[]>([]);
  readonly selectedDepositId = signal<string>('');

  public ngOnInit(): void {
    this.loadProductionData();
  }

  /**
   * Carga máquinas, productos terminados e historial de partes desde la API.
   */
  // Demanda de pedidos pendientes (hacia adelante) y planificación de producción
  readonly pendingDemandMap = signal<Record<string, number>>({});
  readonly productionPlan = computed(() => {
    const demandMap = this.pendingDemandMap();
    return this.products()
      .map((p) => {
        const stockActual = Number(p.prd_currentstock ?? (p as any).prd_stock ?? 0) || 0;
        const demandaPendiente = demandMap[p.prd_uuid] || 0;
        const aProducir = Math.max(0, demandaPendiente - stockActual);
        return {
          prd_uuid: p.prd_uuid,
          productName: p.prd_name,
          stockActual,
          demandaPendiente,
          aProducir
        };
      })
      .filter((row) => row.demandaPendiente > 0 || row.stockActual > 0)
      .sort((a, b) => b.aProducir - a.aProducir || b.demandaPendiente - a.demandaPendiente);
  });

  // Filtros de órdenes de producción (backend)
  readonly filterProductUuid = signal<string>('');
  readonly filterMachineUuid = signal<string>('');
  readonly filterDate = signal<string>(this._getTodayYmd());

  private _getTodayYmd(): string {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  public loadProductionData(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    this.isLoading.set(true);
    this.errorMessage.set(null);

    // 1. Cargar máquinas
    this._machineService.getMachines(cmpUuid).subscribe({
      next: (res) => {
        const list = Array.isArray(res) ? res : res?.data || [];
        this.machines.set(list);
        if (list.length > 0 && !this.selectedMachineUuid()) {
          this.selectedMachineUuid.set(list[0].mch_uuid);
        }
      },
      error: (err) => console.warn('Aviso: no se pudieron cargar máquinas', err)
    });

    // 1b. Cargar depósitos activos
    this._depositsService.getDeposits(cmpUuid, true).subscribe({
      next: (res) => {
        const list = res?.data || [];
        this.deposits.set(list);
        if (list.length > 0 && !this.selectedDepositId()) {
          const def = list.find((d) => d.dep_isdefault) || list[0];
          this.selectedDepositId.set(def.dep_uuid);
        }
      },
      error: (err) => console.warn('Aviso: no se pudieron cargar depósitos', err)
    });

    // 2. Cargar productos
    this._productService.getProducts(cmpUuid).subscribe({
      next: (res) => {
        const list: ProductInterface[] = Array.isArray(res) ? res : res?.data || [];
        const finishedGoods = list.filter((p) => p.prd_type !== 'SUPPLY' && p.prd_active !== false);
        const supplyGoods = list.filter((p) => p.prd_type === 'SUPPLY' && p.prd_active !== false);

        this.products.set(finishedGoods);

        if (finishedGoods.length > 0 && !this.selectedProductId()) {
          this.selectedProductId.set(finishedGoods[0].prd_uuid);
        }

        // Mapear materias primas reales desde la base de datos
        const mappedSupplies: ProductionSupplyItem[] = supplyGoods.map((sup) => {
          // Intentar asociar con un producto terminado por coincidencia de peso/capacidad o nombre
          const matchWeight = sup.prd_name.match(/\b(\d+(?:\.\d+)?)\s*(?:kg|kilos?|g|lt|litros?)\b/i);
          let linkedProductId = '';
          if (matchWeight) {
            const weightVal = matchWeight[1];
            const matchedProduct = finishedGoods.find((fg) => {
              const fgMatch = fg.prd_name.match(new RegExp(`\\b${weightVal}\\s*(?:kg|kilos?|g|lt|litros?)\\b`, 'i'));
              const fgWeight = fg.prd_weightorvolume !== null && fg.prd_weightorvolume !== undefined ? String(fg.prd_weightorvolume) : null;
              return !!fgMatch || fgWeight === weightVal;
            });
            if (matchedProduct) {
              linkedProductId = matchedProduct.prd_uuid;
            }
          }

          return {
            id: sup.prd_uuid,
            name: sup.prd_name,
            productId: linkedProductId,
            stock: Number(sup.prd_currentstock) || 0,
            minStock: Number(sup.prd_minstockalert) || 0
          };
        });

        this.supplies.set(mappedSupplies);
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Error al cargar productos:', err);
        this.errorMessage.set('No se pudieron recuperar los productos de la empresa.');
        this.isLoading.set(false);
      }
    });

    // 3. Cargar órdenes de producción
    this.fetchProductionOrders(cmpUuid);

    // 4. Cargar demanda de pedidos pendientes para planificación
    this._orderService.getOrders(cmpUuid, { status: 'PENDIENTE_DE_ENTREGA' }).subscribe({
      next: (res) => {
        const orders = Array.isArray(res?.data) ? res.data : [];
        const map: Record<string, number> = {};
        for (const ord of orders) {
          const details = (ord.details || []) as any[];
          for (const d of details) {
            if (!d.prd_uuid) continue;
            map[d.prd_uuid] = (map[d.prd_uuid] || 0) + (Number(d.ordd_quantity) || 0);
          }
        }
        this.pendingDemandMap.set(map);
      },
      error: () => this.pendingDemandMap.set({})
    });
  }

  public onFilterChange(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (cmpUuid) {
      this.fetchProductionOrders(cmpUuid);
    }
  }

  public fetchProductionOrders(cmpUuid: string): void {
    this._productionOrderService
      .getProductionOrders(cmpUuid, {
        prd_uuid: this.filterProductUuid() || undefined,
        mch_uuid: this.filterMachineUuid() || undefined,
        start_date: this.filterDate() || undefined,
        end_date: this.filterDate() || undefined
      })
      .subscribe({
      next: (res) => {
        const list: ProductionOrderInterface[] = Array.isArray(res) ? res : res?.data || [];
        const inProgress = list.filter((order) => order.prdord_status === 'IN_PROGRESS');
        this.pendingOrders.set(inProgress);

        const completed = list.filter((order) => order.prdord_status !== 'IN_PROGRESS');
        const mappedLogs: ProductionBatchLog[] = completed.map((order) => {
          const rawDate = order.prdord_productiondate || order.prdord_createdat;
          const orderDate = rawDate ? new Date(rawDate) : new Date();
          const time = `${String(orderDate.getHours()).padStart(2, '0')}:${String(orderDate.getMinutes()).padStart(2, '0')}`;
          const machine = this.machines().find((m) => m.mch_uuid === order.mch_uuid)?.mch_name || 'Línea de Envasado';
          const product = this.products().find((p) => p.prd_uuid === order.prd_uuid)?.prd_name || 'Bolsa de Hielo';

          return {
            id: order.prdord_uuid,
            machine,
            productName: product,
            qty: Number(order.prdord_producedqty) || 0,
            waste: Number(order.prdord_wasteqty) || 0,
            time,
            date: orderDate.toISOString()
          };
        });
        this.productionLogs.set(mappedLogs);
      },
      error: (err) => console.warn('Aviso: no se pudieron cargar órdenes previas', err)
    });
  }

  public getProductName(prdUuid: string): string {
    return this.products().find((p) => p.prd_uuid === prdUuid)?.prd_name || 'Producto';
  }

  public startCompletingOrder(order: ProductionOrderInterface): void {
    this.completingOrderUuid.set(order.prdord_uuid);
    this.selectedProductId.set(order.prd_uuid);
    this.batchQty.set(Math.max(1, Number(order.prdord_producedqty) || 1));
    this.wasteQty.set(0);
    this.errorMessage.set(null);
    this.batchSuccessMessage.set(null);
  }

  public cancelCompletingOrder(): void {
    this.completingOrderUuid.set(null);
  }

  public prefillShortfallBatch(product: ProductInterface): void {
    this.completingOrderUuid.set(null);
    this.selectedProductId.set(product.prd_uuid);
    this.batchQty.set(Math.max(1, Number(product.prd_shortfall) || 1));
    this.wasteQty.set(0);
    this.errorMessage.set(null);
    this.batchSuccessMessage.set(null);
  }

  /**
   * Asienta una orden de producción completada en la API y actualiza el stock.
   */
  public submitProductionOrder(): void {
    if (!this.canSubmitBatch()) return;

    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    const prd = this.selectedProduct();
    if (!prd) return;

    const qty = this.batchQty();
    const waste = this.wasteQty() || 0;
    const mchUuid = this.selectedMachineUuid() || undefined;
    const machineName = this.selectedMachine()?.mch_name || 'Línea General';
    const consumed = this.totalConsumedSupplies();
    const completingId = this.completingOrderUuid();

    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    const request$ = completingId
      ? this._productionOrderService.updateProductionOrder(cmpUuid, completingId, {
          mch_uuid: mchUuid ?? null,
          dep_uuid: this.selectedDepositId() || null,
          prdord_producedqty: qty,
          prdord_wasteqty: waste,
          prdord_status: 'COMPLETED',
          prdord_notes: `Lote completado en ${machineName}`
        })
      : this._productionOrderService.saveProductionOrder({
          cmp_uuid: cmpUuid,
          mch_uuid: mchUuid,
          dep_uuid: this.selectedDepositId() || null,
          prd_uuid: prd.prd_uuid,
          prdord_producedqty: qty,
          prdord_wasteqty: waste,
          prdord_status: 'COMPLETED',
          prdord_notes: `Lote producido en ${machineName}`
        });

    request$.subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        this.completingOrderUuid.set(null);

        if (completingId) {
          this.pendingOrders.update((list) => list.filter((o) => o.prdord_uuid !== completingId));
        }

        // 1. Sumar a stock local y recargar productos
        this.products.update((list) =>
          list.map((p) => {
            if (p.prd_uuid !== prd.prd_uuid) return p;
            const newStock = (Number(p.prd_currentstock) || 0) + qty;
            const reserved = Number(p.prd_reservedstock) || 0;
            return {
              ...p,
              prd_currentstock: newStock,
              prd_availablestock: Math.max(0, newStock - reserved),
              prd_shortfall: Math.max(0, reserved - newStock)
            };
          })
        );

        // 2. Descontar insumos utilizados si hay coincidencia
        const supplyToDeduct = this.associatedSupply();
        if (supplyToDeduct) {
          this.supplies.update((list) =>
            list.map((s) =>
              s.id === supplyToDeduct.id
                ? { ...s, stock: Math.max(0, s.stock - consumed) }
                : s
            )
          );
        }

        // 3. Registrar en historial de producción
        const now = new Date();
        const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const newLog: ProductionBatchLog = {
          id: (res?.data as any)?.prdord_uuid || completingId || 'lot-' + Date.now(),
          machine: machineName,
          productName: prd.prd_name,
          qty,
          waste,
          time,
          date: now.toISOString()
        };
        this.productionLogs.update((list) => [newLog, ...list]);

        // 4. Feedback al operario
        this.batchSuccessMessage.set(
          completingId
            ? `¡Orden de producción completada (${qty} u. de ${prd.prd_name}) y sumada al stock!`
            : `¡Lote de ${qty} u. (${prd.prd_name}) registrado y sumado al stock! Insumos descontados: ${consumed} u.`
        );
        this.batchQty.set(100);
        this.wasteQty.set(0);
      },
      error: (err) => {
        this.isSubmitting.set(false);
        console.error('Error al asentar parte de producción:', err);
        this.errorMessage.set(
          err.error?.error ||
            err.error?.message ||
            'Ocurrió un error al registrar el lote de producción en la API.'
        );
      }
    });
  }
}
