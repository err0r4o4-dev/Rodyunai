package auth

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	googleAuthURL  = "https://accounts.google.com/o/oauth2/v2/auth"
	googleTokenURL = "https://oauth2.googleapis.com/token"
	callbackPath   = "/api/auth/google/callback"

	attemptLifetime = 10 * time.Minute
)

// Google holds the OAuth client and the only account that may sign in.
type Google struct{ ClientID, ClientSecret, Email string }

// attempt ties a sign-in to the browser that started it.
type attempt struct{ state, nonce, verifier string }

func newAttempt() attempt { return attempt{randomText(), randomText(), randomText()} }

func (a attempt) String() string { return a.state + "." + a.nonce + "." + a.verifier }

func parseAttempt(text string) (attempt, bool) {
	parts := strings.Split(text, ".")
	if len(parts) != 3 || parts[0] == "" || parts[1] == "" || parts[2] == "" {
		return attempt{}, false
	}
	return attempt{parts[0], parts[1], parts[2]}, true
}

func (s *Service) googleURL(a attempt) string {
	challenge := sha256.Sum256([]byte(a.verifier))
	return googleAuthURL + "?" + url.Values{
		"client_id":             {s.google.ClientID},
		"redirect_uri":          {s.publicURL + callbackPath},
		"response_type":         {"code"},
		"scope":                 {"openid email"},
		"state":                 {a.state},
		"nonce":                 {a.nonce},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(challenge[:])},
		"code_challenge_method": {"S256"},
		"prompt":                {"select_account"},
	}.Encode()
}

// googleLogin returns the token of a new session. Its errors hold no code, token, or email.
func (s *Service) googleLogin(ctx context.Context, a attempt, query url.Values) (string, error) {
	if subtle.ConstantTimeCompare([]byte(query.Get("state")), []byte(a.state)) != 1 {
		return "", errors.New("the state does not match")
	}
	code := query.Get("code")
	if code == "" {
		return "", errors.New("Google returned no code")
	}
	idToken, err := s.exchange(ctx, code, a.verifier)
	if err != nil {
		return "", err
	}
	if err := s.checkIDToken(idToken, a.nonce); err != nil {
		return "", err
	}
	return s.startSession(ctx)
}

var googleClient = &http.Client{
	Timeout: 10 * time.Second,
	// The request holds the client secret, so it must not go anywhere else.
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func (s *Service) exchange(ctx context.Context, code, verifier string) (string, error) {
	form := url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"code_verifier": {verifier},
		"client_id":     {s.google.ClientID},
		"client_secret": {s.google.ClientSecret},
		"redirect_uri":  {s.publicURL + callbackPath},
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, s.tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := googleClient.Do(request)
	if err != nil {
		return "", fmt.Errorf("ask Google for a token: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("Google refused the code with status %d", response.StatusCode)
	}
	var body struct {
		IDToken string `json:"id_token"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(&body); err != nil {
		return "", errors.New("the token response from Google is not JSON")
	}
	return body.IDToken, nil
}

// checkIDToken does not check the signature. The token came straight from Google over
// HTTPS, and OpenID Connect Core 3.1.3.7 accepts that in place of the signature.
// Never pass in a token that came from a browser.
func (s *Service) checkIDToken(idToken, nonce string) error {
	parts := strings.Split(idToken, ".")
	if len(parts) != 3 {
		return errors.New("the ID token has the wrong form")
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return errors.New("the ID token is not base64")
	}
	var claims struct {
		Issuer        string  `json:"iss"`
		Audience      string  `json:"aud"`
		Expires       float64 `json:"exp"`
		Nonce         string  `json:"nonce"`
		Email         string  `json:"email"`
		EmailVerified bool    `json:"email_verified"`
	}
	if json.Unmarshal(payload, &claims) != nil {
		return errors.New("the ID token has unexpected claims")
	}
	switch {
	case claims.Issuer != "https://accounts.google.com" && claims.Issuer != "accounts.google.com":
		return errors.New("the ID token has another issuer")
	case claims.Audience != s.google.ClientID:
		return errors.New("the ID token is for another app")
	case claims.Expires <= float64(s.now().Unix()):
		return errors.New("the ID token has expired")
	case subtle.ConstantTimeCompare([]byte(claims.Nonce), []byte(nonce)) != 1:
		return errors.New("the nonce does not match")
	case !claims.EmailVerified || !s.google.owns(claims.Email):
		return errors.New("the account is not the owner")
	}
	return nil
}
