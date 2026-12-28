package mail

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"errors"
	"fmt"

	"github.com/google/uuid"
)

const minKeyLength = 32

var errDecrypt = errors.New("password of the mailbox cannot be decrypted")

// box encrypts passwords. Each belongs to one tenant and cannot be read under another.
type box struct{ aead cipher.AEAD }

func newBox(key string) (*box, error) {
	if len(key) < minKeyLength {
		return nil, fmt.Errorf("the key for mailbox passwords needs at least %d characters", minKeyLength)
	}
	sum := sha256.Sum256([]byte(key))
	block, err := aes.NewCipher(sum[:])
	if err != nil {
		return nil, fmt.Errorf("create cipher: %w", err)
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, fmt.Errorf("create cipher: %w", err)
	}
	return &box{aead}, nil
}

func (b *box) seal(tenant uuid.UUID, password string) []byte {
	return b.aead.Seal(nil, nil, []byte(password), tenant[:])
}

func (b *box) open(tenant uuid.UUID, sealed []byte) (string, error) {
	password, err := b.aead.Open(nil, nil, sealed, tenant[:])
	if err != nil {
		return "", errDecrypt
	}
	return string(password), nil
}
