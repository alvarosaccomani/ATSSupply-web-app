import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CompanyContextService } from '@services/company-context';
import { CompanySettingsService } from '@services/company-settings';
import { ProductService } from '@services/products';
import { ProductVariantsService } from '@services/product-variants';
import { PriceTierService } from '@services/price-tiers';
import { ProductOperationsService } from '@services/product-operations';
import { ProductCostingService } from '@services/product-costing';
import { ProductBomService } from '@services/product-bom';
import { CostParametersService } from '@services/cost-parameters';
import { ProductInterface } from '@interfaces/product';
import { ProductVariantInterface } from '@interfaces/product-variant';
import { PriceTierInterface } from '@interfaces/price-tier';
import { ProductOperationInterface, ResourceCategory, RoutingStepInput } from '@interfaces/product-operation';
import { ProductCostingInterface } from '@interfaces/product-costing';
import { CostParameterInterface } from '@interfaces/cost-parameter';
import { CompanyCurrencyPipe, RoundingMode } from '@pipes/company-currency-pipe';

@Component({
  selector: 'app-product-variants',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, CompanyCurrencyPipe],
  templateUrl: './product-variants.html',
  styleUrl: './product-variants.scss'
})
export class ProductVariants implements OnInit {
  private readonly _route = inject(ActivatedRoute);
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _companySettingsService = inject(CompanySettingsService);
  private readonly _productService = inject(ProductService);
  private readonly _productVariantsService = inject(ProductVariantsService);
  private readonly _priceTierService = inject(PriceTierService);
  private readonly _productOperationsService = inject(ProductOperationsService);
  private readonly _productCostingService = inject(ProductCostingService);
  private readonly _productBomService = inject(ProductBomService);
  private readonly _costParametersService = inject(CostParametersService);

  readonly currencyDecimals = signal<number>(2);
  readonly currencyRoundingMode = signal<RoundingMode>('HALF_UP');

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

  // Modal de precios por variante
  readonly isPricesModalOpen = signal<boolean>(false);
  readonly editingVariantForPrices = signal<ProductVariantInterface | null>(null);
  readonly variantTierPrices = signal<{ prct_uuid: string; tierName: string; price: number }[]>([]);
  readonly isSavingPrices = signal<boolean>(false);

  // Drawer lateral de Escandallo
  readonly isCostingDrawerOpen = signal<boolean>(false);
  readonly selectedVariantForCosting = signal<ProductVariantInterface | null>(null);
  readonly productOperations = signal<ProductOperationInterface[]>([]);
  readonly costingData = signal<ProductCostingInterface | null>(null);
  readonly isLoadingCosting = signal<boolean>(false);
  readonly isCalculatingCosting = signal<boolean>(false);
  readonly showAdvancedCosting = signal<boolean>(false);
  readonly editingOperationUuid = signal<string | null>(null);
  readonly opFormStep = signal<number>(1);
  readonly opFormName = signal<string>('');
  readonly opFormCategory = signal<ResourceCategory>('MACHINE');
  readonly opFormDuration = signal<number>(1);
  readonly opFormHourlyCost = signal<number>(330);
  readonly opFormFixedCost = signal<number>(0);
  readonly marginPercent = signal<number>(50);

  readonly suggestedSalePrice = computed<number>(() => {
    const cost = this.costingData()?.prdc_totalcost || 0;
    const margin = Number(this.marginPercent()) || 0;
    return cost * (1 + margin / 100);
  });

  // Drawer lateral de Receta (BOM)
  readonly costParameters = signal<CostParameterInterface[]>([]);
  readonly selectedOperationStage = signal<'ALL' | 'ENERGY' | 'LABOR'>('ALL');
  readonly filteredCostParameters = computed<CostParameterInterface[]>(() => {
    const stage = this.selectedOperationStage();
    const list = this.costParameters();
    if (stage === 'ALL') return list;
    return list.filter((p) => p.cmpc_category === stage);
  });
  readonly availableSupplies = signal<ProductInterface[]>([]);
  readonly isBomDrawerOpen = signal<boolean>(false);
  readonly selectedVariantForBom = signal<ProductVariantInterface | null>(null);
  readonly bomItems = signal<{ prd_uuid_supply: string; quantityPerUnit: number }[]>([]);
  readonly isLoadingBom = signal<boolean>(false);
  readonly isSavingBom = signal<boolean>(false);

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

    this._companySettingsService.getCompanySettings(cmpUuid).subscribe({
      next: (res) => {
        const settings = Array.isArray(res) ? res : res?.data || [];
        const dec = settings.find((s: any) => s.cmps_key === 'CURRENCY_DECIMALS');
        const round = settings.find((s: any) => s.cmps_key === 'CURRENCY_ROUNDING_MODE');
        if (dec?.cmps_value !== undefined) {
          this.currencyDecimals.set(Number(dec.cmps_value) || 0);
        }
        if (round?.cmps_value) {
          this.currencyRoundingMode.set(round.cmps_value as RoundingMode);
        }
      }
    });

    this._productService.getProductById(cmpUuid, prdUuid).subscribe({
      next: (res) => this.product.set(res?.data || null),
      error: (err) => console.warn('No se pudo cargar el producto padre:', err)
    });

    this._productService.getProducts(cmpUuid).subscribe({
      next: (res) => {
        const list = Array.isArray(res) ? res : res?.data || [];
        this.availableSupplies.set(list.filter((p) => p.prd_type === 'SUPPLY' && p.prd_active !== false));
      }
    });

    this._costParametersService.getParameters(cmpUuid).subscribe({
      next: (res) => this.costParameters.set(res?.data || [])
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

  public openPricesModal(variant: ProductVariantInterface): void {
    this.editingVariantForPrices.set(variant);
    const items = this.priceTiers().map((t) => ({
      prct_uuid: t.prct_uuid,
      tierName: t.prct_name,
      price: this.getVariantPrice(variant.prdv_uuid, t.prct_uuid) ?? 0
    }));
    this.variantTierPrices.set(items);
    this.isPricesModalOpen.set(true);
  }

  public closePricesModal(): void {
    this.isPricesModalOpen.set(false);
    this.editingVariantForPrices.set(null);
  }

  public updateVariantTierPrice(prctUuid: string, value: number): void {
    this.variantTierPrices.update((items) =>
      items.map((item) => (item.prct_uuid === prctUuid ? { ...item, price: Number(value) || 0 } : item))
    );
  }

  public saveVariantPrices(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    const prod = this.product();
    const variant = this.editingVariantForPrices();
    if (!cmpUuid || !prod || !variant) return;

    const otherPrices = (prod.prices || [])
      .filter((p) => p.prdv_uuid !== variant.prdv_uuid)
      .map((p) => ({
        prct_uuid: p.prct_uuid,
        prdv_uuid: p.prdv_uuid || null,
        prdprc_price: Number(p.prdprc_price) || 0
      }));

    const newVariantPrices = this.variantTierPrices().map((item) => ({
      prct_uuid: item.prct_uuid,
      prdv_uuid: variant.prdv_uuid,
      prdprc_price: Number(item.price) || 0
    }));

    this.isSavingPrices.set(true);
    this._productService
      .updateProduct(cmpUuid, prod.prd_uuid, {
        prices: [...otherPrices, ...newVariantPrices] as any
      })
      .subscribe({
        next: () => {
          this.isSavingPrices.set(false);
          this.isPricesModalOpen.set(false);
          this.editingVariantForPrices.set(null);
          this.successMessage.set('Precios de la presentación actualizados.');
          setTimeout(() => this.successMessage.set(null), 3000);
          this.loadData();
        },
        error: (err) => {
          console.error('Error al guardar precios:', err);
          alert(err.error?.error || 'No se pudieron guardar los precios.');
          this.isSavingPrices.set(false);
        }
      });
  }

  // ==========================================
  // DRAWER LATERAL DE ESCANDALLO Y OPERACIONES
  // ==========================================

  public openCostingDrawer(variant: ProductVariantInterface): void {
    this.selectedVariantForCosting.set(variant);
    this.showAdvancedCosting.set(false);
    this.isCostingDrawerOpen.set(true);
    this.loadCostingAndOperations(variant.prdv_uuid);
  }

  public closeCostingDrawer(): void {
    this.isCostingDrawerOpen.set(false);
    this.selectedVariantForCosting.set(null);
    this.costingData.set(null);
    this.productOperations.set([]);
  }

  public loadCostingAndOperations(prdvUuid: string): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    const prdUuid = this.prdUuid();
    if (!cmpUuid || !prdUuid) return;

    this.isLoadingCosting.set(true);

    this._productOperationsService.getOperationsByVariant(cmpUuid, prdvUuid).subscribe({
      next: (res) => {
        const ops = res?.data || [];
        this.productOperations.set(ops);
        this.opFormStep.set(ops.length + 1);
      }
    });

    this._productCostingService.getCostingByProduct(cmpUuid, prdUuid, prdvUuid).subscribe({
      next: (res) => {
        this.costingData.set(res?.data || null);
        this.isLoadingCosting.set(false);
      },
      error: () => {
        this.costingData.set(null);
        this.isLoadingCosting.set(false);
      }
    });
  }

  public applyOperationPreset(
    name: string,
    category: ResourceCategory,
    duration: number,
    hourlyCost: number,
    fixedCost: number
  ): void {
    this.opFormName.set(name);
    this.opFormCategory.set(category);
    this.opFormDuration.set(duration);
    this.opFormHourlyCost.set(hourlyCost);
    this.opFormFixedCost.set(fixedCost);
    this.selectedOperationStage.set(category === 'MACHINE' ? 'ENERGY' : 'LABOR');
  }

  public applyCostParameter(cmpcUuid: string): void {
    if (!cmpcUuid) return;
    const param = this.costParameters().find((p) => p.cmpc_uuid === cmpcUuid);
    if (!param) return;

    this.opFormName.set(param.cmpc_label);
    this.opFormCategory.set(param.cmpc_category === 'ENERGY' ? 'MACHINE' : 'MANUAL_LABOR');
    this.opFormDuration.set(0);
    this.opFormHourlyCost.set(0);
    this.opFormFixedCost.set(Number(param.cmpc_value) || 0);
  }

  public editOperation(op: ProductOperationInterface): void {
    this.editingOperationUuid.set(op.prdo_uuid);
    this.opFormName.set(op.prdo_name);
    this.opFormCategory.set(op.prdo_resourcecategory as ResourceCategory);
    this.opFormDuration.set(Number(op.prdo_durationhours) || 0);
    this.opFormHourlyCost.set(Number(op.prdo_hourlycost) || 0);
    this.opFormFixedCost.set(Number(op.prdo_fixedcost) || 0);
    this.showAdvancedCosting.set(true);
  }

  public cancelEditOperation(): void {
    this.editingOperationUuid.set(null);
    this.opFormName.set('');
    this.opFormDuration.set(0);
    this.opFormFixedCost.set(0);
  }

  public addOperation(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    const prdUuid = this.prdUuid();
    const variant = this.selectedVariantForCosting();
    if (!cmpUuid || !prdUuid || !variant) return;

    if (!this.opFormName().trim()) {
      alert('Ingresá el nombre de la operación.');
      return;
    }

    const editingUuid = this.editingOperationUuid();
    if (editingUuid) {
      this._productOperationsService
        .updateOperation(cmpUuid, editingUuid, {
          prdo_name: this.opFormName().trim(),
          prdo_resourcecategory: this.opFormCategory(),
          prdo_durationhours: Number(this.opFormDuration()) || 0,
          prdo_hourlycost: Number(this.opFormHourlyCost()) || 0,
          prdo_fixedcost: Number(this.opFormFixedCost()) || 0
        })
        .subscribe({
          next: () => {
            this.cancelEditOperation();
            this.loadCostingAndOperations(variant.prdv_uuid);
            this.recalculateCosting();
          },
          error: (err) => {
            console.error('Error al actualizar paso:', err);
            alert(err.error?.error || 'No se pudo actualizar la operación.');
          }
        });
      return;
    }

    const newOp: RoutingStepInput = {
      prdo_stepnumber: this.opFormStep(),
      prdo_name: this.opFormName().trim(),
      prdo_resourcecategory: this.opFormCategory(),
      mch_uuid: null,
      prdv_uuid: variant.prdv_uuid,
      prdo_durationhours: Number(this.opFormDuration()) || 0,
      prdo_hourlycost: Number(this.opFormHourlyCost()) || 0,
      prdo_fixedcost: Number(this.opFormFixedCost()) || 0
    };

    const currentSteps: RoutingStepInput[] = this.productOperations().map((op) => ({
      prdo_stepnumber: op.prdo_stepnumber,
      prdo_name: op.prdo_name,
      prdo_resourcecategory: op.prdo_resourcecategory,
      mch_uuid: op.mch_uuid,
      prdv_uuid: op.prdv_uuid,
      prdo_durationhours: op.prdo_durationhours,
      prdo_hourlycost: op.prdo_hourlycost,
      prdo_fixedcost: op.prdo_fixedcost
    }));

    currentSteps.push(newOp);

    this._productOperationsService.setRoutingSteps(cmpUuid, prdUuid, currentSteps).subscribe({
      next: (res) => {
        this.productOperations.set(res?.data || []);
        this.opFormName.set('');
        this.opFormDuration.set(0);
        this.opFormFixedCost.set(0);
        this.opFormStep.set((res?.data?.length || 0) + 1);
        this.recalculateCosting();
      },
      error: (err) => {
        console.error('Error al guardar paso de operación:', err);
        alert(err.error?.error || 'No se pudo guardar la operación.');
      }
    });
  }

  public deleteOperation(prdoUuid: string): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    const variant = this.selectedVariantForCosting();
    if (!cmpUuid || !variant) return;

    this._productOperationsService.deleteOperation(cmpUuid, prdoUuid).subscribe({
      next: () => {
        this.loadCostingAndOperations(variant.prdv_uuid);
        this.recalculateCosting();
      },
      error: (err) => console.error('Error al eliminar operación:', err)
    });
  }

  public recalculateCosting(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    const prdUuid = this.prdUuid();
    const variant = this.selectedVariantForCosting();
    if (!cmpUuid || !prdUuid || !variant) return;

    this.isCalculatingCosting.set(true);
    this._productCostingService.calculateCosting(cmpUuid, prdUuid, variant.prdv_uuid).subscribe({
      next: (res) => {
        this.isCalculatingCosting.set(false);
        this.costingData.set(res?.data?.costing || null);
      },
      error: (err) => {
        console.error('Error al calcular escandallo:', err);
        this.isCalculatingCosting.set(false);
      }
    });
  }

  // ==========================================
  // DRAWER LATERAL DE RECETA (BOM)
  // ==========================================

  public openBomDrawer(variant: ProductVariantInterface): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    const prdUuid = this.prdUuid();
    if (!cmpUuid || !prdUuid) return;

    this.selectedVariantForBom.set(variant);
    this.isBomDrawerOpen.set(true);
    this.isLoadingBom.set(true);

    this._productBomService.getRecipe(cmpUuid, prdUuid).subscribe({
      next: (res) => {
        const allItems = res?.data || [];
        const variantItems = allItems
          .filter((item: any) => item.prdv_uuid_finished === variant.prdv_uuid)
          .map((item: any) => ({
            prd_uuid_supply: item.prd_uuid_supply,
            quantityPerUnit: Number(item.prdbom_quantityperunit) || 0
          }));
        this.bomItems.set(variantItems);
        this.isLoadingBom.set(false);
      },
      error: () => {
        this.bomItems.set([]);
        this.isLoadingBom.set(false);
      }
    });
  }

  public closeBomDrawer(): void {
    this.isBomDrawerOpen.set(false);
    this.selectedVariantForBom.set(null);
    this.bomItems.set([]);
  }

  public addBomItem(): void {
    const supplies = this.availableSupplies();
    if (supplies.length === 0) return;
    this.bomItems.update((items) => [
      ...items,
      { prd_uuid_supply: supplies[0].prd_uuid, quantityPerUnit: 1 }
    ]);
  }

  public removeBomItem(index: number): void {
    this.bomItems.update((items) => items.filter((_, i) => i !== index));
  }

  public updateBomItemSupply(index: number, prdUuidSupply: string): void {
    this.bomItems.update((items) =>
      items.map((item, i) => (i === index ? { ...item, prd_uuid_supply: prdUuidSupply } : item))
    );
  }

  public updateBomItemQuantity(index: number, qty: number): void {
    this.bomItems.update((items) =>
      items.map((item, i) => (i === index ? { ...item, quantityPerUnit: Number(qty) || 0 } : item))
    );
  }

  public saveBom(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid;
    const prdUuid = this.prdUuid();
    const variant = this.selectedVariantForBom();
    if (!cmpUuid || !prdUuid || !variant) return;

    this.isSavingBom.set(true);
    const payload = this.bomItems().map((item) => ({
      prd_uuid_supply: item.prd_uuid_supply,
      prdv_uuid_finished: variant.prdv_uuid,
      prdbom_quantityperunit: item.quantityPerUnit
    }));

    this._productBomService.setFullRecipe(cmpUuid, prdUuid, payload as any).subscribe({
      next: () => {
        this.isSavingBom.set(false);
        this.isBomDrawerOpen.set(false);
        this.successMessage.set('Receta (BOM) de la presentación guardada.');
        setTimeout(() => this.successMessage.set(null), 3000);
      },
      error: (err) => {
        console.error('Error al guardar BOM:', err);
        alert(err.error?.error || 'No se pudo guardar la receta.');
        this.isSavingBom.set(false);
      }
    });
  }
}
