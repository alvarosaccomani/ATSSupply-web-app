import { TestBed } from '@angular/core/testing';
import { MobileNavPreferences } from './mobile-nav-preferences';

describe('MobileNavPreferences', () => {
  let service: MobileNavPreferences;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(MobileNavPreferences);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
