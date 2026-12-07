// Package creditamt is the decimal usage credit amount (kredi tanımları):
// NUMERIC(10,2) in the database, a JSON number with at most two decimals on
// the API. The value is kept in hundredths so sums and comparisons are
// exact.
package creditamt

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5/pgtype"
)

// Amount is a credit amount in hundredths (1.25 credits = 125).
type Amount int64

// One is a single credit.
const One Amount = 100

// ErrInvalid: not a decimal with at most two fractional digits.
var ErrInvalid = errors.New("creditamt: invalid amount")

// FromInt returns n whole credits.
func FromInt(n int64) Amount { return Amount(n * 100) }

// Parse reads a decimal with at most two fractional digits ("1", "1.5",
// "-0.25").
func Parse(s string) (Amount, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0, ErrInvalid
	}
	neg := false
	if s[0] == '-' || s[0] == '+' {
		neg = s[0] == '-'
		s = s[1:]
	}
	whole, frac, hasDot := strings.Cut(s, ".")
	if whole == "" && !hasDot {
		return 0, ErrInvalid
	}
	if hasDot && (frac == "" || len(frac) > 2) {
		// "1." or more than two decimals; trailing zeros are fine.
		trimmed := strings.TrimRight(frac, "0")
		if frac == "" || len(trimmed) > 2 {
			return 0, ErrInvalid
		}
		frac = trimmed
	}
	if whole == "" {
		whole = "0"
	}
	for _, r := range whole + frac {
		if r < '0' || r > '9' {
			return 0, ErrInvalid
		}
	}
	if len(whole) > 12 {
		return 0, ErrInvalid
	}
	for len(frac) < 2 {
		frac += "0"
	}
	w, err := strconv.ParseInt(whole, 10, 64)
	if err != nil {
		return 0, ErrInvalid
	}
	f, err := strconv.ParseInt(frac, 10, 64)
	if err != nil {
		return 0, ErrInvalid
	}
	v := Amount(w*100 + f)
	if neg {
		v = -v
	}
	return v, nil
}

// String formats the amount with the fewest decimals needed ("2", "2.5",
// "2.15").
func (a Amount) String() string {
	neg := a < 0
	v := int64(a)
	if neg {
		v = -v
	}
	s := strconv.FormatInt(v/100, 10)
	if f := v % 100; f != 0 {
		fs := fmt.Sprintf("%02d", f)
		s += "." + strings.TrimRight(fs, "0")
	}
	if neg {
		s = "-" + s
	}
	return s
}

// Fixed formats the amount with exactly two decimals ("2.00").
func (a Amount) Fixed() string {
	neg := a < 0
	v := int64(a)
	if neg {
		v = -v
	}
	s := fmt.Sprintf("%d.%02d", v/100, v%100)
	if neg {
		s = "-" + s
	}
	return s
}

// Float64 is the amount as a float (display only).
func (a Amount) Float64() float64 { return float64(a) / 100 }

// Round is the amount rounded half away from zero to whole credits (for
// integer-only external contracts).
func (a Amount) Round() int32 {
	v := int64(a)
	if v >= 0 {
		return int32((v + 50) / 100)
	}
	return int32(-((-v + 50) / 100))
}

// IsWhole reports whether the amount has no fraction.
func (a Amount) IsWhole() bool { return a%100 == 0 }

// MarshalJSON writes a JSON number.
func (a Amount) MarshalJSON() ([]byte, error) { return []byte(a.String()), nil }

// UnmarshalJSON reads a JSON number (or a numeric string) with at most two
// decimals.
func (a *Amount) UnmarshalJSON(b []byte) error {
	b = bytes.TrimSpace(b)
	if len(b) > 1 && b[0] == '"' {
		var s string
		if err := json.Unmarshal(b, &s); err != nil {
			return ErrInvalid
		}
		b = []byte(s)
	}
	if string(b) == "null" {
		return nil
	}
	s := string(b)
	if strings.ContainsAny(s, "eE") {
		// 1e2: go through big.Rat and require two decimals at most.
		r, ok := new(big.Rat).SetString(s)
		if !ok {
			return ErrInvalid
		}
		r.Mul(r, big.NewRat(100, 1))
		if !r.IsInt() || !r.Num().IsInt64() {
			return ErrInvalid
		}
		*a = Amount(r.Num().Int64())
		return nil
	}
	v, err := Parse(s)
	if err != nil {
		return err
	}
	*a = v
	return nil
}

// Numeric is the amount as a NUMERIC value.
func (a Amount) Numeric() pgtype.Numeric {
	return pgtype.Numeric{Int: big.NewInt(int64(a)), Exp: -2, Valid: true}
}

// FromNumeric reads a NUMERIC value; ok is false for NULL. Digits beyond
// the second decimal are rounded half away from zero.
func FromNumeric(n pgtype.Numeric) (Amount, bool) {
	if !n.Valid || n.Int == nil {
		return 0, false
	}
	if n.NaN || n.InfinityModifier != pgtype.Finite {
		return 0, false
	}
	v := new(big.Int).Set(n.Int)
	exp := int(n.Exp) + 2 // scale to hundredths
	switch {
	case exp > 0:
		v.Mul(v, new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(exp)), nil))
	case exp < 0:
		d := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(-exp)), nil)
		q, r := new(big.Int).QuoRem(v, d, new(big.Int))
		// half away from zero
		r2 := new(big.Int).Mul(new(big.Int).Abs(r), big.NewInt(2))
		if r2.Cmp(d) >= 0 {
			if v.Sign() < 0 {
				q.Sub(q, big.NewInt(1))
			} else {
				q.Add(q, big.NewInt(1))
			}
		}
		v = q
	}
	return Amount(v.Int64()), true
}

// Of reads a NUMERIC value, NULL as zero.
func Of(n pgtype.Numeric) Amount {
	a, _ := FromNumeric(n)
	return a
}

// Ptr reads a nullable NUMERIC value.
func Ptr(n pgtype.Numeric) *Amount {
	a, ok := FromNumeric(n)
	if !ok {
		return nil
	}
	return &a
}

// NullNumeric is the NUMERIC value of a nullable amount.
func NullNumeric(a *Amount) pgtype.Numeric {
	if a == nil {
		return pgtype.Numeric{}
	}
	return a.Numeric()
}

// Equal compares two nullable NUMERIC values by amount.
func Equal(a, b pgtype.Numeric) bool {
	x, okx := FromNumeric(a)
	y, oky := FromNumeric(b)
	return okx == oky && x == y
}
