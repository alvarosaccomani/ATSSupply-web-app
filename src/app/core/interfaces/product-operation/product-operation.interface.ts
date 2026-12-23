import { ProductInterface } from '@interfaces/product';
import { ProductVariantInterface } from '@interfaces/product-variant';
import { MachineInterface } from '@interfaces/machine';

export type ResourceCategory = 'MACHINE' | 'MANUAL_LABOR' | 'EXTERNAL_SERVICE';

export interface ProductOperationInterface {
  cmp_uuid: string;
  prdo_uuid: string;
  prd_uuid: string;
  prdv_uuid: string | null;
  mch_uuid: string | null;
  prdo_stepnumber: number;
  prdo_name: string;
  prdo_resourcecategory: ResourceCategory | string;
  prdo_durationhours: number;
  prdo_hourlycost: number;
  prdo_fixedcost: number;
  subtotal?: number;
  prdo_createdat?: Date | string;
  prdo_updatedat?: Date | string;
  product?: ProductInterface;
  variant?: ProductVariantInterface;
  machine?: MachineInterface;
}

export interface RoutingStepInput {
  prdo_stepnumber: number;
  prdo_name: string;
  mch_uuid?: string | null;
  prdv_uuid?: string | null;
  prdo_resourcecategory?: ResourceCategory | string;
  prdo_durationhours?: number;
  prdo_hourlycost?: number;
  prdo_fixedcost?: number;
}
