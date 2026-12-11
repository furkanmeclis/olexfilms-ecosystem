package usecase

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/events"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// Service full edit (2026-12-11, Hüseyin's request, migration 000216): the
// platform super admin (services.full_edit) edits a service like the legacy
// panel did, in any status: the number, the vehicle (and so the customer),
// plate, km, package, notes, VIN, the performer, the start and completion
// dates and the warranty period of its warranties. The dealer is not
// editable (the organization is part of the keys of the linked rows and of
// the stock ledger). Items of a completed service are corrected with
// CorrectConsumption (no time window, the warranty is voided). Every change
// is written to the status log with the old and new values and a reason.

// MaxFullEditReasonLength bounds the reason of a full edit.
const MaxFullEditReasonLength = 1000

// FullEditInput holds the fields to change; nil leaves a field as is. A
// pointer to an empty string clears an optional text field.
type FullEditInput struct {
	Reason          string
	ServiceNo       *string
	VehicleUUID     *string
	Plate           *string
	KM              *int64
	ClearKM         bool
	Package         *string
	Notes           *string
	VIN             *string
	PerformedByUUID *string
	StartedAt       *time.Time
	CompletedAt     *time.Time
	WarrantyStartAt *time.Time
	WarrantyEndAt   *time.Time
}

// canFullEdit: the platform super admin's permission.
func (c Caller) canFullEdit() bool {
	return c.Principal.HasPermission(rbac.PermServicesFullEdit)
}

// enableFullEdit lifts the item and warranty locks for the transaction
// (000216, SET LOCAL).
func enableFullEdit(ctx context.Context, q *db.Queries) error {
	if err := q.EnableServiceFullEdit(ctx); err != nil {
		return fmt.Errorf("services: full edit flag: %w", err)
	}
	return nil
}

// FullEdit applies a full edit (see above) in one transaction.
func (s *Service) FullEdit(ctx context.Context, c Caller, id uuid.UUID, in FullEditInput) (ServiceView, error) {
	if !c.canFullEdit() {
		return ServiceView{}, ErrForbidden
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" || len([]rune(reason)) > MaxFullEditReasonLength {
		return ServiceView{}, invalid("reason", fmt.Sprintf("is required (at most %d characters)", MaxFullEditReasonLength))
	}
	if err := checkLen("package", in.Package, MaxPackageLen); err != nil {
		return ServiceView{}, err
	}
	if err := checkLen("notes", in.Notes, MaxNoteLength); err != nil {
		return ServiceView{}, err
	}
	if in.Plate != nil && len([]rune(strings.TrimSpace(*in.Plate))) > 32 {
		return ServiceView{}, invalid("plate", "at most 32 characters")
	}
	var updated db.Service
	err := s.inTx(ctx, func(q *db.Queries, tx pgx.Tx) error {
		svc, err := s.lockVisible(ctx, q, c, id)
		if err != nil {
			return err
		}
		if err := enableFullEdit(ctx, q); err != nil {
			return err
		}
		changes := map[string]any{}
		note := func(field string, from, to any) {
			if fmt.Sprint(from) != fmt.Sprint(to) {
				changes[field] = map[string]any{"from": from, "to": to}
			}
		}
		p := db.UpdateServiceFullParams{
			ID: svc.ID, BrandID: svc.BrandID, ServiceNo: svc.ServiceNo,
			CustomerUserID: svc.CustomerUserID, VehicleID: svc.VehicleID,
			CarBrandID: svc.CarBrandID, CarModelID: svc.CarModelID, ModelYear: svc.ModelYear,
			Plate: svc.Plate, PlateCountry: svc.PlateCountry, Vin: svc.Vin, Km: svc.Km,
			Package: svc.Package, Notes: svc.Notes, PerformedByUserID: svc.PerformedByUserID,
			CreatedAt: svc.CreatedAt, CompletedAt: svc.CompletedAt, UpdatedByUserID: c.actor(),
		}
		if in.ServiceNo != nil {
			no, err := NormalizeServiceNo(*in.ServiceNo)
			if err != nil {
				return err
			}
			if no != svc.ServiceNo {
				if err := claimServiceNo(ctx, q, no, svc.ID); err != nil {
					return err
				}
				note("service_no", svc.ServiceNo, no)
				p.ServiceNo = no
			}
		}
		if in.VehicleUUID != nil {
			vid, err := parseUUID("vehicle_uuid", *in.VehicleUUID)
			if err != nil {
				return err
			}
			v, err := q.GetVehicleByUUID(ctx, vid)
			if errors.Is(err, pgx.ErrNoRows) || (err == nil && v.BrandID != svc.BrandID) {
				return invalid("vehicle_uuid", "vehicle not found")
			}
			if err != nil {
				return fmt.Errorf("services: vehicle: %w", err)
			}
			if !v.CarBrandID.Valid || !v.CarModelID.Valid {
				return invalid("vehicle_uuid", "the vehicle needs a car brand and model")
			}
			if v.ID != svc.VehicleID {
				note("vehicle_id", svc.VehicleID, v.ID)
				note("customer_user_id", svc.CustomerUserID, v.UserID)
				p.VehicleID, p.CustomerUserID = v.ID, v.UserID
				p.CarBrandID, p.CarModelID, p.ModelYear = v.CarBrandID.Int64, v.CarModelID.Int64, v.ModelYear
				p.Plate, p.PlateCountry = v.Plate, v.PlateCountry
				if v.Vin.Valid {
					p.Vin = v.Vin
				}
			}
		}
		if in.Plate != nil {
			p.Plate = textOrNull(in.Plate)
		}
		note("plate", svc.Plate.String, p.Plate.String)
		if in.ClearKM {
			p.Km = pgtype.Int4{}
		} else if in.KM != nil {
			if p.Km, err = kmOrNull("km", in.KM); err != nil {
				return err
			}
		}
		note("km", svc.Km.Int32, p.Km.Int32)
		if in.Package != nil {
			p.Package = textOrNull(in.Package)
			note("package", svc.Package.String, p.Package.String)
		}
		if in.Notes != nil {
			p.Notes = textOrNull(in.Notes)
			note("notes", svc.Notes.String, p.Notes.String)
		}
		if in.VIN != nil {
			if p.Vin, err = vinOrNull(in.VIN); err != nil {
				return err
			}
		}
		note("vin", svc.Vin.String, p.Vin.String)
		if in.PerformedByUUID != nil {
			if strings.TrimSpace(*in.PerformedByUUID) == "" {
				p.PerformedByUserID = pgtype.Int8{}
			} else {
				uid, err := parseUUID("performed_by_uuid", *in.PerformedByUUID)
				if err != nil {
					return err
				}
				u, err := q.GetUserByUUID(ctx, uid)
				if errors.Is(err, pgx.ErrNoRows) {
					return invalid("performed_by_uuid", "user not found")
				}
				if err != nil {
					return fmt.Errorf("services: performer: %w", err)
				}
				p.PerformedByUserID = pgtype.Int8{Int64: u.ID, Valid: true}
			}
			note("performed_by_user_id", svc.PerformedByUserID.Int64, p.PerformedByUserID.Int64)
		}
		if in.StartedAt != nil {
			p.CreatedAt = pgtype.Timestamptz{Time: in.StartedAt.UTC(), Valid: true}
			note("created_at", svc.CreatedAt.Time.UTC().Format(time.RFC3339), p.CreatedAt.Time.Format(time.RFC3339))
		}
		if in.CompletedAt != nil {
			if svc.Status != StatusCompleted && svc.Status != StatusCancelled {
				return invalid("completed_at", "the service is not completed")
			}
			p.CompletedAt = pgtype.Timestamptz{Time: in.CompletedAt.UTC(), Valid: true}
			note("completed_at", svc.CompletedAt.Time.UTC().Format(time.RFC3339), p.CompletedAt.Time.Format(time.RFC3339))
		}
		if p.CompletedAt.Valid && p.CompletedAt.Time.Before(p.CreatedAt.Time) {
			return invalid("completed_at", "must not be before the start")
		}
		row, err := q.UpdateServiceFull(ctx, p)
		if isUniqueViolation(err, "uq_services_service_no") {
			return ErrServiceNoTaken
		}
		if err != nil {
			return fmt.Errorf("services: full edit: %w", err)
		}
		// Warranties follow the vehicle; the period moves when given.
		wp := db.UpdateServiceWarrantiesFullParams{
			ServiceID: svc.ID, VehicleID: row.VehicleID, HolderUserID: row.CustomerUserID,
		}
		if in.WarrantyStartAt != nil {
			wp.StartAt = pgtype.Timestamptz{Time: in.WarrantyStartAt.UTC(), Valid: true}
			changes["warranty_start_at"] = in.WarrantyStartAt.UTC().Format(time.RFC3339)
		}
		if in.WarrantyEndAt != nil {
			wp.EndAt = pgtype.Timestamptz{Time: in.WarrantyEndAt.UTC(), Valid: true}
			changes["warranty_end_at"] = in.WarrantyEndAt.UTC().Format(time.RFC3339)
		}
		if wp.StartAt.Valid && wp.EndAt.Valid && !wp.EndAt.Time.After(wp.StartAt.Time) {
			return invalid("warranty_end_at", "must be after the warranty start")
		}
		n, err := q.UpdateServiceWarrantiesFull(ctx, wp)
		if isCheckViolation(err, "chk_warranties_period") {
			return invalid("warranty_end_at", "must be after the warranty start")
		}
		if err != nil {
			return fmt.Errorf("services: full edit warranties: %w", err)
		}
		if (wp.StartAt.Valid || wp.EndAt.Valid) && n == 0 {
			return invalid("warranty_end_at", "the service has no warranty")
		}
		if len(changes) == 0 {
			updated = row
			return nil
		}
		meta := map[string]any{"change": "full_edit", "reason": reason, "fields": changes}
		if err := s.log(ctx, q, row, row.Status, row.Status, c, &reason, meta); err != nil {
			return err
		}
		updated = row
		return s.emit(ctx, tx, events.ServiceUpdated, row, "", c, map[string]any{"change": "full_edit", "fields": changes})
	})
	if err != nil {
		return ServiceView{}, err
	}
	return s.view(ctx, s.q, c, updated)
}
