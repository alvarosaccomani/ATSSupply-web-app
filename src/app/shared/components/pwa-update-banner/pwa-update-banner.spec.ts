import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PwaUpdateBanner } from './pwa-update-banner';

describe('PwaUpdateBanner', () => {
  let component: PwaUpdateBanner;
  let fixture: ComponentFixture<PwaUpdateBanner>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PwaUpdateBanner],
    }).compileComponents();

    fixture = TestBed.createComponent(PwaUpdateBanner);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
