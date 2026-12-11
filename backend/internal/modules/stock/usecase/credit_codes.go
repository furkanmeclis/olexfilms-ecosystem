package usecase

// Platform super admin "Kod kredisi" (2026-12-11): look a barcode up and
// set its remaining credits. Every migrated code stays used; when the
// super admin gives a used code credits, it goes back to its holder's
// stock (available) so the dealer can select it again.

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/credits"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/ledger"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/activity"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/creditamt"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/outbox"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ActionUnitCreditsSet is the activity action of a credit set.
const ActionUnitCreditsSet = "stock.unit_credits_set"

// ErrCreditCodeState: the unit is neither in stock nor used in a service
// (in transit, in the trash, not yet entered), so its credits are not set
// here.
var ErrCreditCodeState = errors.New("stock: the code is not in stock or used in a service")

// CreditCode is one unit carrying the looked up barcode.
type CreditCode struct {
	UnitUUID   uuid.UUID         `json:"unit_uuid"`
	Barcode    string            `json:"barcode"`
	SKU        string            `json:"sku"`
	Product    string            `json:"product"`
	Brand      string            `json:"brand"`
	Status     string            `json:"status"`
	Holder     string            `json:"holder"`
	ServiceNo  string            `json:"service_no,omitempty"`
	Carries    bool              `json:"carries_credits"`
	Total      *creditamt.Amount `json:"credits_total"`
	Remaining  *creditamt.Amount `json:"credits_remaining"`
	UsedCount  int32             `json:"used_count"`
	Reopenable bool              `json:"reopened_on_set"`
}

// WithOutbox sets the outbox of the ledger return a credit set writes.
func (s *UnitCredits) WithOutbox(out outbox.Enqueuer) *UnitCredits {
	s.out = out
	return s
}

// CreditCodes looks the barcode up in every brand.
func (s *UnitCredits) CreditCodes(ctx context.Context, barcode string) ([]CreditCode, error) {
	barcode = strings.TrimSpace(barcode)
	if barcode == "" {
		return []CreditCode{}, nil
	}
	rows, err := s.q.ListCreditCodeLookup(ctx, barcode)
	if err != nil {
		return nil, fmt.Errorf("stock: credit codes: %w", err)
	}
	out := make([]CreditCode, 0, len(rows))
	for _, r := range rows {
		u, err := s.q.GetUnitByUUID(ctx, r.Uuid)
		if err != nil {
			return nil, fmt.Errorf("stock: unit: %w", err)
		}
		carries, err := credits.Carries(ctx, s.q, u)
		if err != nil && !errors.Is(err, credits.ErrNotApplicable) {
			return nil, err
		}
		c := CreditCode{
			UnitUUID: r.Uuid, Barcode: r.Barcode, SKU: r.Sku, Product: r.ProductName, Brand: r.BrandName,
			Status: r.StateStatus, Holder: r.HolderName, ServiceNo: r.ServiceNo, Carries: carries,
			UsedCount:  r.UsedCount.Int32,
			Reopenable: r.StateStatus == string(ledger.StatusUsed) && r.OwnerType == string(ledger.OwnerService),
		}
		if r.CreditsTotal.Valid {
			t, rem := creditamt.Of(r.CreditsTotal), creditamt.Of(r.CreditsRemaining)
			c.Total, c.Remaining = &t, &rem
		}
		out = append(out, c)
	}
	return out, nil
}

// SetCreditsInput: the remaining credits the unit gets.
type SetCreditsInput struct {
	Credits creditamt.Amount
	ActorID *int64
	Meta    activity.Meta
}

// SetCredits makes the unit's remaining credits exactly in.Credits (a
// credit movement and an activity row). A used unit (consumed in a
// service) given credits goes back to its holder's stock with a ledger
// return; a unit in stock keeps its place.
func (s *UnitCredits) SetCredits(ctx context.Context, unitUUID uuid.UUID, in SetCreditsInput) (CreditCode, error) {
	if in.Credits < 0 || in.Credits > credits.MaxAmount {
		return CreditCode{}, &ValidationError{Field: "credits", Message: fmt.Sprintf("must be between 0 and %d", credits.MaxCredits)}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return CreditCode{}, fmt.Errorf("stock: begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := s.q.WithTx(tx)
	u, err := q.GetUnitByUUID(ctx, unitUUID)
	if errors.Is(err, pgx.ErrNoRows) {
		return CreditCode{}, ErrNotFound
	}
	if err != nil {
		return CreditCode{}, fmt.Errorf("stock: unit: %w", err)
	}
	if u, err = q.LockUnit(ctx, u.ID); err != nil {
		return CreditCode{}, fmt.Errorf("stock: lock unit: %w", err)
	}
	if ok, err := credits.Carries(ctx, q, u); err != nil {
		return CreditCode{}, err
	} else if !ok {
		return CreditCode{}, ErrCreditsNotApplicable
	}
	st, err := q.GetUnitCurrentState(ctx, u.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return CreditCode{}, ErrCreditCodeState
	}
	if err != nil {
		return CreditCode{}, fmt.Errorf("stock: unit state: %w", err)
	}
	inStock := st.Status == string(ledger.StatusAvailable) || st.Status == string(ledger.StatusPlaced)
	used := st.Status == string(ledger.StatusUsed) && st.OwnerType == string(ledger.OwnerService)
	if !inStock && !used {
		return CreditCode{}, ErrCreditCodeState
	}
	b, err := credits.Set(ctx, q, u, credits.Actor{OrgID: st.HolderOrgID, UserID: in.ActorID}, in.Credits,
		"platform super admin: remaining credits set")
	if err != nil {
		return CreditCode{}, err
	}
	reopened := false
	if used && in.Credits > 0 {
		from := ledger.Owner{Type: ledger.OwnerService, ID: st.OwnerID, OrgID: st.HolderOrgID}
		to := ledger.Owner{Type: ledger.OwnerOrganization, ID: st.HolderOrgID, OrgID: st.HolderOrgID}
		if _, err := ledger.New(q, s.out).Post(ctx, tx, ledger.Movement{
			Type: ledger.TypeReturn, UnitID: u.ID, From: &from, To: &to,
			Source: "credit_set", RefType: "unit", RefID: u.ID,
			Reason: "credits set by the platform super admin; the code is usable again", ActorUserID: in.ActorID,
		}); err != nil {
			return CreditCode{}, fmt.Errorf("stock: reopen: %w", err)
		}
		reopened = true
	}
	uid := u.Uuid
	if err := activity.Write(ctx, q, in.ActorID, ActionUnitCreditsSet, "stock_units", &uid, map[string]any{
		"barcode": u.Barcode, "credits": in.Credits, "credits_total": b.Total, "credits_remaining": b.Remaining,
		"reopened": reopened, "organization_id": st.HolderOrgID, "brand_id": u.BrandID,
	}, in.Meta); err != nil {
		return CreditCode{}, fmt.Errorf("stock: audit: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return CreditCode{}, fmt.Errorf("stock: commit: %w", err)
	}
	codes, err := s.CreditCodes(ctx, u.Barcode)
	if err != nil {
		return CreditCode{}, err
	}
	for _, c := range codes {
		if c.UnitUUID == u.Uuid {
			return c, nil
		}
	}
	return CreditCode{}, ErrNotFound
}
