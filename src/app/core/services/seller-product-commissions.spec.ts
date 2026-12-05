import { TestBed } from '@angular/core/testing';
import { SellerProductCommissions } from './seller-product-commissions';

describe('SellerProductCommissions', () => {
  let service: SellerProductCommissions;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SellerProductCommissions);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
