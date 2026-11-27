import { TestBed } from '@angular/core/testing';
import { ProductCosting } from './product-costing';

describe('ProductCosting', () => {
  let service: ProductCosting;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ProductCosting);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
