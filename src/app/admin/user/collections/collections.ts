import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CompanyContextService } from '@services/company-context';
import {
  OrderFilters,
  OrderPeriod,
  OrderService,
  formatOrderNumber,
  formatYmdToDisplay,
  getLocalDateYmd
} from '@services/orders';
import { OrderInterface } from '@interfaces/order';

export interface CollectionOrderItem {
  ord_uuid: string;
  orderNumber: string;
  orderDateDisplay: string;
  deliveryDateDisplay: string;
  customerName: string;
  customerAddress: string;
  paymentMethod: string;
  cashAmount: number;
  transferAmount: number;
  total: number;
}

export interface CollectionDayGroup {
  dateYmd: string;
  dateDisplay: string;
  totalAmount: number;
  cashAmount: number;
  transferAmount: number;
  orders: CollectionOrderItem[];
}

@Component({
  selector: 'app-collections',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './collections.html',
  styleUrl: './collections.scss'
})
export class Collections {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _orderService = inject(OrderService);
  private readonly _route = inject(ActivatedRoute);

  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly selectedPeriod = signal<OrderPeriod | 'range'>('day');
  readonly customStartDate = signal<string>(getLocalDateYmd());
  readonly customEndDate = signal<string>(getLocalDateYmd());
  readonly expandedDate = signal<string | null>(null);
  readonly dayGroups = signal<CollectionDayGroup[]>([]);

  readonly totalCollected = computed<number>(() =>
    this.dayGroups().reduce((sum, g) => sum + g.totalAmount, 0)
  );
  readonly totalCash = computed<number>(() =>
    this.dayGroups().reduce((sum, g) => sum + g.cashAmount, 0)
  );
  readonly totalTransfer = computed<number>(() =>
    this.dayGroups().reduce((sum, g) => sum + g.transferAmount, 0)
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

    effect(() => {
      const company = this._companyContext.activeCompany();
      if (company?.cmp_uuid) {
        untracked(() => this.loadCollections(company.cmp_uuid));
      } else {
        this.dayGroups.set([]);
      }
    });
  }

  public loadCollections(cmp_uuid: string): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    const period = this.selectedPeriod();
    const filters: OrderFilters = {
      status: 'PAGADO',
      dateField: 'delivery',
      ...(period === 'range'
        ? {
            startDate: this.customStartDate() || undefined,
            endDate: this.customEndDate() || undefined
          }
        : { period })
    };

    this._orderService.getOrders(cmp_uuid, filters).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        const list: OrderInterface[] = Array.isArray(res?.data) ? res.data : [];
        const grouped = new Map<string, CollectionDayGroup>();

        for (const ord of list) {
          const total = Number(ord.ord_totalamount) || 0;
          if (total <= 0) continue;

          const rawDelivery = (ord.ord_deliverydate || ord.ord_orderdate || '').toString();
          const dateYmd = rawDelivery.slice(0, 10) || 'sin-fecha';
          const dateDisplay = dateYmd !== 'sin-fecha' ? formatYmdToDisplay(dateYmd) : 'Sin fecha';

          const cash = Number(ord.ord_cashamount) || 0;
          const transfer = Number(ord.ord_transferamount) || 0;
          const effectiveCash =
            cash > 0 ? cash : ord.ord_paymentmethod === 'EFECTIVO' || !ord.ord_paymentmethod ? total : 0;
          const effectiveTransfer =
            transfer > 0 ? transfer : ord.ord_paymentmethod === 'TRANSFERENCIA' ? total : 0;

          const rawOrderDate = (ord.ord_orderdate || '').toString().slice(0, 10);
          const rawDeliveryDate = (ord.ord_deliverydate || '').toString().slice(0, 10);

          const item: CollectionOrderItem = {
            ord_uuid: ord.ord_uuid,
            orderNumber: formatOrderNumber(ord),
            orderDateDisplay: rawOrderDate ? formatYmdToDisplay(rawOrderDate) : '-',
            deliveryDateDisplay: rawDeliveryDate ? formatYmdToDisplay(rawDeliveryDate) : '-',
            customerName: ord.customer?.cus_name || 'Cliente sin nombre',
            customerAddress: ord.customer?.cus_address || '',
            paymentMethod: ord.ord_paymentmethod || 'EFECTIVO',
            cashAmount: effectiveCash,
            transferAmount: effectiveTransfer,
            total
          };

          const existing = grouped.get(dateYmd);
          if (existing) {
            existing.totalAmount += total;
            existing.cashAmount += effectiveCash;
            existing.transferAmount += effectiveTransfer;
            existing.orders.push(item);
          } else {
            grouped.set(dateYmd, {
              dateYmd,
              dateDisplay,
              totalAmount: total,
              cashAmount: effectiveCash,
              transferAmount: effectiveTransfer,
              orders: [item]
            });
          }
        }

        const result = Array.from(grouped.values()).sort((a, b) =>
          b.dateYmd.localeCompare(a.dateYmd)
        );
        this.dayGroups.set(result);
        if (result.length > 0 && !this.expandedDate()) {
          this.expandedDate.set(result[0].dateYmd);
        }
      },
      error: () => {
        this.isLoading.set(false);
        this.errorMessage.set('No se pudieron cargar los cobros.');
      }
    });
  }

  public onPeriodChange(period: OrderPeriod | 'range'): void {
    this.selectedPeriod.set(period);
    if (period !== 'range') {
      const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
      if (cmpUuid) this.loadCollections(cmpUuid);
    }
  }

  public applyCustomDateRange(): void {
    if (this.selectedPeriod() === 'range') {
      const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
      if (cmpUuid) this.loadCollections(cmpUuid);
    }
  }

  public toggleDate(dateYmd: string): void {
    this.expandedDate.set(this.expandedDate() === dateYmd ? null : dateYmd);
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
}
