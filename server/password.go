package main

import (
	"crypto/rand"
	"crypto/subtle"
	"log"
	"net/http"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
)

// Getting back into an account without email. The server is self-hosted and sends no mail, so a
// forgotten password is reset with a one-time code the server writes to its own log: only
// whoever can read that log (root on the VPS: journalctl -u keel-server) can use it. That is the
// same person who could reset the database by hand, so nothing new is exposed.
//
// Codes live in memory, never in the database: they last [resetTTL], a restart simply voids
// them, and the server stays one SQLite connection (invariant 10). Each code survives
// [resetTries] wrong guesses and a new one can be asked for once per [resetEvery], so guessing
// eight base-32 characters over the network is out of reach.
//
// A device that is still signed in can also set a new password (PUT /api/password) without the
// old one: its token already has full access to the account, and "my laptop is signed in but I
// forgot the password" is the common case.

const (
	resetTTL   = 15 * time.Minute
	resetTries = 5
	resetEvery = time.Minute
	// Crockford base 32: no I, L, O or U, so a code read off a terminal can't be mistyped as
	// a look-alike. 256 is a multiple of 32, so byte % 32 is unbiased.
	resetAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
	minPassword   = 8
)

type resetCode struct {
	hash    string
	issued  time.Time
	expires time.Time
	tries   int
}

func newResetCode() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	out := make([]byte, 0, 9)
	for i, x := range b {
		if i == 4 {
			out = append(out, '-')
		}
		out = append(out, resetAlphabet[int(x)%len(resetAlphabet)])
	}
	return string(out)
}

// normCode forgives what people do to a code they copy by hand: lower case, a missing dash,
// spaces, and the letters Crockford reads as digits.
func normCode(c string) string {
	c = strings.ToUpper(c)
	var b strings.Builder
	for _, r := range c {
		switch {
		case r == 'O':
			b.WriteRune('0')
		case r == 'I' || r == 'L':
			b.WriteRune('1')
		case (r >= '0' && r <= '9') || (r >= 'A' && r <= 'Z'):
			b.WriteRune(r)
		}
	}
	return b.String()
}

func (s *Server) passwordRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/password/forgot", s.forgotPassword)
	mux.HandleFunc("POST /api/password/reset", s.resetPassword)
	mux.HandleFunc("PUT /api/password", s.auth(s.changePassword))
}

func (s *Server) forgotPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	var id int64
	// The same answer whether or not the account exists: this endpoint must not tell a
	// stranger which emails have an account.
	ok := map[string]any{"ok": true, "minutes": int(resetTTL / time.Minute)}
	if email == "" || s.db.QueryRow(`SELECT id FROM users WHERE email=?`, email).Scan(&id) != nil {
		writeJSON(w, 200, ok)
		return
	}
	s.resetMu.Lock()
	defer s.resetMu.Unlock()
	if s.resets == nil {
		s.resets = map[string]*resetCode{}
	}
	now := time.Now()
	if cur := s.resets[email]; cur != nil && now.Sub(cur.issued) < resetEvery && now.Before(cur.expires) {
		// Asked again within a minute: the code already in the log still works.
		writeJSON(w, 200, ok)
		return
	}
	code := newResetCode()
	s.resets[email] = &resetCode{hash: hashToken(normCode(code)), issued: now, expires: now.Add(resetTTL)}
	log.Printf("Password reset code for %s: %s (valid %d minutes, one use)", email, code, int(resetTTL/time.Minute))
	writeJSON(w, 200, ok)
}

func (s *Server) resetPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email    string `json:"email"`
		Code     string `json:"code"`
		Password string `json:"password"`
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if len(req.Password) < minPassword {
		writeJSON(w, 400, map[string]string{"error": "Use a password of 8+ characters."})
		return
	}
	s.resetMu.Lock()
	cur := s.resets[email]
	if cur == nil || time.Now().After(cur.expires) {
		delete(s.resets, email)
		s.resetMu.Unlock()
		writeJSON(w, 400, map[string]string{"error": "That code has expired or was never sent. Ask for a new one."})
		return
	}
	if subtle.ConstantTimeCompare([]byte(cur.hash), []byte(hashToken(normCode(req.Code)))) != 1 {
		cur.tries++
		left := resetTries - cur.tries
		if left <= 0 {
			delete(s.resets, email)
		}
		s.resetMu.Unlock()
		time.Sleep(700 * time.Millisecond) // same crawl as a wrong password
		if left <= 0 {
			writeJSON(w, 400, map[string]string{"error": "Too many wrong codes. Ask for a new one."})
		} else {
			writeJSON(w, 400, map[string]string{"error": "That code doesn't match. Check the latest one in the log."})
		}
		return
	}
	delete(s.resets, email) // one use
	s.resetMu.Unlock()
	if err := s.setPassword(email, req.Password); err != nil {
		writeJSON(w, 500, map[string]string{"error": err.Error()})
		return
	}
	log.Printf("Password reset for %s", email)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (s *Server) changePassword(w http.ResponseWriter, r *http.Request, a authed) (any, error) {
	var req struct {
		Password string `json:"password"`
	}
	if err := readJSON(r, &req); err != nil {
		return nil, err
	}
	if len(req.Password) < minPassword {
		return nil, bad("Use a password of 8+ characters.")
	}
	pw, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec(`UPDATE users SET pw=? WHERE id=?`, string(pw), a.UserID); err != nil {
		return nil, err
	}
	return map[string]bool{"ok": true}, nil
}

// setPassword replaces the password; every device that is signed in stays signed in.
func (s *Server) setPassword(email, password string) error {
	pw, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`UPDATE users SET pw=? WHERE email=?`, string(pw), email)
	return err
}
