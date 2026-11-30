import { ProductInterface } from '@interfaces/product';
import { ProductVariantInterface } from '@interfaces/product-variant';

export interface ProductCostingInterface {
  cmp_uuid: string;
  prdc_uuid: string;
  prd_uuid: string;
  prdv_uuid: string | null;
  prdc_materialscost: number;
  prdc_operationscost: number;
  prdc_overheadcost: number;
  prdc_totalcost: number;
  prdc_lastcalculatedat?: Date | string;
  prdc_createdat?: Date | string;
  prdc_updatedat?: Date | string;
  product?: ProductInterface;
  variant?: ProductVariantInterface;
}

export interface CalculatedCostBreakdown {
  materialsCost: number;
  operationsCost: number;
  overheadCost: number;
  totalCost: number;
  materialsDetail?: Array<{
    prd_uuid_supply: string;
    supply_name: string;
    quantity: number;
    unit_price: number;
    subtotal: number;
  }>;
  operationsDetail?: Array<{
    prdo_stepnumber: number;
    operation_name: string;
    duration_hours: number;
    hourly_cost: number;
    fixed_cost: number;
    subtotal: number;
  }>;
}

export interface CostCalculationResult {
  costing: ProductCostingInterface;
  breakdown: CalculatedCostBreakdown;
}
