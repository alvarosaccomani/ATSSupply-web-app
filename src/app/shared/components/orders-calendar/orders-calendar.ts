import { Component, computed, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { OrderInterface } from '@interfaces/order';
import {
  OrderStockDeficitInfo,
  extractScheduledDateYmd,
  formatOrderNumber,
  formatYmdToDisplay,
  getLocalDateYmd
} from '@services/orders';

export interface CalendarDayCell {
  ymd: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
  orders: OrderInterface[];
  pendingCount: number;
  deliveredCount: number;
  totalUnits: number;
  totalAmount: number;
}

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre'
];

@Component({
  selector: 'app-orders-calendar',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './orders-calendar.html',
  styleUrl: './orders-calendar.scss'
})
export class OrdersCalendar {
  readonly orders = input<OrderInterface[]>([]);
  readonly deficitMap = input<Record<string, OrderStockDeficitInfo>>({});
  readonly orderSelect = output<OrderInterface>();

  readonly weekDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  private readonly _todayYmd = getLocalDateYmd();
  private readonly _now = new Date();

  readonly currentYear = signal<number>(this._now.getFullYear());
  readonly currentMonth = signal<number>(this._now.getMonth()); // 0..11
  readonly selectedDateYmd = signal<string>(this._todayYmd);

  readonly monthLabel = computed<string>(
    () => `${MONTH_NAMES_ES[this.currentMonth()]} ${this.currentYear()}`
  );

  // Mapa de pedidos agrupados por fecha programada (YYYY-MM-DD), excluyendo cancelados del resumen operativo o mostrándolos diferenciados
  readonly ordersByDate = computed<Map<string, OrderInterface[]>>(() => {
    const map = new Map<string, OrderInterface[]>();
    for (const ord of this.orders()) {
      const ymd = extractScheduledDateYmd(ord);
      const bucket = map.get(ymd) ?? [];
      bucket.push(ord);
      map.set(ymd, bucket);
    }
    return map;
  });

  // Próximo día futuro con pedidos programados pendientes (atajo útil para navegar rápido)
  readonly nextUpcomingDateYmd = computed<string | null>(() => {
    const upcomingDates = Array.from(this.ordersByDate().entries())
      .filter(([ymd, list]) => ymd > this._todayYmd && list.some((o) => o.ord_status !== 'CANCELADO'))
      .map(([ymd]) => ymd)
      .sort();
    return upcomingDates.length > 0 ? upcomingDates[0] : null;
  });

  // Grilla mensual de 35 o 42 celdas (Lunes a Domingo)
  readonly calendarCells = computed<CalendarDayCell[]>(() => {
    const year = this.currentYear();
    const month = this.currentMonth();
    const byDate = this.ordersByDate();

    const firstOfMonth = new Date(year, month, 1);
    // Convertir domingo (0) a 6, lunes (1) a 0
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = startOffset + daysInMonth > 35 ? 42 : 35;

    const cells: CalendarDayCell[] = [];
    for (let i = 0; i < totalCells; i++) {
      const cellDate = new Date(year, month, 1 - startOffset + i);
      const ymd = getLocalDateYmd(cellDate);
      const dayOrders = byDate.get(ymd) ?? [];
      const activeOrders = dayOrders.filter((o) => o.ord_status !== 'CANCELADO');

      const pendingCount = activeOrders.filter((o) => o.ord_status === 'PENDIENTE_DE_ENTREGA').length;
      const deliveredCount = activeOrders.filter((o) => o.ord_status !== 'PENDIENTE_DE_ENTREGA').length;

      let totalUnits = 0;
      let totalAmount = 0;
      for (const ord of activeOrders) {
        totalAmount += Number(ord.ord_totalamount) || 0;
        for (const d of ord.details || []) {
          totalUnits += Number(d.ordd_quantity) || 0;
        }
      }

      cells.push({
        ymd,
        dayNumber: cellDate.getDate(),
        isCurrentMonth: cellDate.getMonth() === month && cellDate.getFullYear() === year,
        isToday: ymd === this._todayYmd,
        isFuture: ymd > this._todayYmd,
        orders: dayOrders,
        pendingCount,
        deliveredCount,
        totalUnits,
        totalAmount
      });
    }

    return cells;
  });

  readonly selectedDayOrders = computed<OrderInterface[]>(() => {
    return this.ordersByDate().get(this.selectedDateYmd()) ?? [];
  });

  readonly selectedDaySummary = computed(() => {
    const active = this.selectedDayOrders().filter((o) => o.ord_status !== 'CANCELADO');
    let units = 0;
    let total = 0;
    let pending = 0;

    for (const ord of active) {
      total += Number(ord.ord_totalamount) || 0;
      if (ord.ord_status === 'PENDIENTE_DE_ENTREGA') pending++;
      for (const d of ord.details || []) {
        units += Number(d.ordd_quantity) || 0;
      }
    }

    return {
      count: active.length,
      pending,
      units,
      total
    };
  });

  readonly selectedDateDisplay = computed<string>(() =>
    formatYmdToDisplay(this.selectedDateYmd())
  );

  public prevMonth(): void {
    if (this.currentMonth() === 0) {
      this.currentMonth.set(11);
      this.currentYear.update((y) => y - 1);
    } else {
      this.currentMonth.update((m) => m - 1);
    }
  }

  public nextMonth(): void {
    if (this.currentMonth() === 11) {
      this.currentMonth.set(0);
      this.currentYear.update((y) => y + 1);
    } else {
      this.currentMonth.update((m) => m + 1);
    }
  }

  public goToToday(): void {
    const now = new Date();
    this.currentYear.set(now.getFullYear());
    this.currentMonth.set(now.getMonth());
    this.selectedDateYmd.set(getLocalDateYmd(now));
  }

  public goToDate(ymd: string): void {
    const match = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return;
    this.currentYear.set(Number(match[1]));
    this.currentMonth.set(Number(match[2]) - 1);
    this.selectedDateYmd.set(ymd);
  }

  public selectDay(cell: CalendarDayCell): void {
    this.selectedDateYmd.set(cell.ymd);
    if (!cell.isCurrentMonth) {
      this.goToDate(cell.ymd);
    }
  }

  public formatOrderNum(order: OrderInterface): string {
    return formatOrderNumber(order);
  }

  public formatDateDisplay(ymd?: string | null): string {
    return formatYmdToDisplay(ymd);
  }

  public getItemsSummary(order: OrderInterface): string {
    if (!order.details || order.details.length === 0) return 'Sin ítems';
    return order.details
      .map((d: any) => `${d.ordd_quantity}x ${d.product?.prd_name || 'Prod.'}`)
      .join(', ');
  }

  public getStatusBadgeClass(status: string): string {
    switch (status) {
      case 'PAGADO':
        return 'bg-success-subtle text-success border border-success-subtle';
      case 'ENTREGADO_DEBE':
        return 'bg-danger-subtle text-danger border border-danger-subtle';
      case 'CUENTA_CORRIENTE':
        return 'bg-info-subtle text-info-emphasis border border-info-subtle';
      case 'CANCELADO':
        return 'bg-secondary-subtle text-secondary border border-secondary-subtle';
      default:
        return 'bg-warning-subtle text-warning-emphasis border border-warning-subtle';
    }
  }

  public getStatusLabel(status: string): string {
    switch (status) {
      case 'PENDIENTE_DE_ENTREGA':
        return 'Pendiente';
      case 'ENTREGADO_DEBE':
        return 'Entregado (Debe)';
      case 'PAGADO':
        return 'Pagado';
      case 'CUENTA_CORRIENTE':
        return 'Cta. Cte.';
      case 'CANCELADO':
        return 'Cancelado';
      default:
        return status;
    }
  }
}
