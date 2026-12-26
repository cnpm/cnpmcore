import assert from 'node:assert/strict';

import { app, mock } from '@eggjs/mock/bootstrap';

import CnpmcoreAppHook from '../app.ts';

describe('test/app.test.ts', () => {
  describe('configDidLoad()', () => {
    it('should accept valid hookAllowedCIDRs', () => {
      mock(app.config.cnpmcore, 'hookAllowedCIDRs', ['10.10.0.0/16', 'fd00:1::/32']);
      new CnpmcoreAppHook(app).configDidLoad();
    });

    it('should fail to boot on a malformed hookAllowedCIDRs entry', () => {
      mock(app.config.cnpmcore, 'hookAllowedCIDRs', ['10.10.0.0/16', '10.0.0.0/33']);
      assert.throws(
        () => new CnpmcoreAppHook(app).configDidLoad(),
        /invalid config\.cnpmcore\.hookAllowedCIDRs entry: "10\.0\.0\.0\/33"/,
      );
    });
  });
});
