import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CustomerSearchSelect } from './customer-search-select';

describe('CustomerSearchSelect', () => {
  let component: CustomerSearchSelect;
  let fixture: ComponentFixture<CustomerSearchSelect>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CustomerSearchSelect],
    }).compileComponents();

    fixture = TestBed.createComponent(CustomerSearchSelect);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
