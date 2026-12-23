"""Read-only consistency audit. A nonzero exit indicates mismatched postings."""

from core import initialize, pool


def discrepancies(db):
    # Derive expected postings from business records and compare both directions.
    return db.execute("""
        WITH expected AS (
            SELECT 'capture' AS kind,id AS source,merchant,currency,captured AS delta
            FROM payments WHERE captured_at IS NOT NULL
            UNION ALL
            SELECT 'refund',r.id,p.merchant,p.currency,-r.amount
            FROM refunds r JOIN payments p ON p.id=r.payment_id
            UNION ALL
            SELECT 'dispute',d.ref,p.merchant,p.currency,-d.amount
            FROM disputes d JOIN payments p ON p.id=d.payment_id WHERE d.origin='sandbox'
            UNION ALL
            SELECT 'dispute_reversal',d.ref,p.merchant,p.currency,d.amount
            FROM disputes d JOIN payments p ON p.id=d.payment_id WHERE d.origin='sandbox' AND d.status='won'
            UNION ALL
            SELECT 'settlement',id,merchant,currency,-amount FROM settlements
        )
        SELECT kind,source FROM expected e FULL JOIN ledger l USING(kind,source)
        WHERE (e.merchant,e.currency,e.delta) IS DISTINCT FROM (l.merchant,l.currency,l.delta)
        UNION ALL
        SELECT 'total_refunded',p.id FROM payments p LEFT JOIN refunds r ON r.payment_id=p.id
        GROUP BY p.id HAVING p.refunded<>coalesce(sum(r.amount),0)
        UNION ALL
        SELECT 'unlinked_batch',s.id FROM settlements s LEFT JOIN settlement_payments sp
          ON sp.settlement_id=s.id WHERE sp.payment_id IS NULL
    """).fetchall()


if __name__ == "__main__":
    initialize()
    with pool.connection() as db:
        issues = discrepancies(db)
    print(f"{len(issues)} discrepancies")
    for issue in issues:
        print(issue["kind"], issue["source"])
    raise SystemExit(bool(issues))
