import { TestBed } from '@angular/core/testing';
import { ProductOperations } from './product-operations';

describe('ProductOperations', () => {
  let service: ProductOperations;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ProductOperations);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
