// Package legacycredits reopens the migrated units the legacy hub would
// still let a dealer use (feedback 2026-12-11).
//
// The legacy hub kept no usage counter and let a used unit be selected in
// another service, but the migration opened every used unit with no credit
// left. Run gives each such serial piece its credits back (total − legacy
// uses), returns it from the service to the holding organization's stock
// (available) and flags the balance as a legacy estimate for the center to
// review. Units used as often as their credits stay used. Every unit is
// one transaction and idempotent.
package legacycredits

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/credits"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/ledger"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/creditamt"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/outbox"
)

// TxBeginner opens a transaction (*pgxpool.Pool, or a pgx.Tx in tests).
type TxBeginner interface {
	Begin(ctx context.Context) (pgx.Tx, error)
}

// Report counts what Run did (or would do).
type Report struct {
	Candidates int
	Reopened   int
	Credits    creditamt.Amount
	Failed     []string
}

// Run reopens every candidate; apply false rolls each transaction back.
func Run(ctx context.Context, pool TxBeginner, q *db.Queries, out outbox.Enqueuer, apply bool) (Report, error) {
	rows, err := q.ListLegacyCreditReopenCandidates(ctx)
	if err != nil {
		return Report{}, fmt.Errorf("legacy credits: candidates: %w", err)
	}
	r := Report{Candidates: len(rows)}
	for _, c := range rows {
		got, err := reopen(ctx, pool, q, out, c, apply)
		if err != nil {
			r.Failed = append(r.Failed, fmt.Sprintf("%s: %v", c.Barcode, err))
			continue
		}
		r.Reopened++
		r.Credits += got
	}
	return r, nil
}

func reopen(ctx context.Context, pool TxBeginner, q *db.Queries, out outbox.Enqueuer,
	c db.ListLegacyCreditReopenCandidatesRow, apply bool) (creditamt.Amount, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	qt := q.WithTx(tx)
	unit, err := qt.LockUnit(ctx, c.UnitID)
	if err != nil {
		return 0, fmt.Errorf("lock unit: %w", err)
	}
	from := ledger.Owner{Type: ledger.OwnerService, ID: c.ServiceID, OrgID: c.HolderOrgID}
	to := ledger.Owner{Type: ledger.OwnerOrganization, ID: c.HolderOrgID, OrgID: c.HolderOrgID}
	if _, err := ledger.New(qt, out).Post(ctx, tx, ledger.Movement{
		Type: ledger.TypeReturn, UnitID: unit.ID, From: &from, To: &to,
		Source: "legacy_credits", RefType: "unit", RefID: unit.ID,
		Reason:   "legacy unit reopened: the legacy hub allowed it to be used again",
		Metadata: map[string]any{"legacy_estimate": true},
	}); err != nil {
		return 0, fmt.Errorf("return: %w", err)
	}
	before := creditamt.Of(c.CreditsRemaining)
	b, err := credits.RestoreLegacy(ctx, qt, unit, credits.Actor{OrgID: c.HolderOrgID})
	if err != nil {
		return 0, err
	}
	if !apply {
		return b.Remaining - before, nil
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return b.Remaining - before, nil
}

var _ TxBeginner = (*pgxpool.Pool)(nil)
