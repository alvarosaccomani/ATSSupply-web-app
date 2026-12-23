import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CostParameters } from './cost-parameters';

describe('CostParameters', () => {
  let component: CostParameters;
  let fixture: ComponentFixture<CostParameters>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CostParameters],
    }).compileComponents();

    fixture = TestBed.createComponent(CostParameters);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
