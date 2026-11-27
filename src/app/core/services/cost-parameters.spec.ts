import { TestBed } from '@angular/core/testing';
import { CostParameters } from './cost-parameters';

describe('CostParameters', () => {
  let service: CostParameters;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(CostParameters);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
