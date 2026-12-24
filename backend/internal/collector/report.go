package collector

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/elliptic"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math/big"
	"os"
	"slices"
	"strings"
	"time"
)

const (
	keySize   = 28 // a P-224 scalar or coordinate
	pointSize = 1 + 2*keySize
	// Reports count seconds from 2001-01-01 UTC.
	appleEpoch = 978307200

	pointStart  = 5
	sealedStart = pointStart + pointSize
	payloadSize = sealedStart + 10 + 16 // location and GCM tag
)

// Key is the private key of one tag.
type Key struct {
	d  []byte
	id string
}

// ID is what the endpoint uses to find this tag's reports.
func (k Key) ID() string { return k.id }

// Format keeps the key out of logs and error messages.
func (Key) Format(f fmt.State, _ rune) { _, _ = io.WriteString(f, "[tag key]") }

func parseKey(encoded string) (Key, error) {
	d, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(d) != keySize {
		return Key{}, errors.New("the private key is not 28 bytes in base64")
	}
	// crypto/ecdh does not support P-224, so this uses crypto/elliptic (decision D9).
	curve := elliptic.P224()
	if n := new(big.Int).SetBytes(d); n.Sign() == 0 || n.Cmp(curve.Params().N) >= 0 {
		return Key{}, errors.New("the private key is out of range")
	}
	x, _ := curve.ScalarBaseMult(d)
	hash := sha256.Sum256(x.FillBytes(make([]byte, keySize)))
	return Key{d, base64.StdEncoding.EncodeToString(hash[:])}, nil
}

// loadKey reads <dir>/<ref>.keys, the format that generate_keys.py writes. Its errors
// do not contain the name or the content of the file.
func loadKey(dir, ref string) (Key, error) {
	file, err := os.OpenInRoot(dir, ref+".keys")
	if errors.Is(err, fs.ErrNotExist) {
		return Key{}, errors.New("the key file does not exist")
	}
	if err != nil {
		return Key{}, errors.New("the key file cannot be opened")
	}
	defer file.Close()
	content, err := io.ReadAll(io.LimitReader(file, 64<<10))
	if err != nil {
		return Key{}, errors.New("the key file cannot be read")
	}
	var found []string
	for line := range strings.Lines(string(content)) {
		if value, ok := strings.CutPrefix(line, "Private key:"); ok {
			found = append(found, strings.TrimSpace(value))
		}
	}
	if len(found) != 1 {
		return Key{}, errors.New("the key file must contain exactly one private key")
	}
	return parseKey(found[0])
}

type sighting struct {
	Lat, Lng, AccuracyM float64
	SeenAt              time.Time
}

var errBadReport = errors.New("the report cannot be decrypted")

// open decrypts one report. PLANS.md describes the format.
func (k Key) open(encoded string) (sighting, error) {
	payload, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return sighting{}, errBadReport
	}
	if len(payload) == payloadSize+1 { // newer reports have an extra byte
		payload = slices.Delete(payload, 4, 5)
	}
	if len(payload) != payloadSize {
		return sighting{}, errBadReport
	}

	curve := elliptic.P224()
	point := payload[pointStart:sealedStart]
	x, y := elliptic.Unmarshal(curve, point) // nil when the point is not on the curve
	if x == nil {
		return sighting{}, errBadReport
	}
	shared, _ := curve.ScalarMult(x, y, k.d)
	derived := sha256.Sum256(slices.Concat(shared.FillBytes(make([]byte, keySize)), []byte{0, 0, 0, 1}, point))
	block, err := aes.NewCipher(derived[:16])
	if err != nil {
		return sighting{}, err
	}
	gcm, err := cipher.NewGCMWithNonceSize(block, 16)
	if err != nil {
		return sighting{}, err
	}
	plain, err := gcm.Open(nil, derived[16:], payload[sealedStart:], nil)
	if err != nil {
		return sighting{}, errBadReport
	}

	s := sighting{
		Lat:       float64(int32(binary.BigEndian.Uint32(plain))) / 1e7,
		Lng:       float64(int32(binary.BigEndian.Uint32(plain[4:]))) / 1e7,
		AccuracyM: float64(plain[8]),
		SeenAt:    time.Unix(int64(binary.BigEndian.Uint32(payload))+appleEpoch, 0).UTC(),
	}
	if s.Lat < -90 || s.Lat > 90 || s.Lng < -180 || s.Lng > 180 {
		return sighting{}, errors.New("the location is out of range")
	}
	return s, nil
}
