import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ProductVariants } from './product-variants';

describe('ProductVariants', () => {
  let component: ProductVariants;
  let fixture: ComponentFixture<ProductVariants>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProductVariants],
    }).compileComponents();

    fixture = TestBed.createComponent(ProductVariants);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
