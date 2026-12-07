package usecase

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/credits"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/creditamt"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// QuoteInput asks what a service item would take of a unit: the unit (by
// uuid or barcode), the vehicle (a car model, or the vehicle of an
// existing service) and the selected parts.
type QuoteInput struct {
	UnitUUID     *uuid.UUID `json:"unit_uuid"`
	Barcode      *string    `json:"barcode"`
	CarModelUUID *uuid.UUID `json:"car_model_uuid"`
	CarBrandUUID *uuid.UUID `json:"car_brand_uuid"`
	ServiceUUID  *uuid.UUID `json:"service_uuid"`
	Parts        []string   `json:"parts"`
}

// QuoteView is the credit summary of a service item: the required credits
// (N), the unit's remaining credits (R), the tolerance level (ok, yellow,
// orange, red), what would be charged and how each part resolved.
// CreditUnit is false for a unit that carries no credits (roll, fixed
// barcode): it is used by meters / pieces and the level is ok.
type QuoteView struct {
	CreditUnit bool                 `json:"credit_unit"`
	Required   creditamt.Amount     `json:"required"`
	Remaining  creditamt.Amount     `json:"remaining"`
	Charged    creditamt.Amount     `json:"charged"`
	Level      string               `json:"level"`
	Legacy     bool                 `json:"legacy"`
	Parts      []credits.PartCredit `json:"parts"`
}

// Quote previews the credits a service item would take (the same
// resolution and tolerance as adding the item).
func (s *Service) Quote(ctx context.Context, c Caller, in QuoteInput) (QuoteView, error) {
	unit, err := s.quoteUnit(ctx, c, in)
	if err != nil {
		return QuoteView{}, err
	}
	veh, err := s.quoteVehicle(ctx, c, in)
	if err != nil {
		return QuoteView{}, err
	}
	parts := make([]string, 0, len(in.Parts))
	for _, p := range in.Parts {
		if p = strings.TrimSpace(p); p != "" && len(p) <= 100 {
			parts = append(parts, p)
		}
	}
	res, err := credits.ResolveFor(ctx, s.q, c.BrandID, unit.ProductID, veh, parts)
	if err != nil {
		return QuoteView{}, err
	}
	out := QuoteView{Required: res.Required, Legacy: res.Legacy, Parts: res.Parts, Level: credits.LevelOK}
	bal, ok, err := credits.Get(ctx, s.q, unit)
	if err != nil {
		return QuoteView{}, err
	}
	if !ok {
		out.Required, out.Charged = 0, 0
		return out, nil
	}
	tol, err := credits.LoadTolerance(ctx, s.q, c.BrandID)
	if err != nil {
		return QuoteView{}, err
	}
	out.CreditUnit, out.Remaining = true, bal.Remaining
	out.Charged, out.Level = credits.Evaluate(res.Required, bal.Remaining, tol)
	return out, nil
}

func (s *Service) quoteUnit(ctx context.Context, c Caller, in QuoteInput) (db.Unit, error) {
	switch {
	case in.UnitUUID != nil:
		u, err := s.q.GetUnitByUUID(ctx, *in.UnitUUID)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && u.BrandID != c.BrandID) {
			return db.Unit{}, ErrNotFound
		}
		if err != nil {
			return db.Unit{}, fmt.Errorf("creditrules: unit: %w", err)
		}
		return u, nil
	case in.Barcode != nil && strings.TrimSpace(*in.Barcode) != "":
		u, err := s.q.GetUnitByBarcode(ctx, db.GetUnitByBarcodeParams{BrandID: c.BrandID, Barcode: strings.TrimSpace(*in.Barcode)})
		if errors.Is(err, pgx.ErrNoRows) {
			return db.Unit{}, ErrNotFound
		}
		if err != nil {
			return db.Unit{}, fmt.Errorf("creditrules: unit: %w", err)
		}
		return u, nil
	}
	return db.Unit{}, invalid("unit_uuid", "unit_uuid or barcode is required")
}

func (s *Service) quoteVehicle(ctx context.Context, c Caller, in QuoteInput) (credits.Vehicle, error) {
	switch {
	case in.CarModelUUID != nil:
		m, err := s.q.GetCarModelForCredit(ctx, *in.CarModelUUID)
		if errors.Is(err, pgx.ErrNoRows) {
			return credits.Vehicle{}, invalid("car_model_uuid", "car model not found")
		}
		if err != nil {
			return credits.Vehicle{}, fmt.Errorf("creditrules: car model: %w", err)
		}
		return credits.Vehicle{CarBrandID: m.CarBrandID, CarModelID: m.ID}, nil
	case in.ServiceUUID != nil:
		svc, err := s.q.GetServiceByUUID(ctx, db.GetServiceByUUIDParams{Uuid: *in.ServiceUUID, BrandID: c.BrandID})
		if errors.Is(err, pgx.ErrNoRows) {
			return credits.Vehicle{}, ErrNotFound
		}
		if err != nil {
			return credits.Vehicle{}, fmt.Errorf("creditrules: service: %w", err)
		}
		return credits.Vehicle{CarBrandID: svc.CarBrandID, CarModelID: svc.CarModelID}, nil
	case in.CarBrandUUID != nil:
		id, err := s.q.GetCarBrandIDByUUID(ctx, *in.CarBrandUUID)
		if errors.Is(err, pgx.ErrNoRows) {
			return credits.Vehicle{}, invalid("car_brand_uuid", "car brand not found")
		}
		if err != nil {
			return credits.Vehicle{}, fmt.Errorf("creditrules: car brand: %w", err)
		}
		return credits.Vehicle{CarBrandID: id}, nil
	}
	// No vehicle yet: only the default rules apply.
	return credits.Vehicle{}, nil
}
