import {
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  inject,
  input,
  output,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { matchesCustomerSearch } from '@services/customers';

export interface CustomerSelectOption {
  id: string;
  name: string;
  tier: 'A' | 'B' | 'C' | string;
  address: string;
  phone?: string;
  contactName?: string | null;
  distanceMeters?: number;
}

@Component({
  selector: 'app-customer-search-select',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './customer-search-select.html',
  styleUrl: './customer-search-select.scss'
})
export class CustomerSearchSelect {
  private readonly _elementRef = inject(ElementRef<HTMLElement>);

  @ViewChild('searchInput') private _searchInput?: ElementRef<HTMLInputElement>;

  readonly customers = input<CustomerSelectOption[]>([]);
  readonly selectedId = input<string>('');
  readonly placeholder = input<string>('Buscar cliente por nombre, calle o altura...');
  readonly disabled = input<boolean>(false);

  readonly selectionChange = output<string>();

  readonly isOpen = signal<boolean>(false);
  readonly searchQuery = signal<string>('');
  readonly highlightedIndex = signal<number>(0);

  readonly selectedCustomer = computed<CustomerSelectOption | undefined>(() => {
    const id = this.selectedId();
    if (!id) return undefined;
    return this.customers().find((c) => c.id === id);
  });

  readonly filteredCustomers = computed<CustomerSelectOption[]>(() => {
    const query = this.searchQuery();
    const list = this.customers();
    if (!query.trim()) return list;
    return list.filter((c) => matchesCustomerSearch(c, query));
  });

  @HostListener('document:click', ['$event'])
  public onDocumentClick(event: MouseEvent): void {
    if (!this.isOpen()) return;
    const target = event.target as Node | null;
    if (target && !this._elementRef.nativeElement.contains(target)) {
      this.closeDropdown();
    }
  }

  public toggleDropdown(): void {
    if (this.disabled()) return;
    if (this.isOpen()) {
      this.closeDropdown();
    } else {
      this.openDropdown();
    }
  }

  public openDropdown(): void {
    if (this.disabled()) return;
    this.isOpen.set(true);
    this.highlightedIndex.set(0);
    setTimeout(() => {
      this._searchInput?.nativeElement?.focus();
    }, 0);
  }

  public closeDropdown(): void {
    this.isOpen.set(false);
    this.searchQuery.set('');
    this.highlightedIndex.set(0);
  }

  public onSearchChange(value: string): void {
    this.searchQuery.set(value);
    this.highlightedIndex.set(0);
  }

  public clearSearch(event: MouseEvent): void {
    event.stopPropagation();
    this.searchQuery.set('');
    this.highlightedIndex.set(0);
    this._searchInput?.nativeElement?.focus();
  }

  public selectOption(option: CustomerSelectOption): void {
    this.selectionChange.emit(option.id);
    this.closeDropdown();
  }

  public onSearchKeydown(event: KeyboardEvent): void {
    const list = this.filteredCustomers();

    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeDropdown();
      return;
    }

    if (list.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = (this.highlightedIndex() + 1) % list.length;
      this.highlightedIndex.set(next);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = (this.highlightedIndex() - 1 + list.length) % list.length;
      this.highlightedIndex.set(prev);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = list[this.highlightedIndex()] ?? list[0];
      if (chosen) {
        this.selectOption(chosen);
      }
    }
  }

  public onTriggerKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
      event.preventDefault();
      this.openDropdown();
    }
  }

  public formatDistance(meters: number): string {
    if (meters < 1000) {
      return `${Math.round(meters)} m`;
    }
    return `${(meters / 1000).toFixed(1)} km`;
  }
}
