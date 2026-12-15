import { Component, OnInit, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CompanyContextService } from '@services/company-context';
import { ProductService } from '@services/products';
import { ProductVariantsService } from '@services/product-variants';
import { PriceTierService } from '@services/price-tiers';
import { ProductInterface } from '@interfaces/product';
import { ProductVariantInterface } from '@interfaces/product-variant';
import { PriceTierInterface } from '@interfaces/price-tier';

@Component({
  selector: 'app-product-variants',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './product-variants.html',
  styleUrl: './product-variants.scss'
})
export class ProductVariants implements OnInit {
  private readonly _route = inject(ActivatedRoute);
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _productService = inject(ProductService);
  private readonly _productVariantsService = inject(ProductVariantsService);
  private readonly _priceTierService = inject(PriceTierService);

  readonly prdUuid = signal<string>('');
  readonly product = signal<ProductInterface | null>(null);
  readonly variants = signal<ProductVariantInterface[]>([]);
  readonly priceTiers = signal<PriceTierInterface[]>([]);

  readonly isLoading = signal<boolean>(false);
  readonly isSaving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  // Formulario de nueva variante
  readonly formColor = signal<string>('');
  readonly formSize = signal<string>('');
  readonly formFinish = signal<string>('STANDARD');
  readonly formSku = signal<string>('');

  constructor() {
    effect(() => {
      const comp = this._companyContext.activeCompany();
      if (comp?.cmp_uuid && this.prdUuid()) {
        this.loadData();
      }
    });
  }

  public ngOnInit(): void {
    const id = this._route.snapshot.paramMap.get('prdUuid') || '';
    this.prdUuid.set(id);
    if (id) {
      this.loadData();
    }
  }

  public loadData(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    const prdUuid = this.prdUuid();
    if (!cmpUuid || !prdUuid) return;

    this.isLoading.set(true);
    this.errorMessage.set(null);

    this._productService.getProductById(cmpUuid, prdUuid).subscribe({
      next: (res) => this.product.set(res?.data || null),
      error: (err) => console.warn('No se pudo cargar el producto padre:', err)
    });

    this._priceTierService.getPriceTiers(cmpUuid).subscribe({
      next: (res) => {
        const tiers = Array.isArray(res) ? res : res?.data || [];
        this.priceTiers.set(tiers.filter((t: PriceTierInterface) => t.prct_active !== false));
      }
    });

    this._productVariantsService.getVariantsByProduct(cmpUuid, prdUuid).subscribe({
      next: (res) => {
        this.variants.set(res?.data || []);
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Error al cargar variantes:', err);
        this.errorMessage.set('No se pudieron cargar las presentaciones del producto.');
        this.isLoading.set(false);
      }
    });
  }

  public getVariantPrice(prdvUuid: string, prctUuid: string): number | null {
    const prices = this.product()?.prices || [];
    const found = prices.find((p) => p.prdv_uuid === prdvUuid && p.prct_uuid === prctUuid);
    return found ? Number(found.prdprc_price) : null;
  }

  public saveVariant(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    const prdUuid = this.prdUuid();
    if (!cmpUuid || !prdUuid) return;

    if (!this.formColor().trim() && !this.formSize().trim()) {
      alert('Ingresá al menos un color o tamaño para la presentación.');
      return;
    }

    this.isSaving.set(true);
    this._productVariantsService
      .createVariant({
        cmp_uuid: cmpUuid,
        prd_uuid: prdUuid,
        prdv_color: this.formColor().trim() || null,
        prdv_size: this.formSize().trim() || null,
        prdv_finish: this.formFinish().trim() || null,
        prdv_sku: this.formSku().trim() || null
      })
      .subscribe({
        next: () => {
          this.isSaving.set(false);
          this.formColor.set('');
          this.formSize.set('');
          this.formSku.set('');
          this.successMessage.set('Presentación agregada correctamente.');
          setTimeout(() => this.successMessage.set(null), 3000);
          this.loadData();
        },
        error: (err) => {
          console.error('Error al guardar variante:', err);
          alert(err.error?.error || 'No se pudo guardar la presentación.');
          this.isSaving.set(false);
        }
      });
  }

  public deleteVariant(prdvUuid: string): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    if (!cmpUuid || !confirm('¿Eliminar esta presentación?')) return;

    this._productVariantsService.deleteVariant(cmpUuid, prdvUuid).subscribe({
      next: () => {
        this.successMessage.set('Presentación eliminada.');
        setTimeout(() => this.successMessage.set(null), 3000);
        this.loadData();
      },
      error: (err) => {
        console.error('Error al eliminar variante:', err);
        alert(err.error?.error || 'No se pudo eliminar la presentación.');
      }
    });
  }
}
