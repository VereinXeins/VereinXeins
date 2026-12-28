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

var errDecrypt = errors.New("secret cannot be decrypted")

// purpose keeps one kind of secret from being passed off as another.
type purpose string

const (
	// Empty because passwords were saved before there was anything else.
	forMailbox purpose = ""
	forLogin   purpose = "microsoft-login"
)

// box encrypts secrets. Each belongs to one tenant and cannot be read under another.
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

func (b *box) seal(use purpose, tenant uuid.UUID, secret string) []byte {
	return b.aead.Seal(nil, nil, []byte(secret), append([]byte(use), tenant[:]...))
}

func (b *box) open(use purpose, tenant uuid.UUID, sealed []byte) (string, error) {
	secret, err := b.aead.Open(nil, nil, sealed, append([]byte(use), tenant[:]...))
	if err != nil {
		return "", errDecrypt
	}
	return string(secret), nil
}
