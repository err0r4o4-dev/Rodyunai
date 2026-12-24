package collector

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"math"
	"math/big"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// Made for this test with Python's cryptography package, so that the decryption is
// checked against another implementation. The key belongs to no tag, and the place is
// made up: 1.5, -2.5, 40 m, 2026-01-01T00:00:00Z.
const (
	vectorKey = "4TtonUaViSv9R7Ej5TfMSLmnARHONXVRAZ24Ow=="
	vectorID  = "e1JeJoagqIU+8hvsJbeJHJpPp5sSkupkK4ikSGuZP6Y="
	vector88  = "LwXwgAIE8MAsZ43FmFYs7kTuXstVeSjqsUMOH2xkq/8IXHhIdiv+gdN7RkLtEN+4k8tVIy8PnsyfnSQKKzMgF8m5gxXPvEDCz9UmJRgU2KJwU/t7Sjbykw=="
	vector89  = "LwXwgAACBPDALGeNxZhWLO5E7l7LVXko6rFDDh9sZKv/CFx4SHYr/oHTe0ZC7RDfuJPLVSMvD57Mn50kCiszIBfJuYMVz7xAws/VJiUYFNiicFP7e0o28pM="
)

func mustKey(t *testing.T, encoded string) Key {
	t.Helper()
	key, err := parseKey(encoded)
	if err != nil {
		t.Fatal(err)
	}
	return key
}

func newKey(t *testing.T) (Key, string) {
	t.Helper()
	d := make([]byte, 28)
	if _, err := rand.Read(d); err != nil {
		t.Fatal(err)
	}
	d[0], d[27] = 0, d[27]|1 // always in range, and covers a leading zero
	encoded := base64.StdEncoding.EncodeToString(d)
	return mustKey(t, encoded), encoded
}

// seal builds the report that a passing phone would send.
func seal(t *testing.T, key Key, lat, lng float64, seenAt time.Time) string {
	t.Helper()
	curve := elliptic.P224()
	d, err := rand.Int(rand.Reader, new(big.Int).Sub(curve.Params().N, big.NewInt(1)))
	if err != nil {
		t.Fatal(err)
	}
	d.Add(d, big.NewInt(1))
	x, y := curve.ScalarBaseMult(d.Bytes())
	point := elliptic.Marshal(curve, x, y)
	tagX, tagY := curve.ScalarBaseMult(key.d)
	sharedX, _ := curve.ScalarMult(tagX, tagY, d.Bytes())
	derived := sha256.Sum256(slices.Concat(sharedX.FillBytes(make([]byte, 28)), []byte{0, 0, 0, 1}, point))

	plain := binary.BigEndian.AppendUint32(nil, uint32(int32(math.Round(lat*1e7))))
	plain = binary.BigEndian.AppendUint32(plain, uint32(int32(math.Round(lng*1e7))))
	plain = append(plain, 40, 0)
	block, err := aes.NewCipher(derived[:16])
	if err != nil {
		t.Fatal(err)
	}
	gcm, err := cipher.NewGCMWithNonceSize(block, 16)
	if err != nil {
		t.Fatal(err)
	}
	payload := binary.BigEndian.AppendUint32(nil, uint32(seenAt.Unix()-978307200))
	payload = append(append(payload, 2), point...)
	return base64.StdEncoding.EncodeToString(gcm.Seal(payload, derived[16:], plain, nil))
}

func TestOpenVector(t *testing.T) {
	key := mustKey(t, vectorKey)
	if key.ID() != vectorID {
		t.Errorf("ID = %s, want %s", key.ID(), vectorID)
	}
	want := sighting{Lat: 1.5, Lng: -2.5, AccuracyM: 40, SeenAt: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}
	for name, payload := range map[string]string{"88 bytes": vector88, "89 bytes": vector89} {
		if got, err := key.open(payload); err != nil || got != want {
			t.Errorf("%s: got %+v, err = %v, want %+v", name, got, err, want)
		}
	}
}

func TestOpenRejectsBadReports(t *testing.T) {
	key := mustKey(t, vectorKey)
	other, _ := newKey(t)
	now := time.Now()
	flip := func(i int) string {
		b, err := base64.StdEncoding.DecodeString(vector88)
		if err != nil {
			t.Fatal(err)
		}
		b[i] ^= 1
		return base64.StdEncoding.EncodeToString(b)
	}
	short := base64.StdEncoding.EncodeToString(make([]byte, 87))
	for name, payload := range map[string]string{
		"empty":             "",
		"not base64":        "%%%",
		"too short":         short,
		"another tag's":     seal(t, other, 1.5, 2.5, now),
		"changed point":     flip(20), // no longer on the curve
		"changed location":  flip(65),
		"changed GCM tag":   flip(87),
		"latitude too high": seal(t, key, 90.1, 2.5, now),
		"longitude too low": seal(t, key, 1.5, -180.1, now),
		"zeros, right size": base64.StdEncoding.EncodeToString(make([]byte, 88)),
	} {
		if got, err := key.open(payload); err == nil || got != (sighting{}) {
			t.Errorf("%s: got %+v, err = %v, want an error and no sighting", name, got, err)
		}
	}
}

func TestParseKeyRejectsBadKeysWithoutShowingThem(t *testing.T) {
	order := elliptic.P224().Params().N.FillBytes(make([]byte, 28))
	for name, encoded := range map[string]string{
		"not base64": "secret-value",
		"short":      base64.StdEncoding.EncodeToString(make([]byte, 27)),
		"zero":       base64.StdEncoding.EncodeToString(make([]byte, 28)),
		"too large":  base64.StdEncoding.EncodeToString(order),
	} {
		if _, err := parseKey(encoded); err == nil || strings.Contains(err.Error(), encoded) {
			t.Errorf("%s: err = %v, want an error without the value", name, err)
		}
	}
	key := mustKey(t, vectorKey)
	for _, format := range []string{"%v", "%+v", "%#v", "%s"} {
		if got := fmt.Sprintf(format, key); got != "[tag key]" {
			t.Errorf("%s prints %q, want it hidden", format, got)
		}
	}
}

func TestLoadKey(t *testing.T) {
	dir := t.TempDir()
	write := func(name, content string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	// The format that generate_keys.py writes to PREFIX.keys.
	write("car.keys", "Private key: "+vectorKey+"\r\nAdvertisement key: AAAA\r\nHashed adv key: "+vectorID+"\r\n")
	write("none.keys", "Advertisement key: AAAA\n")
	write("two.keys", "Private key: "+vectorKey+"\nPrivate key: "+vectorKey+"\n")

	key, err := loadKey(dir, "car")
	if err != nil || key.ID() != vectorID {
		t.Fatalf("loadKey = %v, %v", key.ID(), err)
	}
	for _, ref := range []string{"missing", "none", "two", "../car"} {
		_, err := loadKey(dir, ref)
		if err == nil {
			t.Errorf("%s: loadKey succeeded, want an error", ref)
		} else if strings.Contains(err.Error(), ref+".keys") || strings.Contains(err.Error(), vectorKey) {
			t.Errorf("%s: the error shows the key name or value: %v", ref, err)
		}
	}
}
