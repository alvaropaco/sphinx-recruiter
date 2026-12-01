import assert from 'node:assert/strict';
import pg from 'pg';

const legacy = '00000000-0000-4000-8000-000000000001';
export async function verifyCompanyScope(owner, runtimeUrl) {
  const runtime = new pg.Client({ connectionString: runtimeUrl });
  const { rows: [other] } = await owner.query("INSERT INTO companies(slug,name) VALUES ('scope-fixture','Scope fixture') RETURNING id");
  try {
    await runtime.connect();
    const { rows: [role] } = await runtime.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user');
    assert.equal(role.rolsuper || role.rolbypassrls, false);
    await runtime.query('BEGIN');
    await runtime.query("SELECT set_config('sphinx.company_id',$1,true)", [legacy]);
    assert.deepEqual((await runtime.query('SELECT id FROM companies')).rows,[{id:legacy}]);
    assert.equal((await runtime.query('UPDATE companies SET name=name WHERE id=$1', [other.id])).rowCount, 0);
    await runtime.query('COMMIT');
    assert.equal((await runtime.query('SELECT id FROM companies')).rowCount, 0);
    await runtime.query('BEGIN');
    await runtime.query("SELECT set_config('sphinx.company_id',$1,true)", [other.id]);
    assert.deepEqual((await runtime.query('SELECT id FROM companies')).rows, [{ id: other.id }]);
    await runtime.query('ROLLBACK');
    assert.equal((await runtime.query('SELECT id FROM companies')).rowCount, 0);
  } finally {
    await runtime.end();
    await owner.query('DELETE FROM companies WHERE id=$1', [other.id]);
  }
}
