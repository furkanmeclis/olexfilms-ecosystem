package usecase

// TEC-1062 decision: a recipient of the center's waiting pool (a dealer
// candidate or a retail point, organization status pending) has no member
// who signs in, so nobody would move its order to received and the K9 cari
// row would never be booked. The seller (orders.ship or orders.write) then
// receives the order on the buyer's behalf; the history row carries
// on_behalf_of_buyer. A buyer with an active member receives on its own,
// exactly as before.

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
	"github.com/jackc/pgx/v5"
)

// MetaOnBehalfOfBuyer marks a received history row written by the seller
// for the buyer.
const MetaOnBehalfOfBuyer = "on_behalf_of_buyer"

// receiveOnBehalfPerms: the seller permissions that receive for the buyer.
var receiveOnBehalfPerms = []string{rbac.PermOrdersShip, rbac.PermOrdersWrite}

// receivesOnBehalf reports whether the seller c may move o to received for
// the buyer: o is shipped or delivered and the buyer is a pending or retail
// recipient of the seller's pool without an active member.
func (s *Service) receivesOnBehalf(ctx context.Context, q *db.Queries, c Caller, o db.Order, to string) (bool, error) {
	if to != StatusReceived || partyOf(c, o) != PartySeller {
		return false, nil
	}
	if o.Status != StatusShipped && o.Status != StatusDelivered {
		return false, nil
	}
	if !slices.ContainsFunc(receiveOnBehalfPerms, c.can) {
		return false, nil
	}
	ok, err := q.IsMemberlessPoolRecipient(ctx, db.IsMemberlessPoolRecipientParams{
		RecipientOrgID: o.BuyerOrgID, CenterOrgID: o.SellerOrgID,
	})
	if err != nil {
		return false, fmt.Errorf("orders: pool recipient: %w", err)
	}
	return ok, nil
}

// withOnBehalfReceive adds received to the seller's transitions (in flow
// order) and sets ReceiveOnBehalf when the seller may receive for the buyer.
func (s *Service) withOnBehalfReceive(ctx context.Context, q *db.Queries, c Caller, o db.Order, v *OrderView) error {
	if slices.Contains(v.AvailableTransitions, StatusReceived) {
		return nil
	}
	ok, err := s.receivesOnBehalf(ctx, q, c, o, StatusReceived)
	if err != nil || !ok {
		return err
	}
	out := make([]string, 0, len(v.AvailableTransitions)+1)
	for _, st := range Statuses {
		if st == StatusReceived || slices.Contains(v.AvailableTransitions, st) {
			out = append(out, st)
		}
	}
	v.AvailableTransitions = out
	v.ReceiveOnBehalf = true
	return nil
}

// historyOnBehalf reads MetaOnBehalfOfBuyer from a history row's metadata.
func historyOnBehalf(raw []byte) bool {
	if len(raw) == 0 {
		return false
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return false
	}
	v, _ := m[MetaOnBehalfOfBuyer].(bool)
	return v
}

// MetaAutoOnDelivery marks a received history row written by the system
// when the distributor marked the order delivered (TEC-1334).
const MetaAutoOnDelivery = "auto_on_delivery"

// receivesOnDelivery reports whether o is received for the buyer as soon as
// the seller marks it delivered (TEC-1334): the seller is a distributor and
// the buyer a dealer. A dealer then holds the units (and can use them)
// without opening the order and pressing "received"; the center's orders
// keep the buyer's own receipt.
func receivesOnDelivery(ctx context.Context, q *db.Queries, o db.Order) (bool, error) {
	seller, err := q.GetOrganizationByID(ctx, o.SellerOrgID)
	if err != nil {
		return false, fmt.Errorf("orders: seller: %w", err)
	}
	if seller.Type != "distributor" {
		return false, nil
	}
	buyer, err := q.GetOrganizationByID(ctx, o.BuyerOrgID)
	if err != nil {
		return false, fmt.Errorf("orders: buyer: %w", err)
	}
	return buyer.Type == "dealer", nil
}

// receiveOnDelivery moves a just delivered order on to received for the
// buyer when receivesOnDelivery holds, in the same transaction: the
// received movements put every shipped unit into the dealer's stock, the
// cari row is booked and the history row carries on_behalf_of_buyer and
// auto_on_delivery. Otherwise o is returned unchanged.
func (s *Service) receiveOnDelivery(ctx context.Context, q *db.Queries, tx pgx.Tx, c Caller, o db.Order) (db.Order, error) {
	ok, err := receivesOnDelivery(ctx, q, o)
	if err != nil || !ok {
		return o, err
	}
	meta, err := s.receive(ctx, q, tx, c, o, nil)
	if err != nil {
		return o, err
	}
	if o, err = q.UpdateOrderStatus(ctx, db.UpdateOrderStatusParams{ID: o.ID, Status: StatusReceived}); err != nil {
		return o, err
	}
	meta[MetaOnBehalfOfBuyer] = true
	meta[MetaAutoOnDelivery] = true
	if err := s.receipts.OrderReceived(ctx, tx, q, o, actorOf(c)); err != nil {
		return o, err
	}
	if err := s.history(ctx, q, o, StatusDelivered, StatusReceived, c, nil, meta); err != nil {
		return o, err
	}
	notice, err := s.statusNotice(ctx, q, o, StatusReceived, c)
	if err != nil {
		return o, err
	}
	if err := s.emitWith(ctx, tx, eventFor(StatusReceived), o, StatusDelivered, c, notice); err != nil {
		return o, err
	}
	return o, nil
}
