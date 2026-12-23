import { TestBed } from '@angular/core/testing';
import { CompanyShippingCarriers } from './company-shipping-carriers';

describe('CompanyShippingCarriers', () => {
  let service: CompanyShippingCarriers;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(CompanyShippingCarriers);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
