import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ShippingCarriers } from './shipping-carriers';

describe('ShippingCarriers', () => {
  let component: ShippingCarriers;
  let fixture: ComponentFixture<ShippingCarriers>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ShippingCarriers],
    }).compileComponents();

    fixture = TestBed.createComponent(ShippingCarriers);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
