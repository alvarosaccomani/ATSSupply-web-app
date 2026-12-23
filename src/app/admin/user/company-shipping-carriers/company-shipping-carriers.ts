import { Component, OnInit, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CompanyContextService } from '@services/company-context';
import { ShippingCarriersService } from '@services/shipping-carriers';
import { CompanyShippingCarriersService } from '@services/company-shipping-carriers';
import { ShippingCarrierInterface } from '@interfaces/shipping-carrier';
import { CompanyShippingCarrierInterface } from '@interfaces/company-shipping-carrier';

@Component({
  selector: 'app-company-shipping-carriers',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './company-shipping-carriers.html',
  styleUrl: './company-shipping-carriers.scss'
})
export class CompanyShippingCarriers implements OnInit {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _shippingCarriersService = inject(ShippingCarriersService);
  private readonly _companyShippingCarriersService = inject(CompanyShippingCarriersService);

  readonly globalCarriers = signal<ShippingCarrierInterface[]>([]);
  readonly companyCarriers = signal<CompanyShippingCarrierInterface[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly successMessage = signal<string | null>(null);

  constructor() {
    effect(() => {
      const comp = this._companyContext.activeCompany();
      if (comp?.cmp_uuid) {
        this.loadData();
      }
    });
  }

  public ngOnInit(): void {
    this.loadData();
  }

  public loadData(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmpUuid) return;

    this.isLoading.set(true);
    this._shippingCarriersService.getAllCarriers().subscribe({
      next: (res) => this.globalCarriers.set((res?.data || []).filter((c) => c.shpc_active))
    });

    this._companyShippingCarriersService.getCompanyCarriers(cmpUuid).subscribe({
      next: (res) => {
        this.companyCarriers.set(res?.data || []);
        this.isLoading.set(false);
      },
      error: () => this.isLoading.set(false)
    });
  }

  public getCompanyConfig(shpcUuid: string): CompanyShippingCarrierInterface | undefined {
    return this.companyCarriers().find((c) => c.shpc_uuid === shpcUuid);
  }

  public saveCarrierConfig(shpcUuid: string, baseCost: number, active: boolean): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmpUuid) return;

    this._companyShippingCarriersService
      .upsertCompanyCarrier({
        cmp_uuid: cmpUuid,
        shpc_uuid: shpcUuid,
        cmpshc_basecost: Number(baseCost) || 0,
        cmpshc_active: active
      })
      .subscribe({
        next: () => {
          this.successMessage.set('Configuración de correo actualizada.');
          setTimeout(() => this.successMessage.set(null), 2500);
          this.loadData();
        },
        error: (err) => alert(err.error?.error || 'No se pudo guardar la configuración.')
      });
  }
}
