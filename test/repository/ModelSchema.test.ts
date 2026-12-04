import assert from 'node:assert/strict';

import { ModelMetadataUtil } from 'egg/orm';

import { Bone } from '../../app/repository/util/leoric.ts';

describe('test/repository/ModelSchema.test.ts', () => {
  it('should map every model attribute to a migrated column without shadowing its accessor', () => {
    const models = Object.values(Bone.models);
    assert.ok(models.length > 0, 'Expected registered Leoric models');
    for (const Model of models) {
      const metadata = ModelMetadataUtil.getModelMetadata(Model);
      assert.ok(metadata, `Missing metadata for ${Model.name}`);
      const instance = new Model();
      const columns = new Set(Model.columns.map((column) => column.columnName));
      for (const { propertyName, attributeName } of metadata.attributes) {
        const field = `${Model.name}.${propertyName}`;
        assert.ok(!Object.hasOwn(instance, propertyName), `Use declare on ${field} to preserve the Leoric accessor`);
        assert.ok(columns.has(attributeName), `Missing column ${metadata.tableName}.${attributeName} for ${field}`);
      }
    }
  });
});
