import { TestBed } from '@angular/core/testing';
import { ShippingCarriers } from './shipping-carriers';

describe('ShippingCarriers', () => {
  let service: ShippingCarriers;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ShippingCarriers);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
