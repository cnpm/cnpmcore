import assert from 'node:assert/strict';

import type { Application } from 'egg';

import CnpmcoreAppHook from '../app.ts';

describe('test/app.test.ts', () => {
  describe('configDidLoad()', () => {
    // a stub, because the constructor resets app.binaryHTML of the application it gets
    const createHook = (hookAllowedCIDRs: string[]) =>
      new CnpmcoreAppHook({ config: { cnpmcore: { hookAllowedCIDRs } } } as unknown as Application);

    it('should accept valid hookAllowedCIDRs', () => {
      createHook([]).configDidLoad();
      createHook(['10.10.0.0/16', 'fd00:1::/32']).configDidLoad();
    });

    it('should fail to boot on a malformed hookAllowedCIDRs entry', () => {
      assert.throws(
        () => createHook(['10.10.0.0/16', '10.0.0.0/33']).configDidLoad(),
        /invalid config\.cnpmcore\.hookAllowedCIDRs entry: "10\.0\.0\.0\/33"/,
      );
    });
  });
});
