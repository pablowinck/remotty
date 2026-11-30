// Package buildinfo is the one place remotty learns its own version: the
// module version the go command stamps into every binary, so no release step
// can forget to bump it. `go install ...@v1.2.3` stamps v1.2.3; a `go build` in
// a git checkout (Go 1.24+) stamps the tag it sits on, or a pseudo-version past
// the last tag, with +dirty when the tree has uncommitted changes.
package buildinfo

import "runtime/debug"

// Version is this binary's version, as `remotty version` prints it.
func Version() string {
	return from(debug.ReadBuildInfo())
}

// from falls back to "(devel)", Go's own word for an unstamped build: a build
// with -buildvcs=false or outside a checkout, or a test binary.
func from(info *debug.BuildInfo, ok bool) string {
	if !ok || info.Main.Version == "" {
		return "(devel)"
	}
	return info.Main.Version
}
