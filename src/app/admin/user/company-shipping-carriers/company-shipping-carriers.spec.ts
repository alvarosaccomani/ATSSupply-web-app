import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CompanyShippingCarriers } from './company-shipping-carriers';

describe('CompanyShippingCarriers', () => {
  let component: CompanyShippingCarriers;
  let fixture: ComponentFixture<CompanyShippingCarriers>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CompanyShippingCarriers],
    }).compileComponents();

    fixture = TestBed.createComponent(CompanyShippingCarriers);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
