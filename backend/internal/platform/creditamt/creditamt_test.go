package creditamt

import (
	"encoding/json"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
)

func TestParseAndString(t *testing.T) {
	cases := []struct {
		in   string
		want Amount
		str  string
	}{
		{"1", 100, "1"},
		{"1.5", 150, "1.5"},
		{"1.25", 125, "1.25"},
		{"0.25", 25, "0.25"},
		{".5", 50, "0.5"},
		{"2.10", 210, "2.1"},
		{"1.250", 125, "1.25"},
		{"-0.25", -25, "-0.25"},
		{"1000", 100000, "1000"},
	}
	for _, c := range cases {
		got, err := Parse(c.in)
		if err != nil || got != c.want || got.String() != c.str {
			t.Errorf("Parse(%q) = %d %v (%q), want %d %q", c.in, got, err, got.String(), c.want, c.str)
		}
	}
	for _, bad := range []string{"", "1.", "1.234", "a", "1,5", "--1", "1e2"} {
		if _, err := Parse(bad); err == nil {
			t.Errorf("Parse(%q) accepted", bad)
		}
	}
	if Amount(125).Fixed() != "1.25" || Amount(100).Fixed() != "1.00" || Amount(-5).Fixed() != "-0.05" {
		t.Fatal("Fixed")
	}
	if Amount(250).Round() != 3 || Amount(249).Round() != 2 || Amount(-250).Round() != -3 {
		t.Fatal("Round")
	}
}

func TestJSON(t *testing.T) {
	var v struct {
		A Amount  `json:"a"`
		B *Amount `json:"b"`
		C Amount  `json:"c"`
		D Amount  `json:"d"`
	}
	if err := json.Unmarshal([]byte(`{"a":2.15,"b":null,"c":"1.5","d":5}`), &v); err != nil {
		t.Fatal(err)
	}
	if v.A != 215 || v.B != nil || v.C != 150 || v.D != 500 {
		t.Fatalf("decoded %+v", v)
	}
	if err := json.Unmarshal([]byte(`{"a":2.155}`), &v); err == nil {
		t.Fatal("three decimals accepted")
	}
	out, _ := json.Marshal(map[string]Amount{"x": 215, "y": 500, "z": 0})
	if string(out) != `{"x":2.15,"y":5,"z":0}` {
		t.Fatalf("encoded %s", out)
	}
}

func TestNumeric(t *testing.T) {
	for _, s := range []string{"2.15", "5", "0", "-1.25", "1000.00"} {
		var n pgtype.Numeric
		if err := n.Scan(s); err != nil {
			t.Fatal(err)
		}
		a, ok := FromNumeric(n)
		want, _ := Parse(s)
		if !ok || a != want {
			t.Errorf("FromNumeric(%s) = %d %v", s, a, ok)
		}
		back, ok := FromNumeric(a.Numeric())
		if !ok || back != a {
			t.Errorf("round trip %s = %d", s, back)
		}
	}
	var third pgtype.Numeric
	_ = third.Scan("1.235")
	if a, _ := FromNumeric(third); a != 124 {
		t.Fatalf("rounded = %d", a)
	}
	if _, ok := FromNumeric(pgtype.Numeric{}); ok {
		t.Fatal("NULL read as a value")
	}
	if Ptr(pgtype.Numeric{}) != nil || NullNumeric(nil).Valid {
		t.Fatal("nullable helpers")
	}
	x, y := Amount(500).Numeric(), Amount(500).Numeric()
	if !Equal(x, y) || Equal(x, pgtype.Numeric{}) || !Equal(pgtype.Numeric{}, pgtype.Numeric{}) {
		t.Fatal("Equal")
	}
}
