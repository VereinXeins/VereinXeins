// Package clientip names the party behind an address for limits on requests.
package clientip

import "net/netip"

// LimitKey groups IPv6 addresses by /64, the range a single connection usually controls.
func LimitKey(ip string) string {
	addr, err := netip.ParseAddr(ip)
	if err != nil || addr.Unmap().Is4() {
		return ip
	}
	prefix, err := addr.WithZone("").Prefix(64)
	if err != nil {
		return ip
	}
	return prefix.String()
}
