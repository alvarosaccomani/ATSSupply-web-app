import { TestBed } from '@angular/core/testing';
import { Deposits } from './deposits';

describe('Deposits', () => {
  let service: Deposits;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(Deposits);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
