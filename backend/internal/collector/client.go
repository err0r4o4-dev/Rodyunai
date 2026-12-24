package collector

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"time"
)

const (
	// The endpoint itself waits up to 70 seconds for Apple.
	fetchTimeout    = 90 * time.Second
	maxResponseSize = 4 << 20
	reportDays      = 7
)

type report struct {
	ID      string `json:"id"`
	Payload string `json:"payload"`
}

// fetchError means that the endpoint, or Apple behind it, did not answer properly.
type fetchError struct {
	reason string // timeout, unreachable, status, or invalid response
	status int
}

func (e *fetchError) Error() string {
	if e.status != 0 {
		return fmt.Sprintf("Macless-Haystack: status %d", e.status)
	}
	return "Macless-Haystack: " + e.reason
}

// client calls the Macless-Haystack endpoint.
type client struct {
	url  string
	http *http.Client
}

func newClient(url string) *client {
	// The endpoint is always nearby, so a proxy set for the internet must not see this.
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	return &client{url, &http.Client{
		Transport:     transport,
		Timeout:       fetchTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

// fetch returns the encrypted reports of one tag. A malformed report becomes an empty
// one, so that it does not hide the others.
func (c *client) fetch(ctx context.Context, id string) ([]report, error) {
	body, err := json.Marshal(map[string]any{"ids": []string{id}, "days": reportDays})
	if err != nil {
		return nil, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.url, bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("HAYSTACK_URL is not a valid URL")
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := c.http.Do(request)
	if err != nil {
		return nil, networkError(ctx, err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, &fetchError{reason: "status", status: response.StatusCode}
	}
	content, err := io.ReadAll(io.LimitReader(response.Body, maxResponseSize))
	if err != nil {
		return nil, networkError(ctx, err)
	}
	var decoded struct{ Results []json.RawMessage }
	if err := json.Unmarshal(content, &decoded); err != nil || decoded.Results == nil {
		return nil, &fetchError{reason: "invalid response"}
	}
	reports := make([]report, len(decoded.Results))
	for i, raw := range decoded.Results {
		var r report
		if json.Unmarshal(raw, &r) == nil {
			reports[i] = r
		}
	}
	return reports, nil
}

func networkError(ctx context.Context, err error) error {
	if ctx.Err() != nil {
		return ctx.Err() // the server is shutting down
	}
	var network net.Error
	if errors.As(err, &network) && network.Timeout() {
		return &fetchError{reason: "timeout"}
	}
	return &fetchError{reason: "unreachable"}
}
