import { TestBed } from '@angular/core/testing';
import { ProductVariants } from './product-variants';

describe('ProductVariants', () => {
  let service: ProductVariants;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ProductVariants);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
