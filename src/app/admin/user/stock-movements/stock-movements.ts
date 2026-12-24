import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CompanyContextService } from '@services/company-context';
import { StockMovementsService, StockMovementFilters } from '@services/stock-movements';
import { ProductService } from '@services/products';
import { DepositsService } from '@services/deposits';
import { StockMovementInterface, StockMovementType } from '@interfaces/stock-movement';
import { ProductInterface } from '@interfaces/product';
import { DepositInterface } from '@interfaces/deposit';

@Component({
  selector: 'app-stock-movements',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './stock-movements.html',
  styleUrl: './stock-movements.scss'
})
export class StockMovements implements OnInit {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _stockMovementsService = inject(StockMovementsService);
  private readonly _productService = inject(ProductService);
  private readonly _depositsService = inject(DepositsService);

  readonly deposits = signal<DepositInterface[]>([]);
  readonly formDepositUuid = signal<string>('');

  // Active company & permissions
  readonly activeCompany = this._companyContext.activeCompany;
  readonly isOwner = this._companyContext.isOwner;

  // Estados reactivos
  readonly isLoading = signal<boolean>(false);
  readonly isSaving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  // Datos
  readonly movements = signal<StockMovementInterface[]>([]);
  readonly products = signal<ProductInterface[]>([]);

  // Filtros
  readonly selectedProductUuid = signal<string>('');
  readonly selectedType = signal<string>('');
  readonly selectedDepositUuid = signal<string>('');
  readonly filterStartDate = signal<string>(this._getOffsetDateYmd(-30));
  readonly filterEndDate = signal<string>(this._getOffsetDateYmd(0));

  private _getOffsetDateYmd(daysOffset: number): string {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  readonly searchQuery = signal<string>('');

  // Modal de Ajuste Manual
  readonly isAdjustmentModalOpen = signal<boolean>(false);
  readonly adjProductUuid = signal<string>('');
  readonly adjType = signal<StockMovementType>('MANUAL_IN');
  readonly adjQuantity = signal<number>(10);
  readonly adjNotes = signal<string>('');

  // Delete confirmation modal state
  readonly movementToDelete = signal<StockMovementInterface | null>(null);
  readonly deleteReason = signal<string>('');
  readonly isDeletingMovement = signal<boolean>(false);
  readonly deleteError = signal<string | null>(null);
  readonly deleteSuccess = signal<string | null>(null);

  // Modal de Transferencia entre Depósitos
  readonly isTransferModalOpen = signal<boolean>(false);
  readonly transferProductUuid = signal<string>('');
  readonly transferFromDepositUuid = signal<string>('');
  readonly transferToDepositUuid = signal<string>('');
  readonly transferQuantity = signal<number | null>(null);
  readonly transferNotes = signal<string>('');
  readonly sourceDepositStockMap = signal<Record<string, number>>({});
  readonly transferError = signal<string | null>(null);
  readonly isTransferring = signal<boolean>(false);

  readonly transferDestinationDeposits = computed<DepositInterface[]>(() => {
    const fromUuid = this.transferFromDepositUuid();
    return this.deposits().filter((d) => d.dep_uuid !== fromUuid);
  });

  readonly transferAvailableStock = computed<number>(() => {
    const prdUuid = this.transferProductUuid();
    if (!prdUuid) return 0;
    return this.sourceDepositStockMap()[prdUuid] ?? 0;
  });

  // Movimientos filtrados
  readonly filteredMovements = computed<StockMovementInterface[]>(() => {
    const list = this.movements();
    const prdUuid = this.selectedProductUuid();
    const type = this.selectedType();
    const depUuid = this.selectedDepositUuid();
    const query = this.searchQuery().trim().toLowerCase();
    const start = this.filterStartDate();
    const end = this.filterEndDate();

    return list.filter((m) => {
      // Filtro por producto
      if (prdUuid && m.prd_uuid !== prdUuid) return false;

      // Filtro por tipo
      if (type && m.stkm_type !== type) return false;

      // Filtro por depósito
      if (depUuid && m.dep_uuid !== depUuid) return false;

      // Filtro por fechas
      if (start || end) {
        const mDate = new Date(m.stkm_createdat || '').getTime();
        if (start && mDate < new Date(start).getTime()) return false;
        if (end) {
          const endDateObj = new Date(end);
          endDateObj.setHours(23, 59, 59, 999);
          if (mDate > endDateObj.getTime()) return false;
        }
      }

      // Filtro de búsqueda libre
      if (query) {
        const prd = this.products().find((p) => p.prd_uuid === m.prd_uuid);
        const prdName = prd?.prd_name?.toLowerCase() || '';
        const notes = (m.stkm_notes || '').toLowerCase();
        const ref = (m.stkm_referenceuuid || '').toLowerCase();
        const matchesQuery = prdName.includes(query) || notes.includes(query) || ref.includes(query);
        if (!matchesQuery) return false;
      }

      return true;
    });
  });

  // KPIs Resumen
  readonly kpiTotalInputs = computed<number>(() => {
    return this.filteredMovements()
      .filter((m) => m.stkm_quantity > 0)
      .reduce((acc, m) => acc + Number(m.stkm_quantity), 0);
  });

  readonly kpiTotalOutputs = computed<number>(() => {
    return this.filteredMovements()
      .filter((m) => m.stkm_quantity < 0 && m.stkm_type !== 'WASTE')
      .reduce((acc, m) => acc + Math.abs(Number(m.stkm_quantity)), 0);
  });

  readonly kpiTotalWaste = computed<number>(() => {
    return this.filteredMovements()
      .filter((m) => m.stkm_type === 'WASTE')
      .reduce((acc, m) => acc + Math.abs(Number(m.stkm_quantity)), 0);
  });

  public ngOnInit(): void {
    this.loadData();
    const cmp = this.activeCompany();
    if (cmp?.cmp_uuid) {
      this._depositsService.getDeposits(cmp.cmp_uuid, true).subscribe({
        next: (res) => {
          const list = res?.data || [];
          this.deposits.set(list);
          if (list.length > 0 && !this.formDepositUuid()) {
            const def = list.find((d) => d.dep_isdefault) || list[0];
            this.formDepositUuid.set(def.dep_uuid);
          }
        },
        error: () => this.deposits.set([])
      });
    }
  }

  public getDepositName(depUuid?: string | null): string {
    if (!depUuid) return '';
    return this.deposits().find((d) => d.dep_uuid === depUuid)?.dep_name || '';
  }

  public loadData(): void {
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid) return;

    this.isLoading.set(true);
    this.errorMessage.set(null);

    // 1. Cargar catálogo de productos para enriquecer nombres
    this._productService.getProducts(cmp.cmp_uuid).subscribe({
      next: (res) => {
        const list = Array.isArray(res) ? res : res?.data || [];
        this.products.set(list);
        if (list.length > 0 && !this.adjProductUuid()) {
          this.adjProductUuid.set(list[0].prd_uuid);
        }
      },
      error: (err) => console.warn('Aviso: no se pudieron cargar productos:', err)
    });

    // 2. Cargar historial del Kardex
    this.fetchMovements(cmp.cmp_uuid);
  }

  public fetchMovements(cmpUuid: string): void {
    const filters: StockMovementFilters = {};
    if (this.selectedProductUuid()) filters.prd_uuid = this.selectedProductUuid();
    if (this.selectedDepositUuid()) filters.dep_uuid = this.selectedDepositUuid();
    if (this.selectedType()) filters.type = this.selectedType();
    if (this.filterStartDate()) filters.start_date = this.filterStartDate();
    if (this.filterEndDate()) filters.end_date = this.filterEndDate();

    this._stockMovementsService.getStockMovements(cmpUuid, filters).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        const list = Array.isArray(res) ? res : (res as any)?.data || [];
        // Ordenar por fecha descendente (más recientes primero)
        list.sort((a: any, b: any) => {
          const dateA = new Date(a.stkm_createdat || 0).getTime();
          const dateB = new Date(b.stkm_createdat || 0).getTime();
          return dateB - dateA;
        });
        this.movements.set(list);
      },
      error: (err) => {
        this.isLoading.set(false);
        console.error('Error al cargar movimientos de stock:', err);
        this.errorMessage.set(err.error?.message || 'No se pudieron recuperar los movimientos de stock.');
      }
    });
  }

  public onFilterChange(): void {
    const cmp = this.activeCompany();
    if (cmp?.cmp_uuid) {
      this.fetchMovements(cmp.cmp_uuid);
    }
  }

  public resetFilters(): void {
    this.selectedProductUuid.set('');
    this.selectedType.set('');
    this.filterStartDate.set('');
    this.filterEndDate.set('');
    this.searchQuery.set('');
    this.onFilterChange();
  }

  public openAdjustmentModal(): void {
    this.isAdjustmentModalOpen.set(true);
    this.adjQuantity.set(10);
    this.adjNotes.set('');
    this.adjType.set('MANUAL_IN');
    if (!this.adjProductUuid() && this.products().length > 0) {
      this.adjProductUuid.set(this.products()[0].prd_uuid);
    }
  }

  public closeAdjustmentModal(): void {
    this.isAdjustmentModalOpen.set(false);
    this.errorMessage.set(null);
  }

  public openTransferModal(): void {
    const list = this.deposits();
    if (list.length < 2) return;

    const defaultDep = list.find((d) => d.dep_isdefault) || list[0];
    const destDep = list.find((d) => d.dep_uuid !== defaultDep.dep_uuid) || list[1];

    this.transferFromDepositUuid.set(defaultDep.dep_uuid);
    this.transferToDepositUuid.set(destDep.dep_uuid);
    if (!this.transferProductUuid() && this.products().length > 0) {
      this.transferProductUuid.set(this.products()[0].prd_uuid);
    }
    this.transferQuantity.set(null);
    this.transferNotes.set('');
    this.transferError.set(null);
    this.isTransferModalOpen.set(true);
    this.loadSourceDepositStock(defaultDep.dep_uuid);
  }

  public closeTransferModal(): void {
    if (this.isTransferring()) return;
    this.isTransferModalOpen.set(false);
    this.transferError.set(null);
  }

  public onTransferFromDepositChange(depUuid: string): void {
    this.transferFromDepositUuid.set(depUuid);
    if (this.transferToDepositUuid() === depUuid) {
      const nextDest = this.deposits().find((d) => d.dep_uuid !== depUuid);
      this.transferToDepositUuid.set(nextDest ? nextDest.dep_uuid : '');
    }
    this.loadSourceDepositStock(depUuid);
  }

  private loadSourceDepositStock(depUuid: string): void {
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid || !depUuid) {
      this.sourceDepositStockMap.set({});
      return;
    }

    this._depositsService.getDepositStock(cmp.cmp_uuid, depUuid).subscribe({
      next: (res) => {
        const map: Record<string, number> = {};
        for (const item of res?.data || []) {
          map[item.prd_uuid] = Number(item.depprd_stock) || 0;
        }
        this.sourceDepositStockMap.set(map);
      },
      error: () => this.sourceDepositStockMap.set({})
    });
  }

  public submitTransfer(): void {
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid) return;

    const prdUuid = this.transferProductUuid();
    const fromDepUuid = this.transferFromDepositUuid();
    const toDepUuid = this.transferToDepositUuid();
    const qty = Number(this.transferQuantity());
    const notes = this.transferNotes().trim();

    if (!prdUuid) {
      this.transferError.set('Debe seleccionar un producto.');
      return;
    }
    if (!fromDepUuid || !toDepUuid || fromDepUuid === toDepUuid) {
      this.transferError.set('Debe seleccionar depósitos de origen y destino distintos.');
      return;
    }
    if (isNaN(qty) || qty <= 0) {
      this.transferError.set('La cantidad a transferir debe ser mayor a cero.');
      return;
    }

    this.isTransferring.set(true);
    this.transferError.set(null);

    this._stockMovementsService
      .transferBetweenDeposits({
        cmp_uuid: cmp.cmp_uuid,
        from_dep_uuid: fromDepUuid,
        to_dep_uuid: toDepUuid,
        prd_uuid: prdUuid,
        quantity: qty,
        notes: notes || null
      })
      .subscribe({
        next: (res) => {
          this.isTransferring.set(false);
          this.isTransferModalOpen.set(false);
          const prd = this.products().find((p) => p.prd_uuid === prdUuid);
          const name = prd?.prd_name || 'Producto';
          this.successMessage.set(
            res?.message || `¡Transferencia de ${name} registrada con éxito!`
          );
          this.loadData();
          setTimeout(() => this.successMessage.set(null), 5000);
        },
        error: (err) => {
          this.isTransferring.set(false);
          this.transferError.set(
            err.error?.message || err.error?.error || 'No se pudo completar la transferencia entre depósitos.'
          );
        }
      });
  }

  public submitAdjustment(): void {
    const cmp = this.activeCompany();
    if (!cmp?.cmp_uuid) return;

    const prdUuid = this.adjProductUuid();
    const type = this.adjType();
    const rawQty = Number(this.adjQuantity());
    const notes = this.adjNotes().trim();

    if (!prdUuid) {
      this.errorMessage.set('Debe seleccionar un producto.');
      return;
    }

    if (isNaN(rawQty) || rawQty <= 0) {
      this.errorMessage.set('La cantidad debe ser mayor a cero.');
      return;
    }

    // Determinar signo según el tipo de movimiento
    let finalQty = rawQty;
    if (type === 'WASTE' || type === 'BOM_CONSUMPTION' || type === 'ORDER_OUT') {
      finalQty = -rawQty;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);

    const payload: Partial<StockMovementInterface> = {
      cmp_uuid: cmp.cmp_uuid,
      prd_uuid: prdUuid,
      dep_uuid: this.formDepositUuid() || null,
      stkm_type: type,
      stkm_quantity: finalQty,
      stkm_notes: notes || `Ajuste manual de stock (${type})`
    };

    this._stockMovementsService.saveStockMovement(payload).subscribe({
      next: (res) => {
        this.isSaving.set(false);
        this.closeAdjustmentModal();
        const prd = this.products().find((p) => p.prd_uuid === prdUuid);
        const name = prd?.prd_name || 'Producto';
        this.successMessage.set(`¡Movimiento registrado con éxito! Balance de ${name} actualizado.`);

        // Recargar Kardex y catálogo para reflejar nuevo stock
        this.loadData();

        setTimeout(() => this.successMessage.set(null), 5000);
      },
      error: (err) => {
        this.isSaving.set(false);
        console.error('Error al guardar movimiento manual:', err);
        this.errorMessage.set(err.error?.message || err.error?.error || 'No se pudo asentar el ajuste de stock.');
      }
    });
  }

  public openDeleteModal(movement: StockMovementInterface): void {
    if (!this.isOwner()) return;
    this.movementToDelete.set(movement);
    this.deleteReason.set('');
    this.deleteError.set(null);
  }

  public closeDeleteModal(): void {
    if (this.isDeletingMovement()) return;
    this.movementToDelete.set(null);
    this.deleteReason.set('');
    this.deleteError.set(null);
  }

  public confirmDeleteMovement(): void {
    const cmp = this.activeCompany();
    const mov = this.movementToDelete();
    const reason = this.deleteReason().trim();

    if (!this.isOwner() || !cmp?.cmp_uuid || !mov?.stkm_uuid) return;

    if (reason.length < 3) {
      this.deleteError.set('Debe ingresar un motivo de eliminación de al menos 3 caracteres.');
      return;
    }

    this.isDeletingMovement.set(true);
    this.deleteError.set(null);

    this._stockMovementsService
      .deleteStockMovement(cmp.cmp_uuid, mov.stkm_uuid, reason)
      .subscribe({
        next: (res) => {
          this.isDeletingMovement.set(false);
          const prdName = this.getProductName(mov.prd_uuid);
          this.movementToDelete.set(null);
          this.deleteReason.set('');
          this.deleteSuccess.set(
            res?.message || `Movimiento de ${prdName} eliminado y stock revertido correctamente.`
          );
          this.loadData();
          setTimeout(() => this.deleteSuccess.set(null), 5000);
        },
        error: (err) => {
          this.isDeletingMovement.set(false);
          this.deleteError.set(
            err.error?.message || err.error?.error || 'No se pudo eliminar el movimiento de stock.'
          );
        }
      });
  }

  public getProductName(prdUuid: string): string {
    const found = this.products().find((p) => p.prd_uuid === prdUuid);
    return found ? `${found.prd_name} (${found.prd_unitlabel || 'u.'})` : 'Producto / Insumo';
  }

  public isSupplyProduct(prdUuid: string): boolean {
    const found = this.products().find((p) => p.prd_uuid === prdUuid);
    return found?.prd_type === 'SUPPLY';
  }

  public getTypeBadgeClass(type: string | StockMovementType): string {
    switch (type) {
      case 'PRODUCTION_IN':
        return 'badge bg-success-subtle text-success border border-success-subtle';
      case 'BOM_CONSUMPTION':
        return 'badge bg-warning-subtle text-warning-emphasis border border-warning-subtle';
      case 'WASTE':
        return 'badge bg-danger-subtle text-danger border border-danger-subtle';
      case 'ORDER_OUT':
        return 'badge bg-primary-subtle text-primary border border-primary-subtle';
      case 'ORDER_CANCEL_IN':
        return 'badge bg-secondary-subtle text-secondary border border-secondary-subtle';
      case 'MANUAL_IN':
        return 'badge bg-info-subtle text-info-emphasis border border-info-subtle';
      case 'TRANSFER_OUT':
        return 'badge bg-warning-subtle text-warning-emphasis border border-warning-subtle';
      case 'TRANSFER_IN':
        return 'badge bg-success-subtle text-success border border-success-subtle';
      case 'ADJUSTMENT':
      default:
        return 'badge bg-purple-subtle text-purple border border-purple-subtle';
    }
  }

  public getTypeLabel(type: string | StockMovementType): string {
    switch (type) {
      case 'PRODUCTION_IN':
        return 'Producción (+)';
      case 'BOM_CONSUMPTION':
        return 'Consumo Receta (-)';
      case 'WASTE':
        return 'Merma (-)';
      case 'ORDER_OUT':
        return 'Venta / Salida (-)';
      case 'ORDER_CANCEL_IN':
        return 'Reingreso Cancelación (+)';
      case 'MANUAL_IN':
        return 'Ingreso Manual (+)';
      case 'TRANSFER_OUT':
        return 'Transferencia (Salida)';
      case 'TRANSFER_IN':
        return 'Transferencia (Ingreso)';
      case 'ADJUSTMENT':
        return 'Ajuste de Auditoría';
      default:
        return String(type);
    }
  }

  public formatMovementDate(dateStr?: Date | string): string {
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
}
