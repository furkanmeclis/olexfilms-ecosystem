package searchengine

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/config"
	"github.com/meilisearch/meilisearch-go"
)

// Client wraps Meilisearch index operations.
type Client struct {
	cfg    config.SearchConfig
	client meilisearch.ServiceManager
	log    *slog.Logger
}

// NewClient builds a Meilisearch client. Returns nil when search is disabled.
func NewClient(cfg config.SearchConfig, log *slog.Logger) *Client {
	if !cfg.Enabled || cfg.Driver != "meilisearch" {
		return nil
	}
	if log == nil {
		log = slog.Default()
	}
	return &Client{
		cfg:    cfg,
		client: meilisearch.New(cfg.MeiliHost, meilisearch.WithAPIKey(cfg.MeiliKey)),
		log:    log,
	}
}

// Enabled reports whether search indexing is active.
func (c *Client) Enabled() bool {
	return c != nil && c.client != nil
}

// Ping checks Meilisearch health.
func (c *Client) Ping(ctx context.Context) error {
	if !c.Enabled() {
		return nil
	}
	_, err := c.client.HealthWithContext(ctx)
	if err != nil {
		return fmt.Errorf("searchengine: meili health: %w", err)
	}
	return nil
}

// specVersions bumps the index of a spec whose documents gained fields: the
// new (empty) index is filled by Bootstrap's reindex at the next start, so
// existing documents pick up the fields without a manual reindex. The old
// index is left unused.
var specVersions = map[string]int{
	// Barcodes and SKUs of the items, warranty unit barcode (2026-12-11).
	"services": 2, "warranties": 2, "orders": 2,
}

func (c *Client) indexUID(spec string) string {
	if v := specVersions[spec]; v > 1 {
		return fmt.Sprintf("%s_%s_v%d", c.cfg.IndexPrefix, spec, v)
	}
	return fmt.Sprintf("%s_%s", c.cfg.IndexPrefix, spec)
}

// EnsureIndex creates or updates index settings for a spec.
func (c *Client) EnsureIndex(ctx context.Context, spec Spec) error {
	if !c.Enabled() {
		return nil
	}
	uid := c.indexUID(spec.ID)
	// Create the index only when it is missing: creating an existing one
	// queues a task that fails with index_already_exists, which Meilisearch
	// logs as an ERROR on every boot.
	if _, err := c.client.GetIndexWithContext(ctx, uid); err != nil {
		if !isIndexNotFound(err) {
			return fmt.Errorf("searchengine: get index %q: %w", uid, err)
		}
		task, err := c.client.CreateIndexWithContext(ctx, &meilisearch.IndexConfig{Uid: uid, PrimaryKey: "id"})
		if err != nil {
			return fmt.Errorf("searchengine: create index %q: %w", uid, err)
		}
		if _, err := c.client.WaitForTaskWithContext(ctx, task.TaskUID, 0); err != nil {
			return fmt.Errorf("searchengine: wait create index %q: %w", uid, err)
		}
	}

	searchable := spec.Searchable
	if len(searchable) == 0 {
		searchable = []string{"title", "subtitle", "keywords"}
	}
	settings := &meilisearch.Settings{
		SearchableAttributes: searchable,
		DisplayedAttributes:  []string{"id", "spec", "title", "subtitle", "keywords", "href", "icon", "organization_slug"},
		FilterableAttributes: append([]string{"spec"}, spec.Filterable...),
	}
	task, err := c.client.Index(uid).UpdateSettingsWithContext(ctx, settings)
	if err != nil {
		return fmt.Errorf("searchengine: update settings %q: %w", uid, err)
	}
	if _, err := c.client.WaitForTaskWithContext(ctx, task.TaskUID, 0); err != nil {
		return fmt.Errorf("searchengine: wait settings %q: %w", uid, err)
	}
	return nil
}

// UpsertDocuments adds or replaces documents in a spec index.
func (c *Client) UpsertDocuments(ctx context.Context, spec string, docs []Document) error {
	if !c.Enabled() || len(docs) == 0 {
		return nil
	}
	uid := c.indexUID(spec)
	task, err := c.client.Index(uid).AddDocumentsWithContext(ctx, docs)
	if err != nil {
		return fmt.Errorf("searchengine: upsert %q: %w", uid, err)
	}
	if _, err := c.client.WaitForTaskWithContext(ctx, task.TaskUID, 0); err != nil {
		return fmt.Errorf("searchengine: wait upsert %q: %w", uid, err)
	}
	return c.ensureTaskSucceeded(ctx, task.TaskUID, "upsert", uid)
}

// DeleteDocument removes one document from a spec index.
func (c *Client) DeleteDocument(ctx context.Context, spec, id string) error {
	if !c.Enabled() || strings.TrimSpace(id) == "" {
		return nil
	}
	uid := c.indexUID(spec)
	task, err := c.client.Index(uid).DeleteDocumentWithContext(ctx, id)
	if err != nil {
		return fmt.Errorf("searchengine: delete %q/%s: %w", uid, id, err)
	}
	if _, err := c.client.WaitForTaskWithContext(ctx, task.TaskUID, 0); err != nil {
		return fmt.Errorf("searchengine: wait delete %q/%s: %w", uid, id, err)
	}
	return c.ensureTaskSucceeded(ctx, task.TaskUID, "delete", uid)
}

func (c *Client) ensureTaskSucceeded(ctx context.Context, taskUID int64, op, uid string) error {
	task, err := c.client.GetTaskWithContext(ctx, taskUID)
	if err != nil {
		return fmt.Errorf("searchengine: %s task %q status: %w", op, uid, err)
	}
	if task.Status == "failed" {
		msg := task.Error.Message
		if msg == "" {
			msg = "unknown meilisearch task failure"
		}
		return fmt.Errorf("searchengine: %s %q: %s", op, uid, msg)
	}
	return nil
}

// Search queries one or more spec indexes. filters maps spec id to Meilisearch filter expressions.
func (c *Client) Search(ctx context.Context, specs []string, q string, limit int, filters map[string]string) ([]Hit, error) {
	if !c.Enabled() {
		return nil, nil
	}
	if limit <= 0 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}
	q = strings.TrimSpace(q)
	if q == "" {
		return nil, nil
	}
	if filters == nil {
		filters = map[string]string{}
	}

	if len(specs) == 1 {
		return c.searchOne(ctx, specs[0], q, limit, filters[specs[0]])
	}

	queries := make([]*meilisearch.SearchRequest, 0, len(specs))
	for _, spec := range specs {
		req := &meilisearch.SearchRequest{
			IndexUID: c.indexUID(spec),
			Query:    q,
			Limit:    int64(limit),
		}
		if filter := strings.TrimSpace(filters[spec]); filter != "" {
			req.Filter = filter
		}
		queries = append(queries, req)
	}
	resp, err := c.client.MultiSearchWithContext(ctx, &meilisearch.MultiSearchRequest{Queries: queries})
	if err != nil {
		return nil, fmt.Errorf("searchengine: multi search: %w", err)
	}

	out := make([]Hit, 0, limit)
	for i, result := range resp.Results {
		spec := specs[i]
		for _, hit := range result.Hits {
			out = append(out, mapHit(spec, hit))
			if len(out) >= limit {
				return out, nil
			}
		}
	}
	return out, nil
}

func (c *Client) searchOne(ctx context.Context, spec, q string, limit int, filter string) ([]Hit, error) {
	req := &meilisearch.SearchRequest{
		Limit: int64(limit),
	}
	if filter = strings.TrimSpace(filter); filter != "" {
		req.Filter = filter
	}
	resp, err := c.client.Index(c.indexUID(spec)).SearchWithContext(ctx, q, req)
	if err != nil {
		return nil, fmt.Errorf("searchengine: search %q: %w", spec, err)
	}
	out := make([]Hit, 0, len(resp.Hits))
	for _, hit := range resp.Hits {
		out = append(out, mapHit(spec, hit))
	}
	return out, nil
}

func mapHit(spec string, hit interface{}) Hit {
	row, ok := hit.(map[string]interface{})
	if !ok {
		return Hit{Spec: spec}
	}
	getStr := func(key string) string {
		v, ok := row[key]
		if !ok || v == nil {
			return ""
		}
		switch t := v.(type) {
		case string:
			return t
		default:
			return fmt.Sprint(t)
		}
	}
	return Hit{
		Spec:     spec,
		ID:       entityIDFromDoc(getStr("id")),
		Title:    getStr("title"),
		Subtitle: getStr("subtitle"),
		Href:     getStr("href"),
		Icon:     getStr("icon"),
	}
}

func entityIDFromDoc(docID string) string {
	if i := strings.Index(docID, "_"); i >= 0 && i+1 < len(docID) {
		return docID[i+1:]
	}
	return docID
}

// Stats returns document count for a spec index (0 when missing).
func (c *Client) Stats(ctx context.Context, spec string) (int64, error) {
	if !c.Enabled() {
		return 0, nil
	}
	stats, err := c.client.Index(c.indexUID(spec)).GetStatsWithContext(ctx)
	if err != nil {
		return 0, err
	}
	return stats.NumberOfDocuments, nil
}

// SearchIDs queries one spec index with a filter and returns the matching
// document ids in rank order plus the estimated total hit count. List
// endpoints use it (TEC-164) and load the records from Postgres with their
// own scope filter, so the index is never the only access check.
func (c *Client) SearchIDs(ctx context.Context, spec, q, filter string, limit, offset int) ([]string, int64, error) {
	if !c.Enabled() {
		return nil, 0, nil
	}
	q = strings.TrimSpace(q)
	if q == "" {
		return nil, 0, nil
	}
	if limit <= 0 {
		limit = 20
	}
	if offset < 0 {
		offset = 0
	}
	req := &meilisearch.SearchRequest{
		Limit:                int64(limit),
		Offset:               int64(offset),
		AttributesToRetrieve: []string{"id"},
	}
	if filter = strings.TrimSpace(filter); filter != "" {
		req.Filter = filter
	}
	resp, err := c.client.Index(c.indexUID(spec)).SearchWithContext(ctx, q, req)
	if err != nil {
		return nil, 0, fmt.Errorf("searchengine: search %q: %w", spec, err)
	}
	ids := make([]string, 0, len(resp.Hits))
	for _, hit := range resp.Hits {
		if h := mapHit(spec, hit); h.ID != "" {
			ids = append(ids, h.ID)
		}
	}
	return ids, resp.EstimatedTotalHits, nil
}

// isIndexNotFound reports a 404 index_not_found answer of Meilisearch.
func isIndexNotFound(err error) bool {
	var me *meilisearch.Error
	if errors.As(err, &me) {
		return me.StatusCode == http.StatusNotFound || me.MeilisearchApiError.Code == "index_not_found"
	}
	return false
}
