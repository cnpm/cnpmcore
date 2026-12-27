import assert from 'node:assert/strict';

import * as tar from 'tar';

import { extractPackageJSON, formatAuthor, formatTarball, hasShrinkWrapInTgz } from '../../app/common/PackageUtil.ts';
import { TestUtil } from '../TestUtil.ts';

describe('test/common/PackageUtil.test.ts', () => {
  describe('formatTarball()', () => {
    it('should work', () => {
      assert.equal(
        formatTarball('https://r.cnpmjs.org', '', 'foo', '1.0.0'),
        'https://r.cnpmjs.org/foo/-/foo-1.0.0.tgz',
      );
      assert.equal(
        formatTarball('https://r.cnpmjs.org', '@bar', 'foo', '1.0.0'),
        'https://r.cnpmjs.org/@bar/foo/-/foo-1.0.0.tgz',
      );
    });
  });

  describe('hasShrinkWrapInTgz()', () => {
    it('should scan a tarball from a file path', async () => {
      assert.equal(await hasShrinkWrapInTgz(TestUtil.getFixtures('shrinkwrap-test/shrinkwrap-test--has.tgz')), true);
      assert.equal(
        await hasShrinkWrapInTgz(TestUtil.getFixtures('shrinkwrap-test/shrinkwrap-test--not-has.tgz')),
        false,
      );
    });

    it('should report a file read error with its cause', async () => {
      const missing = TestUtil.getFixtures('shrinkwrap-test/missing.tgz');
      await assert.rejects(hasShrinkWrapInTgz(missing), (err: Error) => {
        assert.equal(err.message, '[hasShrinkWrapInTgz] Fail to parse input file');
        assert.equal((err.cause as NodeJS.ErrnoException).code, 'ENOENT');
        return true;
      });
    });

    it('should work', async () => {
      const tgzWithShrinkWrap = await TestUtil.readFixturesFile('shrinkwrap-test/shrinkwrap-test--has.tgz');
      assert.equal(await hasShrinkWrapInTgz(tgzWithShrinkWrap), true);

      const tgzWithoutShrinkWrap = await TestUtil.readFixturesFile('shrinkwrap-test/shrinkwrap-test--not-has.tgz');
      assert.equal(await hasShrinkWrapInTgz(tgzWithoutShrinkWrap), false);

      const brokenTgz = await TestUtil.readFixturesFile('shrinkwrap-test/shrinkwrap-test--broken.tgz');
      assert.equal(await hasShrinkWrapInTgz(brokenTgz), false);

      const bigTarballUrl = 'https://r.cnpmjs.org/monaco-editor/-/monaco-editor-0.37.1.tgz';
      const bigBufferResult = await TestUtil.app.httpclient.request(bigTarballUrl, { dataType: 'buffer' });
      assert.equal(bigBufferResult.data.length, /* ~16MB */ 16_035_586);
      assert.equal(await hasShrinkWrapInTgz(bigBufferResult.data), false);
    });
  });

  describe('extractPackageJSON()', () => {
    function createTarball(...entries: tar.WriteEntry[]) {
      return Buffer.concat([...tar.createSync({ gzip: true }, entries)]);
    }

    it('should read the first package/package.json', async () => {
      const tgz = createTarball(
        new tar.WriteEntry({ path: 'package/package.json' }, '{"name":"first"}'),
        new tar.WriteEntry({ path: 'package/package.json' }, '{"name":"second"}'),
      );
      assert.deepEqual(await extractPackageJSON(tgz), { name: 'first' });
    });

    it('should reject a tarball with only a nested package.json', async () => {
      const tgz = createTarball(new tar.WriteEntry({ path: 'package/lib/package.json' }, '{}'));
      await assert.rejects(extractPackageJSON(tgz), /Error parsing package.json/);
    });

    it('should reject invalid JSON', async () => {
      const tgz = createTarball(new tar.WriteEntry({ path: 'package/package.json' }, '{'));
      await assert.rejects(extractPackageJSON(tgz), /Error parsing package.json/);
    });
  });

  describe('formatAuthor()', () => {
    it('should work', () => {
      const mockedAuthor = { name: 'cnpmcore', email: 'cnpmcore@example.com' };
      assert.equal(formatAuthor(undefined), undefined);
      assert.deepEqual(formatAuthor(mockedAuthor.name), {
        name: mockedAuthor.name,
      });
      assert.deepEqual(formatAuthor(mockedAuthor), mockedAuthor);
    });
  });
});
