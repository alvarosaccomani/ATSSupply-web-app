import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CompanyContextService } from '@services/company-context';
import { CostParametersService } from '@services/cost-parameters';
import { CostParameterCategory, CostParameterInterface } from '@interfaces/cost-parameter';

@Component({
  selector: 'app-cost-parameters',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './cost-parameters.html',
  styleUrl: './cost-parameters.scss'
})
export class CostParameters implements OnInit {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _costParametersService = inject(CostParametersService);

  readonly isLoading = signal<boolean>(false);
  readonly isSaving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly parameters = signal<CostParameterInterface[]>([]);
  readonly searchQuery = signal<string>('');
  readonly selectedCategory = signal<string>('ALL');

  // Modal de Alta / Edición
  readonly isModalOpen = signal<boolean>(false);
  readonly isEditing = signal<boolean>(false);
  readonly editingUuid = signal<string | null>(null);
  readonly formKey = signal<string>('');
  readonly formLabel = signal<string>('');
  readonly formCategory = signal<CostParameterCategory>('ENERGY');
  readonly formValue = signal<number>(0);
  readonly formUnit = signal<string>('$/kWh');

  readonly filteredParameters = computed<CostParameterInterface[]>(() => {
    let list = this.parameters();
    const query = this.searchQuery().trim().toLowerCase();
    const cat = this.selectedCategory();

    if (cat !== 'ALL') {
      list = list.filter((p) => p.cmpc_category === cat);
    }

    if (query) {
      list = list.filter(
        (p) =>
          p.cmpc_key.toLowerCase().includes(query) ||
          p.cmpc_label.toLowerCase().includes(query)
      );
    }

    return list;
  });

  constructor() {
    effect(() => {
      const comp = this._companyContext.activeCompany();
      if (comp?.cmp_uuid) {
        this.loadParameters();
      }
    });
  }

  public ngOnInit(): void {
    this.loadParameters();
  }

  public loadParameters(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmpUuid) return;

    this.isLoading.set(true);
    this.errorMessage.set(null);

    this._costParametersService.getParameters(cmpUuid).subscribe({
      next: (res) => {
        this.parameters.set(res?.data || []);
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Error al cargar parámetros de costo:', err);
        this.errorMessage.set('No se pudieron cargar los parámetros de costo.');
        this.isLoading.set(false);
      }
    });
  }

  public openCreateModal(): void {
    this.isEditing.set(false);
    this.editingUuid.set(null);
    this.formKey.set('');
    this.formLabel.set('');
    this.formCategory.set('ENERGY');
    this.formValue.set(0);
    this.formUnit.set('$/kWh');
    this.isModalOpen.set(true);
  }

  public openEditModal(param: CostParameterInterface): void {
    this.isEditing.set(true);
    this.editingUuid.set(param.cmpc_uuid);
    this.formKey.set(param.cmpc_key);
    this.formLabel.set(param.cmpc_label);
    this.formCategory.set(param.cmpc_category as CostParameterCategory);
    this.formValue.set(param.cmpc_value);
    this.formUnit.set(param.cmpc_unit || '');
    this.isModalOpen.set(true);
  }

  public closeModal(): void {
    this.isModalOpen.set(false);
  }

  public saveParameter(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmpUuid) return;

    if (!this.formKey().trim() || !this.formLabel().trim()) {
      alert('Completá la clave y la etiqueta del parámetro.');
      return;
    }

    this.isSaving.set(true);
    this._costParametersService
      .upsertParameter({
        cmp_uuid: cmpUuid,
        cmpc_key: this.formKey().trim().toUpperCase(),
        cmpc_label: this.formLabel().trim(),
        cmpc_category: this.formCategory(),
        cmpc_value: Number(this.formValue()) || 0,
        cmpc_unit: this.formUnit().trim() || null
      })
      .subscribe({
        next: () => {
          this.isSaving.set(false);
          this.isModalOpen.set(false);
          this.successMessage.set('Parámetro guardado correctamente.');
          setTimeout(() => this.successMessage.set(null), 3000);
          this.loadParameters();
        },
        error: (err) => {
          console.error('Error al guardar parámetro:', err);
          alert(err.error?.error || 'No se pudo guardar el parámetro.');
          this.isSaving.set(false);
        }
      });
  }

  public deleteParameter(cmpcUuid: string): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmpUuid || !confirm('¿Eliminar este parámetro de costo?')) return;

    this._costParametersService.deleteParameter(cmpUuid, cmpcUuid).subscribe({
      next: () => {
        this.successMessage.set('Parámetro eliminado.');
        setTimeout(() => this.successMessage.set(null), 3000);
        this.loadParameters();
      },
      error: (err) => {
        console.error('Error al eliminar parámetro:', err);
        alert(err.error?.error || 'No se pudo eliminar el parámetro.');
      }
    });
  }
}
