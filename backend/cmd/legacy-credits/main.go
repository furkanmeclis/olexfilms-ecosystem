// Command legacy-credits reopens the migrated units the legacy hub would
// still let a dealer use: credits back (total − legacy uses), the unit back
// in the holding organization's stock and the balance flagged as a legacy
// estimate (internal/modules/stock/legacycredits). Without -apply it is a
// dry run (every transaction rolled back).
//
//	/app/legacy-credits          # dry run
//	/app/legacy-credits -apply
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"time"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/config"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/legacycredits"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/outbox"
)

func main() {
	apply := flag.Bool("apply", false, "commit (default: dry run, rolled back)")
	flag.Parse()
	cfg, err := config.Load()
	if err != nil {
		fatal("config: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	pool, err := database.NewPostgresPool(ctx, cfg.DB)
	if err != nil {
		fatal("database: %v", err)
	}
	defer pool.Close()
	q := db.New(pool)
	r, err := legacycredits.Run(ctx, pool, q, outbox.NewStore(pool, q), *apply)
	if err != nil {
		fatal("%v", err)
	}
	mode := "DRY RUN (rolled back)"
	if *apply {
		mode = "APPLIED"
	}
	fmt.Printf("%s: candidates=%d reopened=%d credits=%s failed=%d\n", mode, r.Candidates, r.Reopened, r.Credits, len(r.Failed))
	for i, f := range r.Failed {
		if i == 20 {
			fmt.Printf("... %d more\n", len(r.Failed)-20)
			break
		}
		fmt.Println("  failed:", f)
	}
}

func fatal(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "legacy-credits: "+format+"\n", args...)
	os.Exit(1)
}
