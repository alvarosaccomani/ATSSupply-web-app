import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { CompanyContextService } from '@services/company-context';
import { OrderService, formatOrderNumber, extractScheduledDateYmd, formatYmdToDisplay } from '@services/orders';
import { OrderInterface } from '@interfaces/order';

export interface CurrentAccountMovement {
  ord_uuid: string;
  orderNumber: string;
  dateDisplay: string;
  daysOverdue: number;
  status: string;
  itemsSummary: string;
  total: number;
}

export interface CustomerCurrentAccount {
  cus_uuid: string;
  customerName: string;
  customerPhone: string;
  totalDebt: number;
  maxDaysOverdue: number;
  movements: CurrentAccountMovement[];
}

@Component({
  selector: 'app-current-accounts',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './current-accounts.html',
  styleUrl: './current-accounts.scss'
})
export class CurrentAccounts {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _orderService = inject(OrderService);

  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly searchTerm = signal<string>('');
  readonly expandedCustomerId = signal<string | null>(null);
  readonly accounts = signal<CustomerCurrentAccount[]>([]);

  readonly filteredAccounts = computed<CustomerCurrentAccount[]>(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const list = this.accounts();
    if (!term) return list;
    return list.filter(
      (acc) =>
        acc.customerName.toLowerCase().includes(term) ||
        acc.customerPhone.toLowerCase().includes(term)
    );
  });

  readonly totalGlobalDebt = computed<number>(() =>
    this.filteredAccounts().reduce((sum, acc) => sum + acc.totalDebt, 0)
  );

  readonly agingSummary = computed(() => {
    let d0_7 = 0;
    let d8_15 = 0;
    let d16_30 = 0;
    let d30plus = 0;
    for (const acc of this.filteredAccounts()) {
      for (const m of acc.movements) {
        if (m.daysOverdue <= 7) d0_7 += m.total;
        else if (m.daysOverdue <= 15) d8_15 += m.total;
        else if (m.daysOverdue <= 30) d16_30 += m.total;
        else d30plus += m.total;
      }
    }
    return { d0_7, d8_15, d16_30, d30plus };
  });

  constructor() {
    effect(() => {
      const company = this._companyContext.activeCompany();
      if (company?.cmp_uuid) {
        untracked(() => this.loadCurrentAccounts(company.cmp_uuid));
      } else {
        this.accounts.set([]);
      }
    });
  }

  public loadCurrentAccounts(cmp_uuid: string): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    forkJoin({
      ctaCte: this._orderService
        .getOrders(cmp_uuid, { status: 'CUENTA_CORRIENTE' })
        .pipe(catchError(() => of(null))),
      debe: this._orderService
        .getOrders(cmp_uuid, { status: 'ENTREGADO_DEBE' })
        .pipe(catchError(() => of(null)))
    }).subscribe({
      next: ({ ctaCte, debe }) => {
        this.isLoading.set(false);
        const allOrders: OrderInterface[] = [
          ...(Array.isArray(ctaCte?.data) ? ctaCte.data : []),
          ...(Array.isArray(debe?.data) ? debe.data : [])
        ];

        const grouped = new Map<string, CustomerCurrentAccount>();

        for (const ord of allOrders) {
          const total = Number(ord.ord_totalamount) || 0;
          if (total <= 0) continue;

          const cusUuid = ord.cus_uuid || 'sin-cliente';
          const customerName = ord.customer?.cus_name || 'Cliente sin nombre';
          const customerPhone = ord.customer?.cus_phone || '';

          const rawDetails = (ord.details || []) as any[];
          const itemsSummary =
            rawDetails.length > 0
              ? rawDetails.map((d: any) => `${d.ordd_quantity}x ${d.product?.prd_name || 'Producto'}`).join(', ')
              : 'Sin detalle';

          const dateYmd =
            (ord.ord_deliverydate || '').toString().slice(0, 10) ||
            extractScheduledDateYmd(ord) ||
            (ord.ord_orderdate || '').toString().slice(0, 10);
          const daysOverdue = this._computeDaysOverdue(dateYmd);

          const movement: CurrentAccountMovement = {
            ord_uuid: ord.ord_uuid,
            orderNumber: formatOrderNumber(ord),
            dateDisplay: dateYmd ? formatYmdToDisplay(dateYmd) : '-',
            daysOverdue,
            status: ord.ord_status === 'CUENTA_CORRIENTE' ? 'Cuenta Corriente' : 'Entregado Debe',
            itemsSummary,
            total
          };

          const existing = grouped.get(cusUuid);
          if (existing) {
            existing.totalDebt += total;
            existing.maxDaysOverdue = Math.max(existing.maxDaysOverdue, daysOverdue);
            existing.movements.push(movement);
          } else {
            grouped.set(cusUuid, {
              cus_uuid: cusUuid,
              customerName,
              customerPhone,
              totalDebt: total,
              maxDaysOverdue: daysOverdue,
              movements: [movement]
            });
          }
        }

        const result = Array.from(grouped.values())
          .filter((acc) => acc.totalDebt > 0)
          .sort((a, b) => b.totalDebt - a.totalDebt);

        this.accounts.set(result);
      },
      error: () => {
        this.isLoading.set(false);
        this.errorMessage.set('No se pudieron cargar las cuentas corrientes.');
      }
    });
  }

  public toggleCustomer(cusUuid: string): void {
    this.expandedCustomerId.set(this.expandedCustomerId() === cusUuid ? null : cusUuid);
  }

  public onSearchChange(value: string): void {
    this.searchTerm.set(value);
  }

  private _computeDaysOverdue(dateYmd: string): number {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) return 0;
    const [y, m, d] = dateYmd.split('-').map(Number);
    const refUtc = Date.UTC(y, m - 1, d);
    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.max(0, Math.floor((todayUtc - refUtc) / 86400000));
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
