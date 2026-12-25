import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CompanyContextService } from '@services/company-context';
import { CompanySettingsService } from '@services/company-settings';
import { ProductService } from '@services/products';
import { PriceTierService } from '@services/price-tiers';
import { ProductBomService } from '@services/product-bom';
import { ProductVariantsService } from '@services/product-variants';
import { CostParametersService } from '@services/cost-parameters';
import { ProductOperationsService } from '@services/product-operations';
import { ProductCostingService } from '@services/product-costing';
import { MachineService } from '@services/machines';
import { ProductInterface, ProductType } from '@interfaces/product';
import { PriceTierInterface } from '@interfaces/price-tier';
import { ProductVariantInterface } from '@interfaces/product-variant';
import { CostParameterInterface, CostParameterCategory } from '@interfaces/cost-parameter';
import { ProductOperationInterface, ResourceCategory, RoutingStepInput } from '@interfaces/product-operation';
import { ProductCostingInterface, CalculatedCostBreakdown } from '@interfaces/product-costing';
import { MachineInterface } from '@interfaces/machine';

export interface TierPriceFormItem {
  prct_uuid: string;
  tierName: string;
  price: number;
}

export interface RecipeFormItem {
  prd_uuid_supply: string;
  supplyName?: string;
  quantityPerUnit: number;
}

@Component({
  selector: 'app-products',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './products.html',
  styleUrl: './products.scss'
})
export class Products implements OnInit {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _companySettingsService = inject(CompanySettingsService);
  private readonly _productService = inject(ProductService);
  private readonly _priceTierService = inject(PriceTierService);
  private readonly _productBomService = inject(ProductBomService);
  private readonly _productVariantsService = inject(ProductVariantsService);
  private readonly _costParametersService = inject(CostParametersService);
  private readonly _productOperationsService = inject(ProductOperationsService);
  private readonly _productCostingService = inject(ProductCostingService);
  private readonly _machineService = inject(MachineService);

  // Configuración de la empresa
  readonly enableProductVariants = signal<boolean>(false);

  // Permisos de administración (solo Dueño / Sysadmin pueden crear, editar o eliminar productos)
  readonly isOwner = this._companyContext.isOwner;

  // Estados de carga y feedback
  readonly isLoading = signal<boolean>(false);
  readonly isSaving = signal<boolean>(false);
  readonly successMessage = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);

  // Datos principales
  readonly products = signal<ProductInterface[]>([]);
  readonly priceTiers = signal<PriceTierInterface[]>([]);

  // --- MODAL DE VARIANTES ---
  readonly isVariantsModalOpen = signal<boolean>(false);
  readonly selectedProductForVariants = signal<ProductInterface | null>(null);
  readonly productVariants = signal<ProductVariantInterface[]>([]);
  readonly isLoadingVariants = signal<boolean>(false);
  readonly isSavingVariant = signal<boolean>(false);
  readonly variantFormColor = signal<string>('');
  readonly variantFormSize = signal<string>('');
  readonly variantFormFinish = signal<string>('Sin pintar');
  readonly variantFormSku = signal<string>('');

  // --- MODAL DE COSTEO Y OPERACIONES ---
  readonly isCostingModalOpen = signal<boolean>(false);
  readonly selectedProductForCosting = signal<ProductInterface | null>(null);
  readonly selectedVariantForCosting = signal<ProductVariantInterface | null>(null);
  readonly showAdvancedCosting = signal<boolean>(false);
  readonly productOperations = signal<ProductOperationInterface[]>([]);
  readonly costingData = signal<ProductCostingInterface | null>(null);
  readonly costingBreakdown = signal<CalculatedCostBreakdown | null>(null);
  readonly availableMachines = signal<MachineInterface[]>([]);
  readonly isLoadingCosting = signal<boolean>(false);
  readonly isCalculatingCosting = signal<boolean>(false);
  readonly opFormStep = signal<number>(1);
  readonly opFormName = signal<string>('');
  readonly opFormCategory = signal<ResourceCategory>('MACHINE');
  readonly opFormMachineUuid = signal<string | null>(null);
  readonly opFormDuration = signal<number>(1);
  readonly opFormHourlyCost = signal<number>(330);
  readonly opFormFixedCost = signal<number>(0);

  // --- MODAL DE PARÁMETROS DE COSTO DE EMPRESA ---
  readonly isCostParamsModalOpen = signal<boolean>(false);
  readonly costParameters = signal<CostParameterInterface[]>([]);
  readonly isLoadingCostParams = signal<boolean>(false);
  readonly isSavingCostParam = signal<boolean>(false);
  readonly paramFormKey = signal<string>('');
  readonly paramFormLabel = signal<string>('');
  readonly paramFormCategory = signal<CostParameterCategory>('ENERGY');
  readonly paramFormValue = signal<number>(0);
  readonly paramFormUnit = signal<string>('$/kWh');

  // Filtros
  readonly searchQuery = signal<string>('');
  readonly selectedTypeFilter = signal<string>('ALL'); // 'ALL' | 'FINISHED' | 'SUPPLY'
  readonly showActiveOnly = signal<boolean>(false);

  // Estado del Modal de Formulario
  readonly isFormOpen = signal<boolean>(false);
  readonly isEditing = signal<boolean>(false);
  readonly currentPrdUuid = signal<string | null>(null);

  // Campos del formulario
  readonly formCode = signal<string>('');
  readonly formName = signal<string>('');
  readonly formType = signal<ProductType>('FINISHED');
  readonly formUnitLabel = signal<string>('Bolsa');
  readonly formWeightOrVolume = signal<number | null>(null);
  readonly formStock = signal<number>(0);
  readonly formMinStock = signal<number>(20);
  readonly formSellerCommission = signal<number>(0);
  readonly formActive = signal<boolean>(true);
  readonly formTierPrices = signal<TierPriceFormItem[]>([]);
  readonly formRecipeItems = signal<RecipeFormItem[]>([]);

  // Lista de materias primas disponibles para recetas
  readonly availableSupplies = computed<ProductInterface[]>(() =>
    this.products().filter((p) => p.prd_type === 'SUPPLY' && p.prd_active !== false)
  );

  // Computed: Lista filtrada reactiva
  readonly filteredProducts = computed<ProductInterface[]>(() => {
    let list = this.products();
    const query = this.searchQuery().trim().toLowerCase();
    const typeFilter = this.selectedTypeFilter();
    const activeOnly = this.showActiveOnly();

    if (query) {
      list = list.filter(
        (p) =>
          p.prd_name.toLowerCase().includes(query) ||
          (p.prd_code && p.prd_code.toLowerCase().includes(query))
      );
    }

    if (typeFilter !== 'ALL') {
      list = list.filter((p) => p.prd_type === typeFilter);
    }

    if (activeOnly) {
      list = list.filter((p) => p.prd_active !== false);
    }

    // Ordenar categorías de precios (A, B, C...) en cada producto
    return list.map((prod) => {
      if (prod.prices && prod.prices.length > 1) {
        const sortedPrices = [...prod.prices].sort((a, b) => {
          const codeA = (a.priceTier?.prct_code || a.priceTier?.prct_name || '').toUpperCase();
          const codeB = (b.priceTier?.prct_code || b.priceTier?.prct_name || '').toUpperCase();
          return codeA.localeCompare(codeB, 'es', { numeric: true });
        });
        return { ...prod, prices: sortedPrices };
      }
      return prod;
    });
  });

  // KPIs computados
  readonly totalFinished = computed<number>(
    () => this.products().filter((p) => p.prd_type === 'FINISHED').length
  );
  readonly totalSupplies = computed<number>(
    () => this.products().filter((p) => p.prd_type === 'SUPPLY').length
  );
  readonly totalLowStock = computed<number>(
    () =>
      this.products().filter(
        (p) => (p.prd_currentstock || 0) <= (p.prd_minstockalert || 0)
      ).length
  );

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

  /**
   * Carga el catálogo de productos y las categorías de precios.
   */
  public loadData(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    this.isLoading.set(true);
    this.errorMessage.set(null);

    // Cargar configuración de variantes de la empresa
    this._companySettingsService.getCompanySettings(cmpUuid).subscribe({
      next: (res) => {
        const settings = Array.isArray(res) ? res : res?.data || [];
        const variantSetting = settings.find((s: any) => s.cmps_key === 'ENABLE_PRODUCT_VARIANTS');
        this.enableProductVariants.set(variantSetting?.cmps_value === 'true');
      },
      error: (err) => console.warn('Aviso: no se pudo cargar la configuración de empresa', err)
    });

    // Cargar listas de precios activas
    this._priceTierService.getPriceTiers(cmpUuid).subscribe({
      next: (res) => {
        const tiers = Array.isArray(res) ? res : res?.data || [];
        const activeTiers = tiers.filter((t: PriceTierInterface) => t.prct_active !== false);
        activeTiers.sort((a: PriceTierInterface, b: PriceTierInterface) => {
          const codeA = (a.prct_code || a.prct_name || '').toUpperCase();
          const codeB = (b.prct_code || b.prct_name || '').toUpperCase();
          return codeA.localeCompare(codeB, 'es', { numeric: true });
        });
        this.priceTiers.set(activeTiers);
      },
      error: (err) => console.warn('Aviso: no se pudieron cargar listas de precios', err)
    });

    // Cargar catálogo de productos
    this._productService.getProducts(cmpUuid, this.searchQuery().trim() || undefined).subscribe({
      next: (res) => {
        const list = Array.isArray(res) ? res : res?.data || [];
        this.products.set(list);
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Error al cargar productos:', err);
        this.errorMessage.set('No se pudo recuperar el catálogo de productos.');
        this.isLoading.set(false);
      }
    });
  }

  /**
   * Abre el modal para dar de alta un nuevo producto.
   */
  public openCreateModal(): void {
    if (!this.isOwner()) return;
    this.isEditing.set(false);
    this.currentPrdUuid.set(null);
    this.formCode.set('');
    this.formName.set('');
    this.formType.set('FINISHED');
    this.formUnitLabel.set('Bolsa');
    this.formWeightOrVolume.set(null);
    this.formStock.set(0);
    this.formMinStock.set(20);
    this.formSellerCommission.set(0);
    this.formActive.set(true);

    // Inicializar precios por cada categoría
    const tierPrices: TierPriceFormItem[] = this.priceTiers().map((t) => ({
      prct_uuid: t.prct_uuid,
      tierName: t.prct_name,
      price: 0
    }));
    this.formTierPrices.set(tierPrices);
    this.formRecipeItems.set([]);

    this.isFormOpen.set(true);
  }

  /**
   * Abre el modal para editar un producto existente.
   */
  public openEditModal(product: ProductInterface): void {
    if (!this.isOwner()) return;
    this.isEditing.set(true);
    this.currentPrdUuid.set(product.prd_uuid);
    this.formCode.set(product.prd_code || '');
    this.formName.set(product.prd_name);
    this.formType.set((product.prd_type as ProductType) || 'FINISHED');
    this.formUnitLabel.set(product.prd_unitlabel || 'Bolsa');
    this.formWeightOrVolume.set(product.prd_weightorvolume || null);
    this.formStock.set(product.prd_currentstock || 0);
    this.formMinStock.set(product.prd_minstockalert || 20);
    this.formSellerCommission.set(Number(product.prd_sellercommission || 0));
    this.formActive.set(product.prd_active !== false);

    // Mapear precios asignados
    const currentPrices = product.prices || [];
    const tierPrices: TierPriceFormItem[] = this.priceTiers().map((t) => {
      const assigned = currentPrices.find((p) => p.prct_uuid === t.prct_uuid);
      return {
        prct_uuid: t.prct_uuid,
        tierName: t.prct_name,
        price: assigned ? Number(assigned.prdprc_price) || 0 : 0
      };
    });
    this.formTierPrices.set(tierPrices);

    // Cargar receta BOM si es producto terminado
    this.formRecipeItems.set([]);
    if (product.prd_type === 'FINISHED') {
      const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
      this._productBomService.getRecipe(cmpUuid, product.prd_uuid).subscribe({
        next: (res) => {
          if (res?.data && Array.isArray(res.data)) {
            const mapped = res.data.map((item) => ({
              prd_uuid_supply: item.prd_uuid_supply,
              supplyName: item.supplyProduct?.prd_name || '',
              quantityPerUnit: Number(item.prdbom_quantityperunit) || 1
            }));
            this.formRecipeItems.set(mapped);
          }
        },
        error: (err) => console.warn('Aviso: no se pudo cargar receta BOM del producto:', err)
      });
    }

    this.isFormOpen.set(true);
  }

  /**
   * Cierra el modal de formulario.
   */
  public closeModal(): void {
    this.isFormOpen.set(false);
  }

  /**
   * Agrega un nuevo componente a la receta de fabricación.
   */
  public addRecipeItem(): void {
    const supplies = this.availableSupplies();
    if (supplies.length === 0) return;
    const firstSupply = supplies[0];
    this.formRecipeItems.update((items) => [
      ...items,
      {
        prd_uuid_supply: firstSupply.prd_uuid,
        supplyName: firstSupply.prd_name,
        quantityPerUnit: 1
      }
    ]);
  }

  /**
   * Elimina un componente de la receta.
   */
  public removeRecipeItem(index: number): void {
    this.formRecipeItems.update((items) => items.filter((_, i) => i !== index));
  }

  /**
   * Actualiza el insumo seleccionado en una fila de la receta.
   */
  public updateRecipeItemSupply(index: number, prd_uuid_supply: string): void {
    const supply = this.availableSupplies().find((s) => s.prd_uuid === prd_uuid_supply);
    this.formRecipeItems.update((items) =>
      items.map((item, i) =>
        i === index
          ? { ...item, prd_uuid_supply, supplyName: supply?.prd_name || '' }
          : item
      )
    );
  }

  /**
   * Actualiza la proporción consumida por unidad producida.
   */
  public updateRecipeItemQuantity(index: number, quantity: number): void {
    this.formRecipeItems.update((items) =>
      items.map((item, i) =>
        i === index ? { ...item, quantityPerUnit: Number(quantity) || 1 } : item
      )
    );
  }

  /**
   * Actualiza el precio de una lista específica en el formulario.
   */
  public updateTierPrice(prctUuid: string, newPrice: number): void {
    this.formTierPrices.update((list) =>
      list.map((item) => (item.prct_uuid === prctUuid ? { ...item, price: newPrice } : item))
    );
  }

  /**
   * Persiste la creación o actualización en el backend.
   */
  public saveProduct(): void {
    if (!this.isOwner()) return;
    if (!this.formName().trim()) {
      this.errorMessage.set('El nombre del producto es obligatorio.');
      return;
    }

    const sellerCommission =
      this.formType() === 'FINISHED' ? Number(this.formSellerCommission() ?? 0) : 0;
    if (!Number.isFinite(sellerCommission) || sellerCommission < 0) {
      this.errorMessage.set('La comisión fija por unidad debe ser mayor o igual a 0.');
      return;
    }

    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    this.isSaving.set(true);
    this.errorMessage.set(null);

    const payload: any = {
      cmp_uuid: cmpUuid,
      prd_code: this.formCode().trim() || null,
      prd_name: this.formName().trim(),
      prd_type: this.formType(),
      prd_unitlabel: this.formUnitLabel().trim() || 'Unidad',
      prd_weightorvolume: this.formWeightOrVolume(),
      prd_currentstock: Number(this.formStock()) || 0,
      prd_minstockalert: Number(this.formMinStock()) || 0,
      prd_sellercommission: sellerCommission,
      prd_active: this.formActive(),
      prices: this.formTierPrices()
        .filter((t) => t.price > 0)
        .map((t) => ({
          cmp_uuid: cmpUuid,
          prct_uuid: t.prct_uuid,
          prdprc_price: Number(t.price)
        }))
    };

    if (this.isEditing() && this.currentPrdUuid()) {
      const prdUuid = this.currentPrdUuid()!;
      this._productService.updateProduct(cmpUuid, prdUuid, payload).subscribe({
        next: () => {
          if (this.formType() === 'FINISHED') {
            const recipePayload = this.formRecipeItems()
              .filter((r) => !!r.prd_uuid_supply && r.quantityPerUnit > 0)
              .map((r) => ({
                prd_uuid_supply: r.prd_uuid_supply,
                prdbom_quantityperunit: Number(r.quantityPerUnit)
              }));

            this._productBomService.setFullRecipe(cmpUuid, prdUuid, recipePayload).subscribe({
              next: () => {
                this.isSaving.set(false);
                this.successMessage.set(`Producto "${payload.prd_name}" y receta guardados exitosamente.`);
                this.closeModal();
                this.loadData();
              },
              error: (err) => {
                console.warn('Aviso al guardar receta BOM:', err);
                this.isSaving.set(false);
                this.successMessage.set(`Producto "${payload.prd_name}" actualizado.`);
                this.closeModal();
                this.loadData();
              }
            });
          } else {
            this.isSaving.set(false);
            this.successMessage.set(`Producto "${payload.prd_name}" actualizado exitosamente.`);
            this.closeModal();
            this.loadData();
          }
        },
        error: (err) => {
          this.isSaving.set(false);
          console.error('Error al actualizar producto:', err);
          this.errorMessage.set(
            err.error?.error || err.error?.message || 'Error al actualizar el producto.'
          );
        }
      });
    } else {
      this._productService.saveProduct(payload).subscribe({
        next: (res: any) => {
          const newPrdUuid = res?.data?.prd_uuid;
          if (newPrdUuid && this.formType() === 'FINISHED' && this.formRecipeItems().length > 0) {
            const recipePayload = this.formRecipeItems()
              .filter((r) => !!r.prd_uuid_supply && r.quantityPerUnit > 0)
              .map((r) => ({
                prd_uuid_supply: r.prd_uuid_supply,
                prdbom_quantityperunit: Number(r.quantityPerUnit)
              }));

            this._productBomService.setFullRecipe(cmpUuid, newPrdUuid, recipePayload).subscribe({
              next: () => {
                this.isSaving.set(false);
                this.successMessage.set(`Producto "${payload.prd_name}" y receta dados de alta exitosamente.`);
                this.closeModal();
                this.loadData();
              },
              error: () => {
                this.isSaving.set(false);
                this.successMessage.set(`Producto "${payload.prd_name}" dado de alta exitosamente.`);
                this.closeModal();
                this.loadData();
              }
            });
          } else {
            this.isSaving.set(false);
            this.successMessage.set(`Producto "${payload.prd_name}" dado de alta exitosamente.`);
            this.closeModal();
            this.loadData();
          }
        },
        error: (err) => {
          this.isSaving.set(false);
          console.error('Error al dar de alta producto:', err);
          this.errorMessage.set(
            err.error?.error || err.error?.message || 'Error al dar de alta el producto.'
          );
        }
      });
    }
  }

  /**
   * Cambia el estado activo/inactivo de un producto.
   */
  public toggleProductActive(product: ProductInterface): void {
    if (!this.isOwner()) return;
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    const newStatus = !product.prd_active;

    this._productService
      .updateProduct(cmpUuid, product.prd_uuid, { prd_active: newStatus })
      .subscribe({
        next: () => {
          this.products.update((list) =>
            list.map((p) => (p.prd_uuid === product.prd_uuid ? { ...p, prd_active: newStatus } : p))
          );
          this.successMessage.set(
            `Producto "${product.prd_name}" ${newStatus ? 'activado' : 'desactivado'}.`
          );
        },
        error: (err) => {
          console.error('Error al cambiar estado de producto:', err);
          this.errorMessage.set(
            err.error?.error || err.error?.message || 'No se pudo actualizar el estado del producto.'
          );
        }
      });
  }

  /**
   * Elimina un producto.
   */
  public deleteProduct(product: ProductInterface): void {
    if (!this.isOwner()) return;
    if (!confirm(`¿Estás seguro de eliminar el producto "${product.prd_name}"?`)) return;

    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    this._productService.deleteProduct(cmpUuid, product.prd_uuid).subscribe({
      next: () => {
        this.products.update((list) => list.filter((p) => p.prd_uuid !== product.prd_uuid));
        this.successMessage.set(`Producto "${product.prd_name}" eliminado.`);
      },
      error: (err) => {
        console.error('Error al eliminar producto:', err);
        this.errorMessage.set(
          err.error?.error ||
            err.error?.message ||
            'No se pudo eliminar el producto (puede contener registros asociados).'
        );
      }
    });
  }

  // ==========================================
  // GESTIÓN DE VARIANTES DE PRODUCTO
  // ==========================================

  public openVariantsModal(product: ProductInterface): void {
    this.selectedProductForVariants.set(product);
    this.variantFormColor.set('');
    this.variantFormSize.set('');
    this.variantFormFinish.set('Sin pintar');
    this.variantFormSku.set('');
    this.isVariantsModalOpen.set(true);
    this.loadVariants(product.prd_uuid);
  }

  public closeVariantsModal(): void {
    this.isVariantsModalOpen.set(false);
    this.selectedProductForVariants.set(null);
  }

  public loadVariants(prdUuid: string): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    this.isLoadingVariants.set(true);
    this._productVariantsService.getVariantsByProduct(cmpUuid, prdUuid).subscribe({
      next: (res) => {
        this.productVariants.set(res?.data || []);
        this.isLoadingVariants.set(false);
      },
      error: (err) => {
        console.error('Error al cargar variantes:', err);
        this.isLoadingVariants.set(false);
      }
    });
  }

  public saveVariant(): void {
    const prod = this.selectedProductForVariants();
    if (!prod) return;
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';

    if (!this.variantFormColor().trim() && !this.variantFormSize().trim()) {
      alert('Ingresá al menos un color o tamaño para la variante.');
      return;
    }

    this.isSavingVariant.set(true);
    this._productVariantsService.createVariant({
      cmp_uuid: cmpUuid,
      prd_uuid: prod.prd_uuid,
      prdv_color: this.variantFormColor().trim() || null,
      prdv_size: this.variantFormSize().trim() || null,
      prdv_finish: this.variantFormFinish().trim() || null,
      prdv_sku: this.variantFormSku().trim() || null
    }).subscribe({
      next: () => {
        this.isSavingVariant.set(false);
        this.variantFormColor.set('');
        this.variantFormSize.set('');
        this.variantFormSku.set('');
        this.loadVariants(prod.prd_uuid);
      },
      error: (err) => {
        console.error('Error al guardar variante:', err);
        alert(err.error?.error || 'No se pudo guardar la variante.');
        this.isSavingVariant.set(false);
      }
    });
  }

  public deleteVariant(prdvUuid: string): void {
    if (!confirm('¿Eliminar esta variante?')) return;
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    this._productVariantsService.deleteVariant(cmpUuid, prdvUuid).subscribe({
      next: () => {
        const prod = this.selectedProductForVariants();
        if (prod) this.loadVariants(prod.prd_uuid);
      },
      error: (err) => {
        console.error('Error al eliminar variante:', err);
        alert(err.error?.error || 'No se pudo eliminar la variante.');
      }
    });
  }

  // ==========================================
  // GESTIÓN DE COSTEO Y OPERACIONES
  // ==========================================

  public openCostingModal(product: ProductInterface, variant: ProductVariantInterface | null = null): void {
    this.selectedProductForCosting.set(product);
    this.selectedVariantForCosting.set(variant);
    this.showAdvancedCosting.set(false);
    this.isCostingModalOpen.set(true);
    this.loadCostingAndOperations(product.prd_uuid, variant?.prdv_uuid || null);
  }

  public closeCostingModal(): void {
    this.isCostingModalOpen.set(false);
    this.selectedProductForCosting.set(null);
    this.selectedVariantForCosting.set(null);
    this.costingData.set(null);
    this.costingBreakdown.set(null);
  }

  public loadCostingAndOperations(prdUuid: string, prdvUuid: string | null = null): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    this.isLoadingCosting.set(true);

    this._machineService.getMachines(cmpUuid).subscribe({
      next: (res) => {
        const list = Array.isArray(res) ? res : res?.data || [];
        this.availableMachines.set(list);
      }
    });

    const opsRequest$ = prdvUuid
      ? this._productOperationsService.getOperationsByVariant(cmpUuid, prdvUuid)
      : this._productOperationsService.getOperationsByProduct(cmpUuid, prdUuid);

    opsRequest$.subscribe({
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
  }

  public addOperation(): void {
    const prod = this.selectedProductForCosting();
    if (!prod) return;
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    const prdvUuid = this.selectedVariantForCosting()?.prdv_uuid || null;

    if (!this.opFormName().trim()) {
      alert('Ingresá el nombre de la operación.');
      return;
    }

    const newOp: RoutingStepInput = {
      prdo_stepnumber: this.opFormStep(),
      prdo_name: this.opFormName().trim(),
      prdo_resourcecategory: this.opFormCategory(),
      mch_uuid: this.opFormMachineUuid() || null,
      prdv_uuid: prdvUuid,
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

    this._productOperationsService.setRoutingSteps(cmpUuid, prod.prd_uuid, currentSteps).subscribe({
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
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    this._productOperationsService.deleteOperation(cmpUuid, prdoUuid).subscribe({
      next: () => {
        const prod = this.selectedProductForCosting();
        const prdvUuid = this.selectedVariantForCosting()?.prdv_uuid || null;
        if (prod) {
          this.loadCostingAndOperations(prod.prd_uuid, prdvUuid);
          this.recalculateCosting();
        }
      },
      error: (err) => console.error('Error al eliminar operación:', err)
    });
  }

  public recalculateCosting(): void {
    const prod = this.selectedProductForCosting();
    if (!prod) return;
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    const prdvUuid = this.selectedVariantForCosting()?.prdv_uuid || null;

    this.isCalculatingCosting.set(true);
    this._productCostingService.calculateCosting(cmpUuid, prod.prd_uuid, prdvUuid).subscribe({
      next: (res) => {
        this.isCalculatingCosting.set(false);
        this.costingData.set(res?.data?.costing || null);
        this.costingBreakdown.set(res?.data?.breakdown || null);
      },
      error: (err) => {
        console.error('Error al calcular escandallo:', err);
        alert(err.error?.error || 'No se pudo recalcular el escandallo de costos.');
        this.isCalculatingCosting.set(false);
      }
    });
  }

  // ==========================================
  // GESTIÓN DE PARÁMETROS DE COSTO DE EMPRESA
  // ==========================================

  public openCostParamsModal(): void {
    this.isCostParamsModalOpen.set(true);
    this.loadCostParameters();
  }

  public closeCostParamsModal(): void {
    this.isCostParamsModalOpen.set(false);
  }

  public loadCostParameters(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    this.isLoadingCostParams.set(true);
    this._costParametersService.getParameters(cmpUuid).subscribe({
      next: (res) => {
        this.costParameters.set(res?.data || []);
        this.isLoadingCostParams.set(false);
      },
      error: (err) => {
        console.error('Error al cargar parámetros:', err);
        this.isLoadingCostParams.set(false);
      }
    });
  }

  public saveCostParameter(): void {
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    if (!this.paramFormKey().trim() || !this.paramFormLabel().trim()) {
      alert('Ingresá la clave y etiqueta del parámetro.');
      return;
    }

    this.isSavingCostParam.set(true);
    this._costParametersService.upsertParameter({
      cmp_uuid: cmpUuid,
      cmpc_key: this.paramFormKey().trim(),
      cmpc_label: this.paramFormLabel().trim(),
      cmpc_category: this.paramFormCategory(),
      cmpc_value: Number(this.paramFormValue()) || 0,
      cmpc_unit: this.paramFormUnit().trim() || null
    }).subscribe({
      next: () => {
        this.isSavingCostParam.set(false);
        this.paramFormKey.set('');
        this.paramFormLabel.set('');
        this.paramFormValue.set(0);
        this.loadCostParameters();
      },
      error: (err) => {
        console.error('Error al guardar parámetro:', err);
        alert(err.error?.error || 'No se pudo guardar el parámetro.');
        this.isSavingCostParam.set(false);
      }
    });
  }

  public deleteCostParameter(cmpcUuid: string): void {
    if (!confirm('¿Eliminar este parámetro de costo?')) return;
    const cmpUuid = this._companyContext.activeCompany()?.cmp_uuid || 'cmp-ats-001';
    this._costParametersService.deleteParameter(cmpUuid, cmpcUuid).subscribe({
      next: () => this.loadCostParameters(),
      error: (err) => console.error('Error al eliminar parámetro:', err)
    });
  }
}
