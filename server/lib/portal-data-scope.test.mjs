import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { applyPortalOrdersScope, applyPortalShipmentsScope } from './portal-data-scope.mjs';

// The db config refuses to load without a URL; nothing here ever connects.
vi.hoisted(() => {
  process.env.DATABASE_URL ||= 'postgresql://unused:unused@127.0.0.1:1/unused';
});

const knex = createRequire(import.meta.url)('knex');
// No connection: these tests only build SQL, so any accidental execution throws.
const db = knex({ client: 'pg' });

describe('portal data scopes', () => {
  it.each(['retail', 'operations', 'sales_rep'])('returns an unexecuted orders query for %s', async (role) => {
    const { query } = await applyPortalOrdersScope(db('sales_orders'), db, 't1', { role, userId: 7 });
    expect(() => query.clone().orderBy('created_at').toString()).not.toThrow();
  });

  it('limits sales rep orders to their own and assigned accounts', async () => {
    const { query } = await applyPortalOrdersScope(db('sales_orders'), db, 't1', { role: 'sales_rep', userId: 7 });
    const sql = query.toString();
    expect(sql).toContain('"sales_orders"."created_by" = 7');
    expect(sql).not.toContain('sales_orders.sales_rep');
    expect(sql).toContain('select "id" from "accounts"');
    expect(sql).toContain('select "linked_account_id" from "team_members"');
  });

  it('does not expose customer orders or shipments to partner roles', async () => {
    const orders = await applyPortalOrdersScope(db('sales_orders'), db, 't1', { role: 'manufacturer' });
    const inbound = await applyPortalShipmentsScope(db('shipments'), db, 't1', { role: 'manufacturer' });
    const dist = await applyPortalShipmentsScope(db('shipments'), db, 't1', { role: 'distributor' });
    expect(orders.query.toString()).toContain('1 = 0');
    expect(inbound.query.toString()).toContain(`"order_type" = 'purchase_order'`);
    expect(dist.query.toString()).toContain('1 = 0');
  });

  it('hides everything from an unlinked retail user', async () => {
    const orders = await applyPortalOrdersScope(db('sales_orders'), db, 't1', { role: 'retail' });
    const shipments = await applyPortalShipmentsScope(db('shipments'), db, 't1', { role: 'retail' });
    expect(orders.query.toString()).toContain('1 = 0');
    expect(shipments.query.toString()).toContain('1 = 0');
  });
});
