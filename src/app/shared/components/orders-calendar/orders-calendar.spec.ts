import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OrdersCalendar } from './orders-calendar';

describe('OrdersCalendar', () => {
  let component: OrdersCalendar;
  let fixture: ComponentFixture<OrdersCalendar>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OrdersCalendar],
    }).compileComponents();

    fixture = TestBed.createComponent(OrdersCalendar);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
